#!/usr/bin/env python3
"""
MediaLab AI Studio — Offline AI Audio Separation Engine (v1.0.37)
Modes:
  - no_vocals   : Remove narrator/vocals, keep Music + External/Ambient SFX (UVR-MDX-NET-Inst_HQ_3.onnx)
  - sfx_only    : Remove narrator/vocals AND Music, keep External/Ambient SFX only
  - vocals_only : Isolate narrator/vocals only
"""

import argparse
import glob
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import median_filter
from scipy.signal import istft, stft


def emit(event_type, payload):
    try:
        sys.stdout.write(f"MLSB:{event_type}:{json.dumps(payload, ensure_ascii=False)}\n")
        sys.stdout.flush()
    except Exception:
        pass


def progress(pct, msg=""):
    emit("PROGRESS", {"pct": max(0, min(100, int(round(pct)))), "msg": msg})


def suppress_music_keep_sfx(wav_in, wav_out, strength=0.75):
    """
    Suppress sustained harmonic/tonal music beds (chords, strings, basslines)
    while preserving transient & broadband external/ambient SFX (footsteps, wind, impacts, crowd).
    Uses STFT median harmonic-percussive + narrowband tonal attenuation.
    """
    sr, data = wavfile.read(str(wav_in))
    orig_dtype = data.dtype
    if orig_dtype == np.int16:
        x = data.astype(np.float32) / 32768.0
    elif orig_dtype == np.int32:
        x = data.astype(np.float32) / 2147483648.0
    else:
        x = data.astype(np.float32)

    if x.ndim == 1:
        x = x[:, None]

    strength = max(0.25, min(0.95, float(strength)))
    # Keep FFT/median-filter working memory bounded for long narration. Read a
    # small temporal context around each block and discard its edge samples.
    if len(x) < 8:
        raise RuntimeError("Audio is too short for separation.")
    out_ch = []
    block = max(4096, sr * 8)
    context = max(2048, sr // 2)
    for ch in range(x.shape[1]):
        sig = x[:, ch]
        out = np.empty_like(sig, dtype=np.float32)
        for start in range(0, len(sig), block):
            stop = min(len(sig), start + block)
            lo, hi = max(0, start-context), min(len(sig), stop+context)
            chunk = sig[lo:hi]
            nperseg = min(2048, len(chunk))
            noverlap = int(nperseg * 0.75)
            _, _, Z = stft(chunk, fs=sr, nperseg=nperseg, noverlap=noverlap)
            mag = np.abs(Z)
            harm = median_filter(mag, size=(1, 31))
            perc = median_filter(mag, size=(19, 1))
            p_mask = (perc ** 2) / (perc ** 2 + (harm ** 2) + 1e-8)
            freqs = np.linspace(0, sr/2.0, mag.shape[0])
            bass_weight = np.where(freqs < 95.0, 0.35, 1.0)[:, None]
            keep_mask = np.clip(((1.0-strength)*0.25 + strength*p_mask)*bass_weight, 0.05, 1.0)
            _, y = istft(Z*keep_mask, fs=sr, nperseg=nperseg, noverlap=noverlap)
            out[start:stop] = y[start-lo:stop-lo]
        out_ch.append(out)
    y_out = np.stack(out_ch, axis=1)
    peak = float(np.max(np.abs(y_out))) if y_out.size else 1.0
    if peak > 0.98:
        y_out = y_out * (0.95 / peak)

    wavfile.write(str(wav_out), sr, np.clip(y_out * 32767.0, -32768, 32767).astype(np.int16))


def run_mdx_separation(input_wav, models_dir, mode, output_wav, music_strength=0.75):
    from audio_separator.separator import Separator

    Path(models_dir).mkdir(parents=True, exist_ok=True)
    tmp_dir = tempfile.mkdtemp(prefix="ml_asep_")
    try:
        progress(18, "جاري تحميل موديل فصل الصوت ONNX (UVR-MDX-NET)...")
        sep = Separator(
            model_file_dir=str(models_dir),
            output_dir=tmp_dir,
            output_format="WAV",
            normalization_threshold=0.95,
        )
        sep.load_model(model_filename="UVR-MDX-NET-Inst_HQ_3.onnx")

        progress(35, "جاري فصل صوت المعلق عن الموسيقى والأصوات الخارجية...")
        out_files = sep.separate(str(input_wav))
        full_paths = [
            f if os.path.isabs(f) else os.path.join(tmp_dir, f)
            for f in (out_files or [])
        ]
        if not full_paths:
            full_paths = glob.glob(os.path.join(tmp_dir, "*.wav"))

        vocal_file = None
        inst_file = None
        for fp in full_paths:
            low = os.path.basename(fp).lower()
            if "(vocals)" in low or ("vocal" in low and "no_vocal" not in low and "instrumental" not in low):
                vocal_file = fp
            elif "instrumental" in low or "no_vocal" in low:
                inst_file = fp


        if mode == "vocals_only":
            if not vocal_file or not os.path.exists(vocal_file):
                raise RuntimeError("لم يتم العثور على ملف الصوت المعزول (Vocals).")
            progress(92, "جاري حفظ تراك صوت المعلق المعزول...")
            shutil.copyfile(vocal_file, output_wav)
        elif mode == "sfx_only":
            if not inst_file or not os.path.exists(inst_file):
                raise RuntimeError("لم يتم العثور على ملف الخلفية بعد فصل المعلق.")
            progress(72, "جاري إزالة الموسيقى والإبقاء على الأصوات الخارجية فقط...")
            suppress_music_keep_sfx(inst_file, output_wav, strength=music_strength)
        else:
            # no_vocals (default): Music + External SFX without narrator
            if not inst_file or not os.path.exists(inst_file):
                raise RuntimeError("لم يتم العثور على ملف الخلفية بعد فصل المعلق.")
            progress(92, "جاري حفظ تراك الموسيقى والأصوات الخارجية بدون المعلق...")
            shutil.copyfile(inst_file, output_wav)

        progress(100, "اكتمل فصل الصوت بنجاح")
        emit("RESULT", {"ok": True, "output": str(output_wav), "mode": mode})
    finally:
        try:
            shutil.rmtree(tmp_dir, ignore_errors=True)
        except Exception:
            pass


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--mode", default="no_vocals", choices=["no_vocals", "sfx_only", "vocals_only"])
    p.add_argument("--music-strength", type=float, default=0.75)
    p.add_argument("--models-dir", required=True)
    args = p.parse_args()

    try:
        run_mdx_separation(
            input_wav=args.input,
            models_dir=args.models_dir,
            mode=args.mode,
            output_wav=args.output,
            music_strength=args.music_strength,
        )
    except Exception as e:
        emit("ERROR", {"ok": False, "error": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
