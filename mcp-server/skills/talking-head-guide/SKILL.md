---
name: talking-head-guide
description: Disciplined talking-head & documentary editing workflow inspired by OpenChatCut: safe session backup, timeline vs. source timestamp hygiene, retake/filler cleanup, pacing zooms, and focused visual verification.
---

# Talking-Head & Documentary Editing Guide (MediaLab MCP)

Follow this structured sequence when editing talking-head, YouTube, podcast, or documentary timelines in Adobe Premiere Pro:

## 1. Safe Session Setup
1. Call `get_timeline_info` and `get_timeline_clips` to map every video (`V1..Vn`) and audio (`A1..An`) track and check which tracks are locked.
2. Call `duplicate_sequence` before making ripple cuts or track reorganizations so the user always has an untouched backup.
3. Keep **timeline timestamps** (`startSec`/`endSec` on the sequence) strictly separate from clip source timestamps.

## 2. Clean Audio First (Rough Cut)
1. Call `transcribe_timeline_audio` (`language: "ar"` or `"en"`) to inspect every spoken sentence.
2. Spot stumbles, repeated takes, long pauses, and verbal fillers.
3. Lock music/SFX tracks if needed (`set_track_state`), then run `detect_and_cut_silences` or `cut_time_ranges` for surgical ripple removal.
4. Close unintended video gaps on `V1` with `close_gaps` while keeping the voiceover track locked.

## 3. Visual Rhythm & Pacing
1. Call `watch_timeline_scene` on key 30–60s stretches to verify framing and spot monotonous talking-head segments.
2. Apply `add_smart_zoom` (`scale: 118–135`, `easeType: "smooth"`) on punchlines or transitions every 8–15 seconds, centering `posX`/`posY` on the speaker's eyes from the captured frame.
3. Apply `add_transitions_between_cuts` (`Morph Cut` for jump cuts, or `Cross Dissolve` / `Film Dissolve` for topic shifts).
4. Add key headings or callouts via `add_graphic` (fast) or `render_remotion_motion` (custom infographics/charts).

## 4. Visual Verification Before Reporting Done
- Call `capture_timeline_frame` at edited timestamps to verify framing, caption placement, and graphic legibility.
- For small text, lower thirds, or subtle UI details, call `inspect_frame_crop` with a normalized `[left, top, width, height]` box to zoom in and confirm readability before reporting completion.
