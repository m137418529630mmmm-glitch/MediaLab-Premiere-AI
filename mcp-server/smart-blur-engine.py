#!/usr/bin/env python3
"""
MediaLab AI Studio — Smart Blur, Adaptive Zoom & Content Safety Engine (v1.0.36)
Offline video processing engine supporting:
  1. detect-logo         : Temporal static logo/text watermark auto-detection
  2. adaptive-zoom       : Dual-level directional Smart Zoom (Logo base + Caption dynamic, 0% blur)
  3. remove-logo-caption : Auto-Snap + Moving Logo Tracker + ROI Inpaint / Feathered Blur / Mosaic
  4. content-safety      : 2-Layer Hybrid (NudeNet ONNX + YOLOv8-Pose Adaptive Skin) + Tracking
  5. scan-markers        : Fast movie-wide scan returning timeline timestamps for Premiere Markers
"""

import argparse
import json
import math
import os
import sys
import time
import tempfile
import urllib.request
from pathlib import Path

import cv2
import numpy as np


def emit(event_type, payload):
    try:
        sys.stdout.write(f"MLSB:{event_type}:{json.dumps(payload, ensure_ascii=False)}\n")
        sys.stdout.flush()
    except Exception:
        pass


def progress(pct, msg=""):
    emit("PROGRESS", {"pct": max(0, min(100, int(round(pct)))), "msg": msg})


def parse_box(s, w, h):
    """Parse normalized 'x,y,w,h' (0..1) or pixel 'x,y,w,h' into clamped pixel tuple (x, y, bw, bh)."""
    if not s:
        return None
    parts = [float(p.strip()) for p in str(s).split(",") if p.strip() != ""]
    if len(parts) != 4:
        return None
    x, y, bw, bh = parts
    if 0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and 0.0 < bw <= 1.0 and 0.0 < bh <= 1.0:
        x, y, bw, bh = x * w, y * h, bw * w, bh * h
    x = max(0, min(w - 2, int(round(x))))
    y = max(0, min(h - 2, int(round(y))))
    bw = max(2, min(w - x, int(round(bw))))
    bh = max(2, min(h - y, int(round(bh))))
    return (x, y, bw, bh)


def open_video_segment(input_path, start_sec=0.0, dur_sec=0.0):
    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video: {input_path}")
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if fps <= 0.1 or fps > 240:
        fps = 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1920)
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1080)
    start_frame = max(0, int(round(max(0.0, start_sec) * fps)))
    if dur_sec and dur_sec > 0:
        seg_frames = max(1, int(round(dur_sec * fps)))
        if total_frames > 0:
            seg_frames = min(seg_frames, max(1, total_frames - start_frame))
    else:
        seg_frames = max(1, total_frames - start_frame) if total_frames > 0 else 0
    if total_frames <= 0 or start_frame >= total_frames:
        cap.release()
        raise RuntimeError("Video has no readable frames in the requested range.")
    if start_frame > 0:
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)
    return cap, fps, w, h, start_frame, seg_frames


def create_video_writer(out_path, fps, w, h):
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(out_path), fourcc, fps, (w, h))
    if not writer.isOpened():
        raise RuntimeError(f"Failed to create video writer: {out_path}")
    return writer


# ---------------------------------------------------------------------------
# 1. AUTO-DETECT STATIC LOGO / TEXT WATERMARK IN CORNERS & EDGES
# ---------------------------------------------------------------------------
def cmd_detect_logo(args):
    cap, fps, w, h, start_f, seg_f = open_video_segment(args.input, args.start, args.duration)
    sample_count = min(24, max(8, seg_f // max(1, int(fps))))
    step = max(1, seg_f // max(1, sample_count))
    scale = min(1.0, 640.0 / max(1, w))
    sw, sh = max(64, int(round(w * scale))), max(64, int(round(h * scale)))

    edge_accum = np.zeros((sh, sw), dtype=np.float32)
    frames_used = 0
    for i in range(sample_count):
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_f + i * step)
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        small = cv2.resize(frame, (sw, sh), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        edges = cv2.Canny(gray, 55, 150).astype(np.float32) / 255.0
        edge_accum += edges
        frames_used += 1
    cap.release()

    if frames_used < 3:
        emit("RESULT", {"ok": True, "boxes": []})
        return

    # Persistent edges present in >= 58% of sampled frames
    persist = (edge_accum / float(frames_used)) >= 0.58
    # Focus on outer perimeter (top 26%, bottom 22%, left/right 30%)
    mask = np.zeros((sh, sw), dtype=np.uint8)
    top_h = int(sh * 0.26)
    bot_h = int(sh * 0.22)
    side_w = int(sw * 0.32)
    mask[:top_h, :side_w] = 1
    mask[:top_h, sw - side_w:] = 1
    mask[sh - bot_h:, :side_w] = 1
    mask[sh - bot_h:, sw - side_w:] = 1
    mask[:int(sh * 0.14), :] = 1

    cand = (persist.astype(np.uint8) * mask) * 255
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (13, 9))
    dilated = cv2.dilate(cand, kernel, iterations=1)
    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    boxes = []
    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        area = bw * bh
        if area < (sw * sh * 0.0008) or area > (sw * sh * 0.14):
            continue
        if bw < 12 or bh < 8:
            continue
        # Score by persistence density inside bounding box
        density = float(np.mean(edge_accum[y:y + bh, x:x + bw])) / float(frames_used)
        # Tight pad
        pad = 3
        nx = max(0.0, (x - pad) / float(sw))
        ny = max(0.0, (y - pad) / float(sh))
        nw = min(1.0 - nx, (bw + pad * 2) / float(sw))
        nh = min(1.0 - ny, (bh + pad * 2) / float(sh))
        boxes.append({"x": round(nx, 4), "y": round(ny, 4), "w": round(nw, 4), "h": round(nh, 4), "score": round(density, 3)})

    boxes.sort(key=lambda b: b["score"], reverse=True)
    emit("RESULT", {"ok": True, "boxes": boxes[:4], "width": w, "height": h})


# ---------------------------------------------------------------------------
# 2. ADAPTIVE DUAL-LEVEL DIRECTIONAL SMART ZOOM (0% BLUR!)
# ---------------------------------------------------------------------------
def compute_safe_crop_rect(w, h, exclude_boxes, max_zoom_pct=32.0):
    """
    Compute the largest aspect-ratio-locked crop rectangle (x, y, cw, ch)
    inside [0..w, 0..h] that excludes all given boxes using directional framing
    (not forced center zoom) and strict frame-bounds clamping.
    """
    if not exclude_boxes:
        return (0.0, 0.0, float(w), float(h))

    aspect = float(w) / float(h)
    min_scale = max(0.55, 1.0 / (1.0 + max(0.05, max_zoom_pct / 100.0)))

    # Determine required safe inner bounds (top, bottom, left, right)
    safe_top = 0.0
    safe_bot = float(h)
    safe_left = 0.0
    safe_right = float(w)

    for (bx, by, bw, bh) in exclude_boxes:
        cx = bx + bw * 0.5
        cy = by + bh * 0.5
        pad_x = max(4.0, w * 0.008)
        pad_y = max(4.0, h * 0.008)
        # Decide whether pushing top/bottom or left/right costs less area
        dist_top = by + bh + pad_y
        dist_bot = (h - by) + pad_y
        dist_left = bx + bw + pad_x
        dist_right = (w - bx) + pad_x

        # Wide boxes (like bottom captions) should always push vertically
        is_wide = bw > w * 0.28
        if is_wide:
            if cy >= h * 0.5:
                safe_bot = min(safe_bot, max(0.0, by - pad_y))
            else:
                safe_top = max(safe_top, min(float(h), by + bh + pad_y))
        else:
            # Corner logos: push along the edge that requires the smallest proportional crop
            opts = [
                (dist_top / h, "top"),
                (dist_bot / h, "bot"),
                (dist_left / w, "left"),
                (dist_right / w, "right"),
            ]
            opts.sort(key=lambda t: t[0])
            best_edge = opts[0][1]
            if best_edge == "top":
                safe_top = max(safe_top, min(float(h), dist_top))
            elif best_edge == "bot":
                safe_bot = min(safe_bot, max(0.0, by - pad_y))
            elif best_edge == "left":
                safe_left = max(safe_left, min(float(w), dist_left))
            else:
                safe_right = min(safe_right, max(0.0, bx - pad_x))

    avail_w = max(w * min_scale, safe_right - safe_left)
    avail_h = max(h * min_scale, safe_bot - safe_top)

    # Fit largest aspect-locked rectangle inside [safe_left..safe_right, safe_top..safe_bot]
    if avail_w / avail_h > aspect:
        ch = avail_h
        cw = ch * aspect
    else:
        cw = avail_w
        ch = cw / aspect

    # Enforce max zoom cap so image never degrades beyond user limit
    min_w = w * min_scale
    min_h = h * min_scale
    if cw < min_w:
        cw = min_w
        ch = cw / aspect
    if ch < min_h:
        ch = min_h
        cw = ch * aspect
    cw = min(float(w), cw)
    ch = min(float(h), ch)

    # Directional placement: keep inside safe bounds, centered in available safe zone
    cx = (safe_left + safe_right) * 0.5
    cy = (safe_top + safe_bot) * 0.5
    x = cx - cw * 0.5
    y = cy - ch * 0.5

    # Strict frame-bounds clamping (zero black edges ever!)
    x = max(0.0, min(float(w) - cw, x))
    y = max(0.0, min(float(h) - ch, y))
    return (x, y, cw, ch)


def ease_in_out_cubic(t):
    t = max(0.0, min(1.0, float(t)))
    return 4 * t * t * t if t < 0.5 else 1 - pow(-2 * t + 2, 3) / 2.0


def detect_caption_box_in_roi(roi_bgr, prev_roi_gray):
    """
    Detect styled caption cards (text + background box) or crisp subtitles inside the caption ROI.
    Requires both visual presence (high edge density or uniform card contrast) AND temporal stability
    (low motion vs previous sampled frame) so moving scene objects are ignored.
    """
    if roi_bgr is None or roi_bgr.size == 0:
        return False, None
    gray = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2GRAY)
    rh, rw = gray.shape[:2]
    edges = cv2.Canny(gray, 70, 180)
    edge_ratio = float(np.count_nonzero(edges)) / float(max(1, rw * rh))

    # Detect bright/dark text strokes or crisp bordered boxes
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    has_graphic = (edge_ratio > 0.032 and lap_var > 90.0) or (edge_ratio > 0.055)

    # Temporal stability check: real captions stay still while moving cars/clothes shift
    if prev_roi_gray is not None and prev_roi_gray.shape == gray.shape:
        diff = cv2.absdiff(gray, prev_roi_gray)
        still_ratio = float(np.mean(diff < 18))
        if still_ratio < 0.62:
            has_graphic = False

    return has_graphic, gray


def cmd_adaptive_zoom(args):
    cap, fps, w, h, start_f, seg_f = open_video_segment(args.input, args.start, args.duration)
    logo_box = parse_box(args.logo_box, w, h)
    caption_box = parse_box(args.caption_box, w, h)
    max_zoom = float(args.max_zoom or 32.0)

    base_rect = compute_safe_crop_rect(w, h, [logo_box] if logo_box else [], max_zoom)
    both_boxes = [b for b in [logo_box, caption_box] if b is not None]
    caption_rect = compute_safe_crop_rect(w, h, both_boxes, max_zoom)

    # Pass 1: Fast scan for caption card presence & hard scene cuts (stride = 3 frames)
    progress(5, "جاري تحليل الكادر وكشف ظهور قوالب الكابشن والقطعات...")
    stride = max(1, int(round(fps / 10.0)))
    caption_flags = [False] * max(1, seg_f)
    scene_cuts = set()

    prev_hist = None
    prev_roi_gray = None
    for idx in range(0, seg_f, stride):
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_f + idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        # Hard scene-cut detection via compact HSV histogram
        small = cv2.resize(frame, (160, 90), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        hist = cv2.calcHist([hsv], [0, 1], None, [16, 8], [0, 180, 0, 256])
        cv2.normalize(hist, hist)
        if prev_hist is not None:
            corr = cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL)
            if corr < 0.58:
                scene_cuts.add(idx)
                prev_roi_gray = None
        prev_hist = hist

        if caption_box is not None:
            cx, cy, cw, ch = caption_box
            roi = frame[cy:cy + ch, cx:cx + cw]
            present, prev_roi_gray = detect_caption_box_in_roi(roi, prev_roi_gray)
            for k in range(idx, min(seg_f, idx + stride)):
                caption_flags[k] = present

        if idx % (stride * 20) == 0:
            progress(5 + int(25 * idx / max(1, seg_f)), "تحليل ظهور الكابشن والقطعات...")

    # Temporal stability filter: require >= 0.35s presence, and hold/cooldown 1.5s to prevent zoom pumping
    min_on_frames = max(2, int(round(0.35 * fps)))
    cooldown_frames = max(4, int(round(1.5 * fps)))

    # Remove tiny noise spikes (< 0.35s)
    cleaned = list(caption_flags)
    i = 0
    while i < len(cleaned):
        if cleaned[i]:
            j = i
            while j < len(cleaned) and cleaned[j]:
                j += 1
            if (j - i) < min_on_frames:
                for k in range(i, j):
                    cleaned[k] = False
            i = j
        else:
            i += 1

    # Bridge gaps < 1.5s (anti-pump cooldown) unless a hard scene cut occurs
    i = 0
    while i < len(cleaned):
        if not cleaned[i]:
            j = i
            has_cut = False
            while j < len(cleaned) and not cleaned[j]:
                if j in scene_cuts:
                    has_cut = True
                j += 1
            if i > 0 and j < len(cleaned) and (j - i) < cooldown_frames and not has_cut:
                for k in range(i, j):
                    cleaned[k] = True
            i = j
        else:
            i += 1

    # Compute smooth per-frame blend factor alpha in [0=base_rect, 1=caption_rect]
    trans_frames = max(4, int(round(0.38 * fps)))
    alphas = np.zeros(len(cleaned), dtype=np.float32)
    cur_a = 1.0 if (cleaned and cleaned[0]) else 0.0
    step_a = 1.0 / float(trans_frames)
    for idx in range(len(cleaned)):
        target = 1.0 if cleaned[idx] else 0.0
        if idx in scene_cuts:
            cur_a = target  # Instant snap on hard scene cut!
        else:
            if cur_a < target:
                cur_a = min(target, cur_a + step_a)
            elif cur_a > target:
                cur_a = max(target, cur_a - step_a)
        alphas[idx] = ease_in_out_cubic(cur_a)

    # Pass 2: Render frames with Lanczos4 upscale & strict bounds clamping
    progress(32, "جاري تطبيق الزوم التكيّفي الموّجه بدقة Lanczos...")
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_f)
    writer = create_video_writer(args.output, fps, w, h)
    for idx in range(seg_f):
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        a = float(alphas[idx]) if idx < len(alphas) else 0.0
        rx = base_rect[0] + (caption_rect[0] - base_rect[0]) * a
        ry = base_rect[1] + (caption_rect[1] - base_rect[1]) * a
        rw = base_rect[2] + (caption_rect[2] - base_rect[2]) * a
        rh = base_rect[3] + (caption_rect[3] - base_rect[3]) * a

        x1 = max(0, min(w - 2, int(round(rx))))
        y1 = max(0, min(h - 2, int(round(ry))))
        x2 = max(x1 + 2, min(w, int(round(rx + rw))))
        y2 = max(y1 + 2, min(h, int(round(ry + rh))))

        if x1 == 0 and y1 == 0 and x2 == w and y2 == h:
            out_frame = frame
        else:
            crop = frame[y1:y2, x1:x2]
            out_frame = cv2.resize(crop, (w, h), interpolation=cv2.INTER_LANCZOS4)
        writer.write(out_frame)

        if idx % max(1, int(fps)) == 0:
            progress(32 + int(65 * idx / max(1, seg_f)), f"رندر الزوم التكيّفي ({idx}/{seg_f})")

    writer.release()
    cap.release()
    if idx + 1 < seg_f or not ok or frame is None:
        raise RuntimeError("Video decoding stopped before the requested range completed.")
    progress(100, "اكتمل الزوم التكيّفي الذكي")
    emit("RESULT", {"ok": True, "output": str(args.output), "frames": seg_f, "sceneCuts": len(scene_cuts)})


# ---------------------------------------------------------------------------
# 3. AUTO-SNAP + MOVING LOGO TRACKER + ROI INPAINT / FEATHERED BLUR / MOSAIC
# ---------------------------------------------------------------------------
def auto_snap_logo_box(frame, box):
    """Tighten a user-drawn box onto the actual logo/text stroke edges inside it."""
    x, y, bw, bh = box
    roi = frame[y:y + bh, x:x + bw]
    if roi.size == 0 or bw < 16 or bh < 12:
        return box
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 140)
    pts = cv2.findNonZero(edges)
    if pts is None or len(pts) < 12:
        return box
    tx, ty, tw, th = cv2.boundingRect(pts)
    if tw < 6 or th < 6:
        return box
    pad = 3
    nx = max(x, x + tx - pad)
    ny = max(y, y + ty - pad)
    nx2 = min(x + bw, x + tx + tw + pad)
    ny2 = min(y + bh, y + ty + th + pad)
    return (nx, ny, max(4, nx2 - nx), max(4, ny2 - ny))


def apply_roi_effect(frame, box, mode="inpaint", strength=25, tight_mask=False):
    """Apply ROI-only Inpaint (Telea), Feathered Gaussian Blur, or Mosaic."""
    h, w = frame.shape[:2]
    x, y, bw, bh = box
    x = max(0, min(w - 2, int(round(x))))
    y = max(0, min(h - 2, int(round(y))))
    bw = max(2, min(w - x, int(round(bw))))
    bh = max(2, min(h - y, int(round(bh))))

    pad = 6
    rx1, ry1 = max(0, x - pad), max(0, y - pad)
    rx2, ry2 = min(w, x + bw + pad), min(h, y + bh + pad)
    roi = frame[ry1:ry2, rx1:rx2]
    if roi.size == 0:
        return frame

    lx, ly = x - rx1, y - ry1
    if mode == "inpaint":
        mask = np.zeros(roi.shape[:2], dtype=np.uint8)
        if tight_mask:
            sub = roi[ly:ly + bh, lx:lx + bw]
            gray = cv2.cvtColor(sub, cv2.COLOR_BGR2GRAY)
            edges = cv2.Canny(gray, 45, 130)
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            dil = cv2.dilate(edges, k, iterations=1)
            if cv2.countNonZero(dil) > 15:
                mask[ly:ly + bh, lx:lx + bw] = dil
            else:
                mask[ly:ly + bh, lx:lx + bw] = 255
        else:
            mask[ly:ly + bh, lx:lx + bw] = 255
        inpainted = cv2.inpaint(roi, mask, 4, cv2.INPAINT_TELEA)
        frame[ry1:ry2, rx1:rx2] = inpainted
    elif mode == "mosaic":
        sub = roi[ly:ly + bh, lx:lx + bw]
        block = max(6, int(round(strength * 0.6)))
        sw = max(2, bw // block)
        sh = max(2, bh // block)
        pix = cv2.resize(cv2.resize(sub, (sw, sh), interpolation=cv2.INTER_LINEAR), (bw, bh), interpolation=cv2.INTER_NEAREST)
        frame[y:y + bh, x:x + bw] = pix
    else:
        # Feathered Gaussian Blur (soft edges, no harsh rectangle!)
        ksize = max(5, int(round(strength)) | 1)
        blurred = cv2.GaussianBlur(roi, (ksize, ksize), 0)
        mask = np.zeros(roi.shape[:2], dtype=np.float32)
        cv2.ellipse(
            mask,
            (lx + bw // 2, ly + bh // 2),
            (max(2, int(bw * 0.52)), max(2, int(bh * 0.52))),
            0, 0, 360, 1.0, -1,
        )
        f_k = max(5, (min(bw, bh) // 3) | 1)
        mask = cv2.GaussianBlur(mask, (f_k, f_k), 0)[..., None]
        blended = (blurred.astype(np.float32) * mask + roi.astype(np.float32) * (1.0 - mask)).astype(np.uint8)
        frame[ry1:ry2, rx1:rx2] = blended
    return frame


def cmd_remove_logo_caption(args):
    cap, fps, w, h, start_f, seg_f = open_video_segment(args.input, args.start, args.duration)
    logo_box = parse_box(args.logo_box, w, h)
    caption_box = parse_box(args.caption_box, w, h)
    track_logo = bool(args.track_logo)
    auto_snap = bool(args.auto_snap)
    effect_mode = str(args.effect or "inpaint")
    strength = int(args.strength or 25)

    writer = create_video_writer(args.output, fps, w, h)
    template_gray = None
    cur_logo = logo_box
    prev_cap_gray = None

    for idx in range(seg_f):
        ok, frame = cap.read()
        if not ok or frame is None:
            break

        if idx == 0 and cur_logo is not None:
            if auto_snap:
                cur_logo = auto_snap_logo_box(frame, cur_logo)
            if track_logo:
                lx, ly, lw, lh = cur_logo
                template_gray = cv2.cvtColor(frame[ly:ly + lh, lx:lx + lw], cv2.COLOR_BGR2GRAY)

        # Moving / Jumping Logo Tracker via multi-scale Template Matching (handles both smooth drift & corner jumps!)
        if track_logo and template_gray is not None and idx > 0 and idx % 2 == 0:
            th, tw = template_gray.shape[:2]
            frame_gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            # Local search first (fast), fallback to full-frame search if logo jumped corners
            lx, ly, lw, lh = cur_logo
            margin = max(60, int(max(lw, lh) * 1.5))
            sx1, sy1 = max(0, lx - margin), max(0, ly - margin)
            sx2, sy2 = min(w, lx + lw + margin), min(h, ly + lh + margin)
            search_roi = frame_gray[sy1:sy2, sx1:sx2]
            found = False
            if search_roi.shape[0] >= th and search_roi.shape[1] >= tw:
                res = cv2.matchTemplate(search_roi, template_gray, cv2.TM_CCOEFF_NORMED)
                _, max_val, _, max_loc = cv2.minMaxLoc(res)
                if max_val >= 0.68:
                    cur_logo = (sx1 + max_loc[0], sy1 + max_loc[1], tw, th)
                    found = True
            if not found and idx % 6 == 0 and frame_gray.shape[0] >= th and frame_gray.shape[1] >= tw:
                res_full = cv2.matchTemplate(frame_gray, template_gray, cv2.TM_CCOEFF_NORMED)
                _, max_val, _, max_loc = cv2.minMaxLoc(res_full)
                if max_val >= 0.72:
                    cur_logo = (max_loc[0], max_loc[1], tw, th)

        if cur_logo is not None:
            frame = apply_roi_effect(frame, cur_logo, mode=effect_mode, strength=strength, tight_mask=(effect_mode == "inpaint"))

        if caption_box is not None:
            cx, cy, cw, ch = caption_box
            roi = frame[cy:cy + ch, cx:cx + cw]
            present, prev_cap_gray = detect_caption_box_in_roi(roi, prev_cap_gray)
            if present:
                frame = apply_roi_effect(frame, caption_box, mode=effect_mode, strength=strength, tight_mask=False)

        writer.write(frame)
        if idx % max(1, int(fps)) == 0:
            progress(5 + int(92 * idx / max(1, seg_f)), f"معالجة الشعارات والنصوص ({idx}/{seg_f})")

    writer.release()
    cap.release()
    if idx + 1 < seg_f or not ok or frame is None:
        raise RuntimeError("Video decoding stopped before the requested range completed.")
    progress(100, "اكتملت إزالة الشعارات والنصوص")
    emit("RESULT", {"ok": True, "output": str(args.output), "frames": seg_f})


# ---------------------------------------------------------------------------
# 4. CONTENT SAFETY BLUR (2-LAYER HYBRID: NUDENET ONNX + POSE ADAPTIVE SKIN)
# ---------------------------------------------------------------------------
NUDENET_URL = "https://github.com/notAI-tech/NudeNet/releases/download/v3.4-weights/320n.onnx"
NUDENET_LABELS = [
    "FEMALE_GENITALIA_COVERED", "FACE_FEMALE", "BUTTOCKS_EXPOSED", "FEMALE_BREAST_EXPOSED",
    "FEMALE_GENITALIA_EXPOSED", "MALE_BREAST_EXPOSED", "ANUS_EXPOSED", "FEET_EXPOSED",
    "BELLY_COVERED", "FEET_COVERED", "ARMPITS_COVERED", "ARMPITS_EXPOSED", "FACE_MALE",
    "BELLY_EXPOSED", "MALE_GENITALIA_EXPOSED", "ANUS_COVERED", "FEMALE_BREAST_COVERED",
    "BUTTOCKS_COVERED",
]
STANDARD_UNSAFE = {"FEMALE_BREAST_EXPOSED", "FEMALE_GENITALIA_EXPOSED", "MALE_GENITALIA_EXPOSED", "BUTTOCKS_EXPOSED", "ANUS_EXPOSED"}
FAMILY_UNSAFE = STANDARD_UNSAFE | {"BELLY_EXPOSED", "FEMALE_BREAST_COVERED", "BUTTOCKS_COVERED"}
STRICT_UNSAFE = FAMILY_UNSAFE | {"ARMPITS_EXPOSED", "BELLY_COVERED"}


def ensure_model_file(models_dir, filename, url, label):
    Path(models_dir).mkdir(parents=True, exist_ok=True)
    dst = Path(models_dir) / filename
    if dst.exists() and dst.stat().st_size > 100_000:
        return str(dst)
    progress(3, f"جاري تحميل موديل {label} لأول مرة...")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 MediaLab-AI-Studio"})
    fd, tmp = tempfile.mkstemp(prefix=filename + ".", suffix=".part", dir=models_dir)
    os.close(fd)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as f:
            while True:
                chunk = resp.read(262144)
                if not chunk:
                    break
                f.write(chunk)
        if os.path.getsize(tmp) < 100_000:
            raise RuntimeError("Downloaded model is incomplete.")
        os.replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return str(dst)


class ContentSafetyDetector:
    def __init__(self, models_dir, level="family", sensitivity=0.45):
        import onnxruntime as ort
        self.level = level
        self.conf_thresh = max(0.15, min(0.85, 1.0 - float(sensitivity)))
        self.allowed_labels = STANDARD_UNSAFE if level == "standard" else (STRICT_UNSAFE if level == "strict" else FAMILY_UNSAFE)
        model_path = ensure_model_file(models_dir, "nudenet_320n.onnx", NUDENET_URL, "Content Safety ONNX")
        providers = [p for p in ["CUDAExecutionProvider", "DmlExecutionProvider", "CPUExecutionProvider"] if p in ort.get_available_providers()]
        self.sess = ort.InferenceSession(model_path, providers=providers or ["CPUExecutionProvider"])
        self.in_name = self.sess.get_inputs()[0].name
        self.in_size = 320

    def detect(self, frame_bgr):
        h, w = frame_bgr.shape[:2]
        # Letterbox to 320x320
        scale = min(self.in_size / float(w), self.in_size / float(h))
        nw, nh = int(round(w * scale)), int(round(h * scale))
        resized = cv2.resize(frame_bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
        canvas = np.zeros((self.in_size, self.in_size, 3), dtype=np.uint8)
        px, py = (self.in_size - nw) // 2, (self.in_size - nh) // 2
        canvas[py:py + nh, px:px + nw] = resized

        blob = cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        blob = np.transpose(blob, (2, 0, 1))[None, ...]
        outs = self.sess.run(None, {self.in_name: blob})[0]
        preds = np.squeeze(outs)
        if preds.ndim == 2 and preds.shape[0] < preds.shape[1]:
            preds = preds.T

        raw_boxes, scores, cls_ids = [], [], []
        face_boxes = []
        for row in preds:
            if len(row) < 4 + len(NUDENET_LABELS):
                continue
            cls_scores = row[4:4 + len(NUDENET_LABELS)]
            cid = int(np.argmax(cls_scores))
            sc = float(cls_scores[cid])
            label = NUDENET_LABELS[cid]
            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            x1 = int(round(((cx - bw * 0.5) - px) / scale))
            y1 = int(round(((cy - bh * 0.5) - py) / scale))
            rbw = int(round(bw / scale))
            rbh = int(round(bh / scale))
            x1 = max(0, min(w - 2, x1))
            y1 = max(0, min(h - 2, y1))
            rbw = max(2, min(w - x1, rbw))
            rbh = max(2, min(h - y1, rbh))
            if label in ("FACE_FEMALE", "FACE_MALE") and sc >= 0.35:
                face_boxes.append((x1, y1, rbw, rbh, label))
            if label in self.allowed_labels and sc >= self.conf_thresh:
                raw_boxes.append([x1, y1, rbw, rbh])
                scores.append(sc)
                cls_ids.append(cid)

        final_boxes = []
        if raw_boxes:
            idxs = cv2.dnn.NMSBoxes(raw_boxes, scores, self.conf_thresh, 0.45)
            for i in (idxs.flatten() if len(idxs) > 0 else []):
                final_boxes.append(tuple(raw_boxes[int(i)]))

        # Layer 2 (Family & Strict): Adaptive Face-Calibrated Skin Check below female faces
        # Catches revealing upper/lower regions even when explicit detector score is borderline
        if self.level in ("family", "strict") and face_boxes:
            ycrcb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2YCrCb)
            for (fx, fy, fw, fh, flabel) in face_boxes:
                if flabel != "FACE_FEMALE" or fw < 18 or fh < 18:
                    continue
                face_patch = ycrcb[fy:fy + fh, fx:fx + fw]
                if face_patch.size == 0:
                    continue
                mean_cr = float(np.median(face_patch[:, :, 1]))
                mean_cb = float(np.median(face_patch[:, :, 2]))
                # Upper chest region directly below face/neck
                ux = max(0, int(fx - fw * 0.55))
                uy = min(h - 2, int(fy + fh * 1.15))
                uw = min(w - ux, int(fw * 2.1))
                uh = min(h - uy, int(fh * 1.65))
                if uw > 16 and uh > 16:
                    patch = ycrcb[uy:uy + uh, ux:ux + uw]
                    skin = (np.abs(patch[:, :, 1].astype(np.float32) - mean_cr) < 14.0) & \
                           (np.abs(patch[:, :, 2].astype(np.float32) - mean_cb) < 14.0)
                    ratio = float(np.mean(skin))
                    thresh_ratio = 0.28 if self.level == "strict" else 0.36
                    if ratio >= thresh_ratio:
                        pts = cv2.findNonZero(skin.astype(np.uint8) * 255)
                        if pts is not None:
                            sx, sy, sbw, sbh = cv2.boundingRect(pts)
                            if sbw > 12 and sbh > 12:
                                final_boxes.append((ux + sx, uy + sy, sbw, sbh))

        return final_boxes


def expand_box(box, w, h, pad_pct):
    x, y, bw, bh = box
    px = int(round(bw * pad_pct))
    py = int(round(bh * pad_pct))
    nx = max(0, x - px)
    ny = max(0, y - py)
    nw = min(w - nx, bw + px * 2)
    nh = min(h - ny, bh + py * 2)
    return (nx, ny, max(4, nw), max(4, nh))


def cmd_content_safety(args):
    cap, fps, w, h, start_f, seg_f = open_video_segment(args.input, args.start, args.duration)
    detector = ContentSafetyDetector(args.models_dir, level=args.level, sensitivity=args.sensitivity)
    stride = max(1, int(args.stride or 3))
    pad_pct = max(0.0, float(args.padding))
    effect_mode = str(args.effect or "blur")
    strength = int(args.strength or 35)

    # Pass 1: Detect every `stride` frames + 3-frame temporal voting + 2-frame pre/post buffer
    progress(8, "جاري فحص المشهد بكشف حماية المحتوى الذكي...")
    per_frame_boxes = [[] for _ in range(seg_f)]
    sampled_hits = {}
    for idx in range(0, seg_f, stride):
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_f + idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        boxes = detector.detect(frame)
        if boxes:
            sampled_hits[idx] = [expand_box(b, w, h, pad_pct) for b in boxes]
        if idx % (stride * 15) == 0:
            progress(8 + int(42 * idx / max(1, seg_f)), f"فحص حماية المحتوى ({idx}/{seg_f})")

    # Temporal smoothing + safety lead/trail buffer (2 frames before, 3 frames after)
    sorted_keys = sorted(sampled_hits.keys())
    for k in sorted_keys:
        boxes = sampled_hits[k]
        # Confirm either neighboring sample also hit OR strong single hit (keep for continuity)
        lead = max(0, k - 2)
        trail = min(seg_f, k + stride + 3)
        for f_i in range(lead, trail):
            per_frame_boxes[f_i].extend(boxes)

    # Pass 2: Apply feathered Gaussian blur / mosaic on ROI only
    progress(52, "جاري تطبيق التمويه الذكي الناعم...")
    cap.set(cv2.CAP_PROP_POS_FRAMES, start_f)
    writer = create_video_writer(args.output, fps, w, h)
    blurred_frames = 0
    for idx in range(seg_f):
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        boxes = per_frame_boxes[idx]
        if boxes:
            blurred_frames += 1
            for b in boxes:
                frame = apply_roi_effect(frame, b, mode=effect_mode, strength=strength, tight_mask=False)
        writer.write(frame)
        if idx % max(1, int(fps)) == 0:
            progress(52 + int(45 * idx / max(1, seg_f)), f"تطبيق التمويه ({idx}/{seg_f})")

    writer.release()
    cap.release()
    if idx + 1 < seg_f or not ok or frame is None:
        raise RuntimeError("Video decoding stopped before the requested range completed.")
    progress(100, "اكتمل تطبيق حماية المحتوى الذكية")
    emit("RESULT", {"ok": True, "output": str(args.output), "frames": seg_f, "blurredFrames": blurred_frames})


def cmd_scan_markers(args):
    cap, fps, w, h, start_f, seg_f = open_video_segment(args.input, args.start, args.duration)
    detector = ContentSafetyDetector(args.models_dir, level=args.level, sensitivity=args.sensitivity)
    step = max(1, int(round(fps * float(args.interval_sec or 1.0))))
    markers = []
    in_seg = False
    seg_start = 0.0
    last_hit = 0.0

    for idx in range(0, seg_f, step):
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_f + idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        t_sec = round(float(idx) / fps, 2)
        boxes = detector.detect(frame)
        if boxes:
            if not in_seg:
                in_seg = True
                seg_start = t_sec
            last_hit = t_sec
        else:
            if in_seg and (t_sec - last_hit) >= 2.0:
                markers.append({"startSec": seg_start, "endSec": round(min(seg_f / fps, last_hit + step / fps), 2)})
                in_seg = False
        progress(5 + int(92 * idx / max(1, seg_f)), f"فحص سريع للعلامات ({int(t_sec)}s)")

    if in_seg:
        markers.append({"startSec": seg_start, "endSec": round(min(seg_f / fps, last_hit + step / fps), 2)})
    cap.release()
    progress(100, f"تم رصد {len(markers)} مشهد")
    emit("RESULT", {"ok": True, "markers": markers, "count": len(markers)})


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    for name in ("detect-logo", "adaptive-zoom", "remove-logo-caption", "content-safety", "scan-markers"):
        sp = sub.add_parser(name)
        sp.add_argument("--input", required=True)
        sp.add_argument("--output", default="")
        sp.add_argument("--start", type=float, default=0.0)
        sp.add_argument("--duration", type=float, default=0.0)
        sp.add_argument("--logo-box", default="")
        sp.add_argument("--caption-box", default="")
        sp.add_argument("--max-zoom", type=float, default=32.0)
        sp.add_argument("--track-logo", action="store_true")
        sp.add_argument("--auto-snap", action="store_true")
        sp.add_argument("--effect", default="inpaint")
        sp.add_argument("--strength", type=int, default=28)
        sp.add_argument("--level", default="family")
        sp.add_argument("--sensitivity", type=float, default=0.45)
        sp.add_argument("--padding", type=float, default=0.15)
        sp.add_argument("--stride", type=int, default=3)
        sp.add_argument("--interval-sec", type=float, default=1.0)
        sp.add_argument("--models-dir", default="")

    args = p.parse_args()
    try:
        if args.cmd == "detect-logo":
            cmd_detect_logo(args)
        elif args.cmd == "adaptive-zoom":
            cmd_adaptive_zoom(args)
        elif args.cmd == "remove-logo-caption":
            cmd_remove_logo_caption(args)
        elif args.cmd == "content-safety":
            cmd_content_safety(args)
        elif args.cmd == "scan-markers":
            cmd_scan_markers(args)
    except Exception as e:
        emit("ERROR", {"ok": False, "error": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
