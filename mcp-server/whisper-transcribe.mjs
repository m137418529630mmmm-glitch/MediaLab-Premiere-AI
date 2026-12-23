#!/usr/bin/env node
/**
 * MediaLab AI Studio v21 — Open-Source Local Whisper Transcriber
 * Upgraded with v47 parameters: 25s slices, no_repeat_ngram_size=3, repetition_penalty=1.1,
 * explicit task="transcribe", and full Arabic/English Hallucination Filter.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const audioPath = process.argv[2];
const langArg = (process.argv[3] || "ar").toLowerCase();
const ffmpegBin = process.argv[4] || "ffmpeg";

if (!audioPath || !fs.existsSync(audioPath)) {
  process.stderr.write("ERROR: Audio file not found: " + (audioPath || "") + "\n");
  process.exit(1);
}

const HALLUCINATION_PATTERNS = [
  /dimatorzok/i, /dima\s*torzok/i, /amara\.org/i, /opensubtitles/i, /addic7ed/i, /subscene/i, /yify/i,
  /دليل\s*النطق\s*الأمريكي/i, /كيف\s*تنطق\s*كلمة/i, /american\s*pronunciation\s*guide/i, /how\s*to\s*pronounce/i,
  /نانسي\s*قنقر/i, /قنقر/i, /تمت\s*الترجمة/i, /الترجمة\s*بواسطة/i, /ترجمة\s*بواسطة/i, /قام\s*بالترجمة/i,
  /ترجمة\s*وتعديل/i, /إعداد\s*وترجمة/i, /نقل\s*وترجمة/i, /^ترجمة\s*:/i,
  /اشترك(وا)?\s*(في|بـ|معنا\s*في)?\s*القناة/i, /لا\s*تنس(ى|وا)\s*(الإشتراك|الاشتراك)/i,
  /شكرا(ً|\s*)ل(كم\s*)?(على\s*)?(مشاهدة|المشاهدة|المتابعة|الاستماع)/i,
  /شكرا(ً|\s*)(على|لـ?)\s*مشاهدة\s*الفيديو/i, /شكرا(ً|\s*)لمتابعتكم/i, /مشاهدة\s*ممتعة/i,
  /إلى\s*اللقاء\s*في\s*فيديو\s*قادم/i, /فعل(وا)?\s*زر\s*الجرس/i,
  /subtitles?\s*by/i, /subtitling\s*by/i, /captions?\s*by/i, /thank(?:s|\s+you)\s+for\s+watching/i,
  /please\s+subscribe/i, /like\s+and\s+subscribe/i, /\[music\]/i, /\(music\)/i, /♪+/
];

function isHallucination(text) {
  const t = String(text || "").trim();
  if (!t || t.length < 2) return true;
  if (/^[\s.,!?،؟…\-_=+*()\[\]{}]+$/.test(t)) return true;
  for (const re of HALLUCINATION_PATTERNS) {
    if (re.test(t)) return true;
  }
  return false;
}


// v36: Adaptive RMS Energy Speech-Onset Snapping (eliminates early captions during silence)
function snapSegmentsToSpeechOnset(audio, segments, sampleRate = 16000) {
  if (!audio || !audio.length || !segments || !segments.length) return segments;
  const hop = Math.round(sampleRate * 0.02); // 20ms window (320 samples)
  const numFrames = Math.floor(audio.length / hop);
  if (numFrames < 5) return segments;

  const rms = new Float32Array(numFrames);
  const sampleVals = [];
  for (let f = 0; f < numFrames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let k = 0; k < hop; k++) {
      const v = audio[base + k];
      sum += v * v;
    }
    const val = Math.sqrt(sum / hop);
    rms[f] = val;
    if (f % 3 === 0) sampleVals.push(val);
  }
  sampleVals.sort((a, b) => a - b);
  const noiseFloor = sampleVals[Math.floor(sampleVals.length * 0.15)] || 0.002;
  const p85 = sampleVals[Math.floor(sampleVals.length * 0.85)] || 0.04;
  const speechThresh = Math.max(0.0085, Math.min(p85 * 0.35, noiseFloor * 2.8));

  return segments.map((seg) => {
    const fStart = Math.max(0, Math.floor(seg.start / 0.02));
    const fEnd = Math.min(numFrames - 1, Math.ceil(seg.end / 0.02));
    if (fEnd - fStart < 4) return seg;

    // Walk forward from Whisper's start to find exact speech onset (2 consecutive active 20ms frames)
    let onsetFrame = fStart;
    for (let f = fStart; f <= fEnd - 2; f++) {
      if (rms[f] >= speechThresh && rms[f + 1] >= speechThresh) {
        onsetFrame = f;
        break;
      }
    }
    // Walk backward from Whisper's end to trim trailing silence
    let offsetFrame = fEnd;
    for (let f = fEnd; f >= onsetFrame + 2; f--) {
      if (rms[f] >= speechThresh * 0.75) {
        offsetFrame = f;
        break;
      }
    }
    // Tiny 25ms pre-roll on onset and 80ms tail on offset so consonants sound natural
    const newStart = Math.max(seg.start, Number((onsetFrame * 0.02 - 0.025).toFixed(3)));
    const newEnd = Math.min(seg.end, Number(((offsetFrame + 1) * 0.02 + 0.08).toFixed(3)));
    if (newEnd - newStart >= 0.25) {
      return { start: newStart, end: newEnd, text: seg.text };
    }
    return seg;
  });
}

function fmtSrtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(r)},${pad(ms, 3)}`;
}

function decodeToFloat32Pcm16k(inputFile, bin) {
  return new Promise((resolve, reject) => {
    const ff = spawn(bin, [
      "-v", "error", "-i", inputFile, "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le", "pipe:1"
    ]);
    const chunks = [];
    let errText = "";
    ff.stdout.on("data", (d) => chunks.push(d));
    ff.stderr.on("data", (d) => { errText += d.toString("utf8"); });
    ff.on("error", (e) => reject(new Error("FFmpeg not found: " + e.message)));
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error("FFmpeg audio decode failed: " + errText.slice(-240)));
      const buf = Buffer.concat(chunks);
      const count = Math.floor(buf.byteLength / 4);
      if (count < 160) return reject(new Error("Audio file is empty or unreadable."));
      const f32 = new Float32Array(count);
      for (let i = 0; i < count; i++) f32[i] = buf.readFloatLE(i * 4);
      resolve(f32);
    });
  });
}

async function main() {
  let transformers;
  try {
    transformers = await import("@xenova/transformers");
  } catch (e) {
    process.stderr.write("ERROR: حزمة Whisper Tiny غير مثبتة بعد.\n");
    process.exit(2);
  }

  const { pipeline, env } = transformers;
  const cacheDir = path.join(process.env.APPDATA || os.homedir(), "MediaLab-Premiere-AI", "whisper-cache");
  try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
  env.cacheDir = cacheDir;
  env.allowLocalModels = true;

  process.stderr.write("PROGRESS:تحويل الصوت (FFmpeg)...\n");
  const audio = await decodeToFloat32Pcm16k(audioPath, ffmpegBin);
  const totalSec = audio.length / 16000;

  process.stderr.write("PROGRESS:تحميل نموذج Whisper Tiny...\n");
  let lastPct = -1;
  const transcriber = await pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", {
    quantized: true,
    progress_callback: (p) => {
      if (p && p.status === "progress" && typeof p.progress === "number") {
        const pct = Math.round(p.progress);
        if (pct !== lastPct && pct % 10 === 0) {
          lastPct = pct;
          process.stderr.write(`PROGRESS:تحميل Whisper Tiny (${pct}%)...\n`);
        }
      }
    }
  });

  // v47 slicing method: 25s slices with no_repeat_ngram_size + repetition_penalty
  const SLICE_SAMPLES = 25 * 16000;
  const totalSlices = Math.max(1, Math.ceil(audio.length / SLICE_SAMPLES));
  const rawSegments = [];

  for (let sIdx = 0; sIdx < totalSlices; sIdx++) {
    const offset = sIdx * SLICE_SAMPLES;
    const slice = audio.subarray(offset, Math.min(audio.length, offset + SLICE_SAMPLES));
    const sliceStartSec = offset / 16000;
    process.stderr.write(`PROGRESS:Whisper (${sIdx + 1}/${totalSlices})...\n`);

    const opts = {
      task: "transcribe",
      return_timestamps: true,
      no_repeat_ngram_size: 3,
      repetition_penalty: 1.1
    };
    if (langArg === "ar") opts.language = "arabic";
    else if (langArg === "en") opts.language = "english";

    const out = await transcriber(slice, opts);
    if (Array.isArray(out?.chunks) && out.chunks.length > 0) {
      for (const ch of out.chunks) {
        const txt = String(ch.text || "").trim();
        if (isHallucination(txt)) continue;
        const r0 = Array.isArray(ch.timestamp) && typeof ch.timestamp[0] === "number" ? ch.timestamp[0] : 0;
        const r1 = Array.isArray(ch.timestamp) && typeof ch.timestamp[1] === "number" ? ch.timestamp[1] : r0 + 3;
        rawSegments.push({
          start: Number((sliceStartSec + r0).toFixed(3)),
          end: Number((sliceStartSec + Math.max(r0 + 0.5, r1)).toFixed(3)),
          text: txt
        });
      }
    } else if (typeof out?.text === "string" && !isHallucination(out.text)) {
      const dur = slice.length / 16000;
      rawSegments.push({
        start: Number(sliceStartSec.toFixed(3)),
        end: Number((sliceStartSec + Math.max(1, dur)).toFixed(3)),
        text: out.text.trim()
      });
    }
  }

  // v36: Snap every Whisper segment to the exact millisecond speech starts
  const snappedSegs = snapSegmentsToSpeechOnset(audio, rawSegments, 16000);

  // Deduplicate adjacent identical segments & clamp overlaps
  const cleanSegs = [];
  for (const seg of snappedSegs) {
    const prev = cleanSegs[cleanSegs.length - 1];
    if (prev && prev.text === seg.text) continue;
    if (prev && seg.start < prev.end) {
      prev.end = Math.max(prev.start + 0.3, Number((seg.start - 0.04).toFixed(3)));
    }
    cleanSegs.push(seg);
  }

  if (!cleanSegs.length) {
    process.stderr.write("ERROR: لم يتم التعرف على كلام واضح في الملف الصوتي.\n");
    process.exit(3);
  }

  const srtBlocks = cleanSegs.map((s, i) => `${i + 1}\n${fmtSrtTime(s.start)} --> ${fmtSrtTime(Math.min(totalSec, s.end))}\n${s.text}`);
  process.stdout.write(srtBlocks.join("\n\n") + "\n");
}

main().catch((err) => {
  process.stderr.write("ERROR: " + (err?.message || String(err)) + "\n");
  process.exit(1);
});
