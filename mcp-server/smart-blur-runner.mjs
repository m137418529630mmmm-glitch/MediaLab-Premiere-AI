#!/usr/bin/env node
/**
 * MediaLab AI Studio — Smart Blur & Adaptive Zoom Runner (v1.0.36)
 * Orchestrates fast FFmpeg paths (frame preview, static delogo, letterbox, audio-copy mux)
 * and lazy-provisioned Python CV/ONNX runtime for Adaptive Smart Zoom, Logo Tracking, and Content Safety.
 */

import cp from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_PY = path.join(__dirname, "smart-blur-engine.py");
const AUDIO_SEP_PY = path.join(__dirname, "audio-sep-engine.py");

function emit(type, payload) {
  process.stdout.write(`MLSB:${type}:${JSON.stringify(payload)}\n`);
}
function progress(pct, msg) {
  emit("PROGRESS", { pct: Math.max(0, Math.min(100, Math.round(pct))), msg: String(msg || "") });
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) out[k] = true;
      else { out[k] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function getRuntimeBaseDir() {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(local, "MediaLab-AI-Studio-Runtimes", "smart-blur");
  }
  return path.join(os.homedir(), ".medialab-smart-blur");
}

const children = new Set();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    for (const child of children) {
      try { child.kill(); } catch (_) {}
    }
    process.exitCode = 130;
  });
}
function runProcess(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    if (process.exitCode === 130) return reject(new Error("Cancelled"));
    const { onLine, ...spawnOpts } = opts;
    const child = cp.spawn(cmd, args, { windowsHide: true, ...spawnOpts });
    children.add(child);
    let stdout = "", stderr = "", pending = "";
    const handleLine = line => { if (line.trim() && onLine) onLine(line.trim()); };
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", txt => {
      stdout = (stdout + txt).slice(-65536);
      pending += txt;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) handleLine(line);
    });
    child.stderr?.on("data", txt => { stderr = (stderr + txt).slice(-65536); });
    child.on("error", err => { children.delete(child); reject(err); });
    child.on("close", code => {
      children.delete(child);
      handleLine(pending);
      if (code === 0 && process.exitCode !== 130) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || stdout.trim() || (process.exitCode === 130 ? "Cancelled" : `Process exited with code ${code}`)));
    });
  });
}
function readResultLine(line, state) {
  if (line.startsWith("MLSB:PROGRESS:")) process.stdout.write(line + "\n");
  else if (line.startsWith("MLSB:RESULT:")) {
    try { state.result = JSON.parse(line.slice("MLSB:RESULT:".length)); } catch (_) {}
  } else if (line.startsWith("MLSB:ERROR:")) {
    try { state.error = JSON.parse(line.slice("MLSB:ERROR:".length)).error; } catch (_) {}
  }
}
function requireResult(state, output) {
  if (state.error || !state.result?.ok) throw new Error(state.error || "Processing engine did not return success.");
  if (output && (!fs.existsSync(output) || fs.statSync(output).size === 0)) throw new Error("Output file missing or empty.");
  return state.result;
}

function findSystemPython() {
  const cands = process.platform === "win32"
    ? [["py", ["-3"]], ["python", []], ["python3", []]]
    : [["python3", []], ["python", []]];
  for (const [bin, prefix] of cands) {
    try {
      const r = cp.spawnSync(bin, [...prefix, "--version"], { encoding: "utf8", windowsHide: true, timeout: 4000 });
      if (r.status === 0 && /Python 3\./i.test((r.stdout || "") + (r.stderr || ""))) {
        return { bin, prefix };
      }
    } catch (_) {}
  }
  return null;
}

async function ensurePythonEnv(needOnnx = false, needAudioSep = false) {
  const baseDir = getRuntimeBaseDir();
  const venvDir = path.join(baseDir, "venv");
  const venvPy = process.platform === "win32"
    ? path.join(venvDir, "Scripts", "python.exe")
    : path.join(venvDir, "bin", "python");

  if (!fs.existsSync(venvPy)) {
    const sysPy = findSystemPython();
    if (!sysPy) {
      throw new Error("Python 3 غير مثبت على الجهاز. ثبّت Python 3.10+ من python.org ثم أعد المحاولة.");
    }
    fs.mkdirSync(baseDir, { recursive: true });
    progress(4, "جاري إنشاء بيئة Python المحلية لأول مرة...");
    await runProcess(sysPy.bin, [...sysPy.prefix, "-m", "venv", venvDir]);
  }

  // Check required packages
  const checkCode = needAudioSep
    ? "import audio_separator, scipy, numpy, onnxruntime; print('OK')"
    : (needOnnx
        ? "import cv2, numpy, onnxruntime; print('OK')"
        : "import cv2, numpy; print('OK')");
  const chk = cp.spawnSync(venvPy, ["-c", checkCode], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  if (chk.status !== 0) {
    const pkgs = needAudioSep
      ? ["audio-separator", "scipy", "numpy", "onnxruntime"]
      : (needOnnx
          ? ["opencv-python-headless", "numpy", "onnxruntime"]
          : ["opencv-python-headless", "numpy"]);
    progress(8, `جاري تثبيت مكتبات المعالجة الذكية (${pkgs.join(", ")}) لأول مرة...`);
    await runProcess(venvPy, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", ...pkgs]);
  }
  return { venvPy, modelsDir: path.join(baseDir, "models") };
}

function detectHwVideoEncoder(ffmpegBin) {
  try {
    const r = cp.spawnSync(ffmpegBin, ["-hide_banner", "-encoders"], { encoding: "utf8", windowsHide: true, timeout: 4000 });
    const out = String(r.stdout || "");
    if (/\bh264_nvenc\b/.test(out)) return ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "20", "-pix_fmt", "yuv420p"];
    if (/\bh264_qsv\b/.test(out)) return ["-c:v", "h264_qsv", "-global_quality", "20", "-pix_fmt", "yuv420p"];
    if (/\bh264_amf\b/.test(out)) return ["-c:v", "h264_amf", "-quality", "balanced", "-pix_fmt", "yuv420p"];
  } catch (_) {}
  return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"];
}

async function encodeAndMuxAudio(ffmpegBin, rawVideoPath, origInputPath, startSec, durSec, finalOutPath) {
  const hwArgs = detectHwVideoEncoder(ffmpegBin);
  const segArgs = [];
  if (startSec > 0) segArgs.push("-ss", String(startSec));
  if (durSec > 0) segArgs.push("-t", String(durSec));

  const tryEncode = async (vArgs, aArgs = ["-c:a", "copy"]) => {
    const ffArgs = [
      "-y",
      "-i", rawVideoPath,
      ...segArgs,
      "-i", origInputPath,
      "-map", "0:v:0",
      "-map", "1:a?",
      ...vArgs,
      ...aArgs,
      "-shortest",
      "-movflags", "+faststart",
      finalOutPath,
    ];
    await runProcess(ffmpegBin, ffArgs);
  };

  try {
    await tryEncode(hwArgs);
  } catch (_) {
    // Fallback cleanly to software libx264 if hardware encoder fails on driver/codec constraints
    try { await tryEncode(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]); }
    catch (_) { await tryEncode(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "192k"]); }
  }
}

async function runFastFfmpegFilter(ffmpegBin, inputPath, startSec, durSec, vf, finalOutPath) {
  const hwArgs = detectHwVideoEncoder(ffmpegBin);
  const segArgs = [];
  if (startSec > 0) segArgs.push("-ss", String(startSec));
  if (durSec > 0) segArgs.push("-t", String(durSec));

  const execWith = async (vArgs, aArgs = ["-c:a", "copy"]) => {
    await runProcess(ffmpegBin, [
      "-y",
      ...segArgs,
      "-i", inputPath,
      "-vf", vf,
      ...vArgs,
      ...aArgs,
      "-movflags", "+faststart",
      finalOutPath,
    ]);
  };
  try {
    await execWith(hwArgs);
  } catch (_) {
    try { await execWith(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]); }
    catch (_) { await execWith(["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "192k"]); }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || args.cmd;
  const ffmpegBin = args.ffmpeg || "ffmpeg";
  const startSec = Number(args.start || 0);
  const durSec = Number(args.duration || 0);

  let workDir = "", stageOutput = "", finalOutput = "";
  try {
    if (!["check-env","probe-media","extract-frame","delogo-static","letterbox","separate-audio","detect-logo","adaptive-zoom","remove-logo-caption","content-safety","scan-markers"].includes(cmd)) throw new Error("Unknown processing command.");
    if (cmd !== "check-env") {
      if (typeof args.input !== "string" || !fs.existsSync(args.input) || !fs.statSync(args.input).isFile()) throw new Error("Input media not found.");
      if (!Number.isFinite(startSec) || !Number.isFinite(durSec) || startSec < 0 || durSec < 0) throw new Error("Invalid media range.");
    }
    if (["extract-frame","delogo-static","letterbox","separate-audio","adaptive-zoom","remove-logo-caption","content-safety"].includes(cmd)) {
      if (typeof args.output !== "string" || path.resolve(args.input) === path.resolve(args.output)) throw new Error("Choose a different output path.");
      finalOutput = path.resolve(args.output);
      if (fs.existsSync(finalOutput)) throw new Error("Output file already exists.");
      workDir = fs.mkdtempSync(path.join(os.tmpdir(), "ml-processing-"));
      stageOutput = path.join(path.dirname(finalOutput), "." + path.basename(finalOutput, path.extname(finalOutput)) + "." + path.basename(workDir) + path.extname(finalOutput));
      args.output = stageOutput;
    }
    const finishOutput = data => {
      if (!fs.existsSync(stageOutput) || !fs.statSync(stageOutput).size) throw new Error("Output file missing or empty.");
      fs.renameSync(stageOutput, finalOutput);
      emit("RESULT", { ...data, ok: true, output: finalOutput });
    };
    if (cmd === "probe-media") {
      const probe = cp.spawnSync(ffmpegBin, ["-hide_banner", "-i", args.input], { encoding:"utf8", windowsHide:true, timeout:10000 });
      const m = String(probe.stderr || "").match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (!m) throw new Error("Could not read media duration.");
      const duration = Number(m[1])*3600+Number(m[2])*60+Number(m[3]);
      if (!(duration > 0)) throw new Error("Media duration is invalid.");
      emit("RESULT", { ok: true, duration });
      return;
    }
    if (cmd === "check-env") {
      const sysPy = findSystemPython();
      const baseDir = getRuntimeBaseDir();
      const venvPy = process.platform === "win32"
        ? path.join(baseDir, "venv", "Scripts", "python.exe")
        : path.join(baseDir, "venv", "bin", "python");
      let hasCv = false, hasOnnx = false;
      if (fs.existsSync(venvPy)) {
        const c1 = cp.spawnSync(venvPy, ["-c", "import cv2, numpy"], { windowsHide: true, timeout: 6000 });
        hasCv = c1.status === 0;
        const c2 = cp.spawnSync(venvPy, ["-c", "import onnxruntime"], { windowsHide: true, timeout: 6000 });
        hasOnnx = c2.status === 0;
      }
      emit("RESULT", { ok: true, hasPython: !!sysPy || fs.existsSync(venvPy), hasCv, hasOnnx });
      return;
    }

    if (cmd === "extract-frame") {
      const seekSec = Number(args.time || 0);
      if (!Number.isFinite(seekSec) || seekSec < 0) throw new Error("Invalid preview time.");
      await runProcess(ffmpegBin, [
        "-y", "-ss", String(seekSec), "-i", args.input,
        "-frames:v", "1", "-q:v", "3", args.output,
      ]);
      finishOutput({});
      return;
    }

    if (cmd === "delogo-static") {
      progress(15, "جاري إزالة الشعار الثابت بفلتر Delogo السريع...");
      const parts = String(args["logo-box"] || "").split(",").map(Number);
      if (parts.length !== 4 || parts.some(x=>!Number.isFinite(x)||x<0||x>1) || parts[2]<=0 || parts[3]<=0) throw new Error("حدّد منطقة الشعار أولاً.");
      // Probe frame size
      const probe = cp.spawnSync(ffmpegBin, ["-hide_banner", "-i", args.input], { encoding: "utf8", windowsHide: true, timeout: 5000 });
      const m = String(probe.stderr || "").match(/,\s*(\d{2,5})x(\d{2,5})\b/);
      const W = m ? Number(m[1]) : 1920;
      const H = m ? Number(m[2]) : 1080;
      const x = Math.max(2, Math.min(W - 6, Math.round(parts[0] * W)));
      const y = Math.max(2, Math.min(H - 6, Math.round(parts[1] * H)));
      const w = Math.max(4, Math.min(W - x - 2, Math.round(parts[2] * W)));
      const h = Math.max(4, Math.min(H - y - 2, Math.round(parts[3] * H)));
      await runFastFfmpegFilter(ffmpegBin, args.input, startSec, durSec, `delogo=x=${x}:y=${y}:w=${w}:h=${h}`, args.output);
      progress(100, "تمت إزالة الشعار بنجاح");
      finishOutput({});
      return;
    }

    if (cmd === "letterbox") {
      progress(15, "جاري تطبيق الأشرطة السينمائية (2.35:1)...");
      const barPct = Math.max(5, Math.min(25, Number(args["bar-pct"] || 12)));
      const f = (barPct / 100).toFixed(3);
      const vf = `drawbox=x=0:y=0:w=iw:h=ih*${f}:color=black@1:t=fill,drawbox=x=0:y=ih*(1-${f}):w=iw:h=ih*${f}:color=black@1:t=fill`;
      await runFastFfmpegFilter(ffmpegBin, args.input, startSec, durSec, vf, args.output);
      progress(100, "تم تطبيق الإطار السينمائي بنجاح");
      finishOutput({});
      return;
    }

    if (cmd === "separate-audio") {
      const { venvPy, modelsDir } = await ensurePythonEnv(true, true);
      const tmpWav = path.join(workDir, "input.wav");
      progress(10, "جاري استخراج الصوت من الكليب بدقة 44.1kHz...");
      const segArgs = [];
      if (startSec > 0) segArgs.push("-ss", String(startSec));
      if (durSec > 0) segArgs.push("-t", String(durSec));
      await runProcess(ffmpegBin, [
        "-y", ...segArgs, "-i", args.input,
        "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", tmpWav,
      ]);
      const mode = String(args.mode || "no_vocals");
      const musicStrength = String(args["music-strength"] || "0.75");
      const state = {};
      try {
        await runProcess(venvPy, [
          AUDIO_SEP_PY,
          "--input", tmpWav,
          "--output", args.output,
          "--mode", mode,
          "--music-strength", musicStrength,
          "--models-dir", path.join(modelsDir, "audio-sep"),
        ], {
          onLine: line => readResultLine(line, state),
        });
      } finally {
        try { fs.unlinkSync(tmpWav); } catch (_) {}
      }
      finishOutput({ ...requireResult(state, stageOutput), mode });
      return;
    }

    // Python-backed commands
    const needOnnx = cmd === "content-safety" || cmd === "scan-markers";
    const { venvPy, modelsDir } = await ensurePythonEnv(needOnnx);
    const needsMux = cmd === "adaptive-zoom" || cmd === "remove-logo-caption" || cmd === "content-safety";
    const rawTmpOut = needsMux
      ? path.join(workDir, "raw.mp4")
      : "";

    const pyArgs = [
      ENGINE_PY,
      cmd,
      "--input", args.input,
      "--start", String(startSec),
      "--duration", String(durSec),
      "--models-dir", modelsDir,
    ];
    if (needsMux) pyArgs.push("--output", rawTmpOut);
    if (args["logo-box"]) pyArgs.push("--logo-box", String(args["logo-box"]));
    if (args["caption-box"]) pyArgs.push("--caption-box", String(args["caption-box"]));
    if (args["max-zoom"]) pyArgs.push("--max-zoom", String(args["max-zoom"]));
    if (args["track-logo"]) pyArgs.push("--track-logo");
    if (args["auto-snap"]) pyArgs.push("--auto-snap");
    if (args.effect) pyArgs.push("--effect", String(args.effect));
    if (args.strength) pyArgs.push("--strength", String(args.strength));
    if (args.level) pyArgs.push("--level", String(args.level));
    if (args.sensitivity) pyArgs.push("--sensitivity", String(args.sensitivity));
    if (args.padding) pyArgs.push("--padding", String(args.padding));
    if (args.stride) pyArgs.push("--stride", String(args.stride));
    if (args["interval-sec"]) pyArgs.push("--interval-sec", String(args["interval-sec"]));

    const state = {};
    await runProcess(venvPy, pyArgs, { onLine: line => readResultLine(line, state) });
    const result = requireResult(state, needsMux ? rawTmpOut : "");
    if (needsMux) {
      progress(96, "جاري دمج الصوت الأصلي بدون إعادة ترميز (-c:a copy)...");
      await encodeAndMuxAudio(ffmpegBin, rawTmpOut, args.input, startSec, durSec, args.output);
      try { fs.unlinkSync(rawTmpOut); } catch (_) {}
      progress(100, "اكتملت المعالجة بنجاح");
      finishOutput(result);
    } else {
      emit("RESULT", result);
    }
  } catch (err) {
    emit("ERROR", { ok: false, error: err.message || String(err) });
    process.exitCode = 1;
  } finally {
    if (stageOutput) try { fs.rmSync(stageOutput,{force:true}); } catch (_) {}
    if (workDir) try { fs.rmSync(workDir,{recursive:true,force:true}); } catch (_) {}
  }
}

main();
