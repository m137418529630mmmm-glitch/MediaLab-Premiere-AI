import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_URL = process.env.MEDIALAB_BRIDGE_URL || "http://127.0.0.1:47890/api/execute";
const AUTH_TOKEN = process.env.MEDIALAB_TOKEN || "";

// Shared secret with the Premiere panel (the panel creates this file on first launch).
function readBridgeToken() {
  const file = path.join(process.env.APPDATA || os.homedir(), "MediaLab-Premiere-AI", "bridge.token");
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

async function callPremiere(action, params = {}, timeoutMs = 120000) {
  try {
    const resp = await fetch(BRIDGE_URL, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "Content-Type": "application/json", "x-medialab-token": readBridgeToken() },
      body: JSON.stringify({ action, params })
    });
    if (resp.status === 401) {
      return { ok: false, error: "Bridge rejected the token. Reopen the MediaLab panel in Premiere Pro once, then retry." };
    }
    return await resp.json();
  } catch (e) {
    return { ok: false, error: "Cannot reach Premiere Pro. Open Window > Extensions > MediaLab AI Studio first. (" + e.message + ")" };
  }
}



async function resolveMcpExchangeDirs() {
  let projectDir = "";
  try {
    const info = await callPremiere("get_timeline_info");
    const pd = info?.data?.projectDir || info?.projectDir || "";
    if (pd && fs.existsSync(pd)) projectDir = String(pd).trim();
  } catch (_) {}

  const appData = process.env.APPDATA || os.homedir();
  const extDir = path.join(appData, "Adobe", "CEP", "extensions", "com.medialab.premiere.ai");
  const root = projectDir
    ? path.join(projectDir, "MediaLab AI Studio", "MCP")
    : (fs.existsSync(extDir) ? path.join(extDir, "MCP") : path.join(getAppDataDir(), "MCP"));
  const inputDir = path.join(root, "input");
  const outputDir = path.join(root, "output");
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  const readme = path.join(root, "README.txt");
  if (!fs.existsSync(readme)) {
    try {
      fs.writeFileSync(readme, [
        "MediaLab AI Studio — Per-Project MCP Folder (input / output)",
        "1) input  <- Place music tracks, reference videos, or media for MCP to import into this project.",
        "2) output <- Exported audio (MP3), mastered crossfaded music mixes, 9:16 Reels, and Remotion clips."
      ].join("\r\n"), "utf8");
    } catch (_) {}
  }
  return { root, inputDir, outputDir, projectDir, scope: projectDir ? "project" : "fallback" };
}

async function analyzeVoiceEnvelopeDb(ffmpegBin, voicePath, windowSec = 0.5) {
  return new Promise((resolve) => {
    const sampleRate = 8000;
    const samplesPerWin = Math.max(1, Math.round(sampleRate * windowSec));
    const child = spawn(ffmpegBin, [
      "-hide_banner", "-loglevel", "error",
      "-i", voicePath,
      "-vn", "-ac", "1", "-ar", String(sampleRate),
      "-f", "s16le", "pipe:1"
    ], { windowsHide: true });

    const chunks = [];
    let failed = false;
    child.on("error", () => { failed = true; resolve(null); });
    child.stdout.on("data", (d) => chunks.push(d));
    child.on("close", (code) => {
      if (failed || code !== 0 || !chunks.length) return resolve(null);
      const buf = Buffer.concat(chunks);
      const totalSamples = Math.floor(buf.length / 2);
      if (totalSamples < sampleRate * 0.5) return resolve(null);

      const envDb = [];
      const speechSamplesDb = [];
      for (let offset = 0; offset < totalSamples; offset += samplesPerWin) {
        const end = Math.min(totalSamples, offset + samplesPerWin);
        let sumSq = 0;
        const count = end - offset;
        for (let i = offset; i < end; i++) {
          const s = buf.readInt16LE(i * 2) / 32768;
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, count));
        const db = rms > 1e-6 ? 20 * Math.log10(rms) : -90;
        envDb.push(db);
        if (db > -44) speechSamplesDb.push(db);
      }

      speechSamplesDb.sort((a, b) => a - b);
      const medianSpeechDb = speechSamplesDb.length
        ? speechSamplesDb[Math.floor(speechSamplesDb.length * 0.5)]
        : -20;

      resolve({
        windowSec,
        durationSec: totalSamples / sampleRate,
        medianSpeechDb,
        envDb
      });
    });
  });
}

function buildDynamicGainCurve(voiceEnv, baseDuckDb, totalDurationSec) {
  const winSec = voiceEnv.windowSec || 0.5;
  const numWins = Math.max(1, Math.ceil(totalDurationSec / winSec));
  const med = voiceEnv.medianSpeechDb;
  const rawDb = new Float32Array(numWins);

  for (let i = 0; i < numWins; i++) {
    const vDb = i < voiceEnv.envDb.length ? voiceEnv.envDb[i] : -90;
    if (vDb < -44) {
      // Check if sustained pause (>= 1.0s) so music gently swells in pauses without pumping on tiny breaths
      const prevSilent = i > 0 ? voiceEnv.envDb[i - 1] < -44 : true;
      const nextSilent = i + 1 < voiceEnv.envDb.length ? voiceEnv.envDb[i + 1] < -44 : true;
      rawDb[i] = (prevSilent || nextSilent) ? Math.min(-10, baseDuckDb + 5.5) : baseDuckDb;
    } else if (vDb < med - 2.5) {
      // Narrator is speaking quieter here -> lower music proportionally so narrator stays clear!
      const drop = med - vDb;
      rawDb[i] = Math.max(-38, baseDuckDb - drop * 0.85);
    } else {
      // Normal or louder speech -> keep clean bed at baseDuckDb (slightly tighter if narrator is loud)
      const boost = Math.max(0, vDb - med);
      rawDb[i] = Math.max(-34, Math.min(baseDuckDb + 1.5, baseDuckDb + boost * 0.15));
    }
  }

  // Smooth attack (fast duck down) & release (gentle swell up)
  const smoothDb = new Float32Array(numWins);
  smoothDb[0] = rawDb[0];
  for (let i = 1; i < numWins; i++) {
    const prev = smoothDb[i - 1];
    const target = rawDb[i];
    const alpha = target < prev ? 0.55 : 0.28;
    smoothDb[i] = prev + (target - prev) * alpha;
  }
  const gains = new Float32Array(numWins);
  for (let i = 0; i < numWins; i++) gains[i] = Math.pow(10, smoothDb[i] / 20);
  return { winSec, gains };
}

async function applyEnvelopeToAudioFile(ffmpegBin, inputAudio, outputWav, curve) {
  return new Promise((resolve, reject) => {
    const sr = 48000;
    const dec = spawn(ffmpegBin, [
      "-hide_banner", "-loglevel", "error",
      "-i", inputAudio,
      "-ac", "2", "-ar", String(sr),
      "-f", "s16le", "pipe:1"
    ], { windowsHide: true });

    const enc = spawn(ffmpegBin, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "s16le", "-ar", String(sr), "-ac", "2", "-i", "pipe:0",
      "-c:a", "pcm_s16le", outputWav
    ], { windowsHide: true });

    let frameIdx = 0;
    let leftover = Buffer.alloc(0);
    let errMsg = "";
    dec.stderr.on("data", (d) => { errMsg += d.toString(); });
    enc.stderr.on("data", (d) => { errMsg += d.toString(); });
    dec.on("error", reject);
    enc.on("error", reject);

    const winSec = curve.winSec;
    const gains = curve.gains;
    const maxIdx = gains.length - 1;

    dec.stdout.on("data", (chunk) => {
      const buf = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
      const alignedLen = buf.length - (buf.length % 4);
      leftover = alignedLen < buf.length ? buf.subarray(alignedLen) : Buffer.alloc(0);
      if (!alignedLen) return;

      const out = Buffer.allocUnsafe(alignedLen);
      const frames = alignedLen / 4;
      for (let f = 0; f < frames; f++) {
        const t = (frameIdx++) / sr;
        const pos = t / winSec;
        const idx0 = Math.min(maxIdx, Math.floor(pos));
        const idx1 = Math.min(maxIdx, idx0 + 1);
        const frac = pos - Math.floor(pos);
        const g = gains[idx0] + (gains[idx1] - gains[idx0]) * frac;

        const off = f * 4;
        let l = Math.round(buf.readInt16LE(off) * g);
        let r = Math.round(buf.readInt16LE(off + 2) * g);
        if (l > 32767) l = 32767; else if (l < -32768) l = -32768;
        if (r > 32767) r = 32767; else if (r < -32768) r = -32768;
        out.writeInt16LE(l, off);
        out.writeInt16LE(r, off + 2);
      }
      if (!enc.stdin.write(out)) {
        dec.stdout.pause();
        enc.stdin.once("drain", () => dec.stdout.resume());
      }
    });

    dec.stdout.on("end", () => {
      try { enc.stdin.end(); } catch (_) {}
    });

    enc.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputWav)) resolve(outputWav);
      else reject(new Error(errMsg || ("FFmpeg envelope render exited with code " + code)));
    });
  });
}

async function buildCrossfadedMusicBed(ffmpegBin, segments, totalDurationSec, crossfadeSec, outFile) {
  // segments: [{ filePath, segDur }]
  const xf = Math.max(0.5, Math.min(6, Number(crossfadeSec) || 3));
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const seg of segments) {
    args.push("-stream_loop", "-1", "-i", seg.filePath);
  }

  const filterParts = [];
  for (let i = 0; i < segments.length; i++) {
    const needDur = segments[i].segDur + (i < segments.length - 1 ? xf : 0.5);
    const tStart = Math.max(0, Number(segments[i].trimStartSec) || 0);
    const gDb = Number(segments[i].gainDb) || 0;
    const gainExpr = Math.abs(gDb) >= 0.1 ? `,volume=${gDb.toFixed(1)}dB` : "";
    filterParts.push(
      `[${i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,` +
      `atrim=start=${tStart.toFixed(3)}:duration=${needDur.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `dynaudnorm=f=200:g=15:p=0.9:m=6${gainExpr}[s${i}]`
    );
  }

  let curLabel = "s0";
  for (let i = 1; i < segments.length; i++) {
    const nextLabel = i === segments.length - 1 ? "mixed" : `m${i}`;
    filterParts.push(`[${curLabel}][s${i}]acrossfade=d=${xf.toFixed(2)}:c1=qsin:c2=qsin[${nextLabel}]`);
    curLabel = nextLabel;
  }

  const fadeOutDur = Math.min(3.5, Math.max(0.8, totalDurationSec * 0.08));
  const fadeOutStart = Math.max(0, totalDurationSec - fadeOutDur);
  filterParts.push(
    `[${curLabel}]atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
    `afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOutDur.toFixed(3)}[out]`
  );

  args.push("-filter_complex", filterParts.join(";"), "-map", "[out]", "-c:a", "pcm_s16le", outFile);
  await execFileAsync(ffmpegBin, args, { timeout: 240000, windowsHide: true });
  return outFile;
}

function getAppDataDir() {
  return path.join(process.env.APPDATA || os.homedir(), "MediaLab-Premiere-AI");
}

function resolveRuntimePaths() {
  try {
    const raw = fs.readFileSync(path.join(getAppDataDir(), "runtime-paths.json"), "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function resolveFfmpegBin() {
  const rt = resolveRuntimePaths();
  if (rt.ffmpeg && fs.existsSync(rt.ffmpeg)) return rt.ffmpeg;
  return process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
}

function resolveNpmCommand() {
  const rt = resolveRuntimePaths();
  if (process.platform === "win32") {
    const dirs = [rt.node && path.dirname(rt.node), path.dirname(process.execPath),
      ...(process.env.PATH || "").split(path.delimiter)];
    for (const dir of dirs) {
      if (!dir || !path.isAbsolute(dir)) continue;
      const cli = path.join(dir, "node_modules", "npm", "bin", "npm-cli.js");
      if (fs.existsSync(cli)) return { bin: process.execPath, args: [cli] };
    }
    throw new Error("npm-cli.js not found. Install the Node.js runtime with npm.");
  }
  if (rt.node && fs.existsSync(rt.node)) {
    const npm = path.join(path.dirname(rt.node), "npm");
    if (fs.existsSync(npm)) return { bin: npm, args: [] };
  }
  return { bin: "npm", args: [] };
}

function formatMmSs(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function parseTimestampSec(ts) {
  const parts = String(ts || "").trim().replace(",", ".").split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(parts[0]) || 0;
}

function parseSubtitleSidecar(videoPath) {
  const base = videoPath.replace(/\.[^.]+$/, "");
  for (const ext of [".srt", ".vtt"]) {
    const subPath = base + ext;
    if (!fs.existsSync(subPath)) continue;
    try {
      const raw = fs.readFileSync(subPath, "utf8").replace(/\r\n/g, "\n");
      const cues = [];
      for (const block of raw.split(/\n{2,}/)) {
        const lines = block.trim().split("\n").filter(Boolean);
        const timeIdx = lines.findIndex((l) => l.includes("-->"));
        if (timeIdx === -1) continue;
        const [a, b] = lines[timeIdx].split("-->").map((x) => x.trim().split(/\s+/)[0]);
        const text = lines.slice(timeIdx + 1).join(" ").replace(/<[^>]+>/g, "").trim();
        if (text) cues.push({ start: parseTimestampSec(a), end: parseTimestampSec(b), text });
      }
      return { path: subPath, cues };
    } catch {
      return null;
    }
  }
  return null;
}

function extractSpokenAround(segments, sec, windowSec = 3.5) {
  if (!Array.isArray(segments) || !segments.length) return "";
  const hits = segments
    .filter((seg) => {
      const st = Number(seg.start ?? seg.startSec ?? 0);
      const en = Number(seg.end ?? seg.endSec ?? st + 2);
      return en >= sec - windowSec && st <= sec + windowSec;
    })
    .map((seg) => String(seg.text || "").trim())
    .filter(Boolean);
  return hits.join(" ").slice(0, 320);
}

async function probeVideoDurationSec(ffmpegBin, filePath) {
  try {
    await execFileAsync(ffmpegBin, ["-i", filePath], { timeout: 15000, windowsHide: true });
    return 0;
  } catch (err) {
    const stderr = String(err.stderr || err.message || "");
    const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
}

function createMediaLabMcpServer() {
  const server = new McpServer({
    name: "medialab-premiere-ai",
    version: "1.0.40"
  });

  server.tool(
    "get_timeline_info",
    "Read the active Adobe Premiere Pro project, sequence name, duration, playhead position, track counts, and selected clips.",
    {},
    async () => {
      const res = await callPremiere("get_timeline_info");
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "duplicate_sequence",
    "Duplicate the active Premiere Pro sequence as a safe backup before making edits.",
    { newName: z.string().default("MediaLab_AI_Edit").describe("Name for the new duplicated sequence") },
    async ({ newName }) => {
      const res = await callPremiere("duplicate_sequence", { newName });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "detect_and_cut_silences",
    "Analyze the active/selected clip with FFmpeg and automatically cut silent segments with ripple delete.",
    {
      thresholdDb: z.number().default(-38).describe("Silence noise threshold in dB (e.g. -38)"),
      minSilenceSec: z.number().default(0.35).describe("Minimum silence duration in seconds"),
      paddingSec: z.number().default(0.1).describe("Padding to keep around speech in seconds")
    },
    async (args) => {
      const res = await callPremiere("detect_and_cut_silences", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "add_smart_zoom",
    "Add a smooth keyframed zoom-in and zoom-out at the current playhead position.",
    {
      scale: z.number().min(105).max(300).default(135).describe("Target zoom scale percentage"),
      posX: z.number().min(0).max(1).default(0.5).describe("Normalized X focus point (0.5 = center)"),
      posY: z.number().min(0).max(1).default(0.5).describe("Normalized Y focus point (0.5 = center)"),
      durationSec: z.number().min(0.5).max(30).default(2.5).describe("Total zoom duration in seconds"),
      easeType: z.enum(["smooth", "fast", "gentle"]).default("smooth"),
      trackIndex: z.number().int().default(0).describe("Video track index (0 = V1, 1 = V2)"),
      useAdjustmentLayer: z.boolean().default(false).describe("Pro mode: place the zoom on an Adjustment Layer on the track above (needs one Adjustment Layer in the project and an empty track above)"),
      timeSec: z.number().optional().describe("Optional timeline timestamp in seconds (defaults to current playhead)")
    },
    async (args) => {
      const res = await callPremiere("add_smart_zoom", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "import_media_to_timeline",
    "Import a local image, PNG, GIF, video, or audio file and insert it onto the Premiere Pro timeline at the playhead.",
    {
      filePath: z.string().describe("Full Windows file path on the editing PC"),
      trackIndex: z.number().int().default(1).describe("Target track index (1 = V2 or A2)"),
      isAudioOnly: z.boolean().default(false)
    },
    async (args) => {
      const res = await callPremiere("import_media", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "import_srt_captions",
    "Save a full SRT subtitle track in Premiere Pro. ONLY call this when the user explicitly requests full SRT subtitles — DO NOT call it when the user only asks for Highlight Captions (المميز) or Titles.",
    { srtContent: z.string().describe("Valid SRT subtitle content") },
    async ({ srtContent }) => {
      const res = await callPremiere("import_srt_captions", { srtContent });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "add_timeline_marker",
    "Place a named marker on the Premiere Pro timeline.",
    {
      timeSec: z.number().optional().describe("Timestamp in seconds (defaults to playhead)"),
      name: z.string().default("AI Note"),
      comment: z.string().default(""),
      colorIndex: z.number().int().min(0).max(7).default(0)
    },
    async (args) => {
      const res = await callPremiere("add_marker", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "apply_color_grade",
    "Apply Lumetri Color adjustments to selected clips on the Premiere Pro timeline.",
    {
      exposure: z.number().optional(),
      contrast: z.number().optional(),
      saturation: z.number().optional(),
      temperature: z.number().optional()
    },
    async (args) => {
      const res = await callPremiere("apply_color_grade", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  const TRANSITIONS = [
    "Cross Dissolve", "Film Dissolve", "Additive Dissolve", "Non-Additive Dissolve", "Dip to Black", "Dip to White", "Blur Dissolve", "Morph Cut",
    "Block Motion", "Flip Motion", "Fold Motion", "Pop Motion", "Pull Motion", "Spin Motion", "Spring Motion", "Travel Motion",
    "Push", "Slide", "Roll", "3D Roll", "Film Roll", "Band Slide", "Center Split", "Split", "Barn Doors",
    "3D Spin", "3D Spinback", "Cross Zoom", "Zoom Blur", "Stripe", "Solarize", "Burn Chroma", "Soft Wipe",
    "Louver", "Mirror", "Page Peel", "Slice", "Wave", "Page Turn",
    "Linear Wipe", "Clock Wipe", "Radial Wipe", "Stretch Wipe", "Band Wipe", "Inset", "Star Wipe",
    "Iris Round", "Iris Box", "Iris Diamond", "Iris Cross",
    "Smooth Mix", "Dynamic Mix", "Stylish Mix", "Pro Mix"
  ];
  const MIXES = {
    "Smooth Mix": "Cross Dissolve|Film Dissolve|Dip to Black",
    "Dynamic Mix": "Cross Zoom|Push|Spin Motion|Pull Motion|Travel Motion",
    "Stylish Mix": "Blur Dissolve|Zoom Blur|Stripe|Slice|Linear Wipe",
    "Pro Mix": "Cross Dissolve|Film Dissolve|Cross Zoom|Push|Pull Motion"
  };

  server.tool(
    "add_transitions_between_cuts",
    "Automatically add a video transition at every cut between touching clips on the timeline (ideal right after cutting silences). 'Morph Cut' is best for talking-head jump cuts; 'Pro Mix' rotates several professional styles.",
    {
      transition: z.enum(TRANSITIONS).default("Cross Dissolve"),
      durationSec: z.number().min(0.1).max(3).default(0.5),
      trackIndex: z.number().int().default(-1).describe("-1 = all video tracks, 0 = V1, 1 = V2"),
      audioCrossfade: z.boolean().default(false).describe("Also add a Constant Power audio crossfade at each cut")
    },
    async ({ transition, durationSec, trackIndex, audioCrossfade }) => {
      const res = await callPremiere("add_transitions", {
        transitions: MIXES[transition] || transition,
        durationSec, trackIndex, audioCrossfade
      });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "auto_zoom_images",
    "Apply natural random Ken-Burns zoom (random zoom-in/out + random pan direction, zero black bars) to every still image on the timeline.",
    {
      zoomPct: z.number().min(105).max(200).default(116).describe("Target zoom as % of the image's current scale"),
      driftPct: z.number().min(0).max(15).default(3).describe("Side drift amount in %"),
      trackIndex: z.number().int().default(-1).describe("-1 = all video tracks"),
      randomMode: z.boolean().default(true).describe("Randomize zoom-in/out and pan direction per image")
    },
    async (args) => {
      const res = await callPremiere("auto_zoom_images", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "remove_all_auto_zoom",
    "Remove all Motion Scale & Position zoom keyframes from clips/images on the timeline and restore their original base scale.",
    {
      trackIndex: z.number().int().default(-1).describe("-1 = all video tracks, 0 = V1, 1 = V2")
    },
    async (args) => {
      const res = await callPremiere("remove_all_auto_zoom", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "remove_smart_zoom",
    "Remove zoom keyframes from the selected clip or clip under the playhead and restore its original scale.",
    {
      trackIndex: z.number().int().default(-1).describe("-1 = auto/all tracks")
    },
    async (args) => {
      const res = await callPremiere("remove_smart_zoom", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "apply_effect",
    "Apply a built-in Premiere video effect to the currently selected clips.",
    {
      effectName: z.enum([
        "Gaussian Blur", "Directional Blur", "Camera Blur", "Sharpen", "Unsharp Mask",
        "Brightness & Contrast", "Black & White", "Tint", "Mirror", "Mosaic", "Crop",
        "Lens Distortion", "Echo", "Ultra Key", "Warp Stabilizer"
      ])
    },
    async (args) => {
      const res = await callPremiere("apply_effect", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "list_graphic_styles",
    "List the built-in animated title and lower-third styles with their numbers.",
    {},
    async () => {
      const res = await callPremiere("list_graphics", {});
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "add_graphic",
    "Render an animated title or lower third (original built-in designs, Arabic supported) as a transparent clip and place it at the playhead. Use list_graphic_styles for style numbers.",
    {
      kind: z.enum(["title", "lower_third"]).describe("title = full-screen title, lower_third = name/caption bar. Use an index from list_graphic_styles."),
      style: z.number().int().min(1).default(1),
      text: z.string().describe("Main text, e.g. a name or title"),
      subtitle: z.string().default("").describe("Optional second line"),
      durationSec: z.number().min(2).max(30).default(5),
      trackIndex: z.number().int().default(4).describe("Video track index (3 = V4 captions, 4 = V5 titles)"),
      font: z.string().optional().describe("Installed font name"),
      scale: z.number().min(45).max(130).default(85).describe("Title/caption visual size percentage (45–130, default 85)")
    },
    async (args) => {
      const cleanTxt = String(args.text || "").replace(/^[\s.,،؛:!؟…\-–—•"«»']+|[\s.,،؛:!؟…\-–—•"«»']+$/g, "").trim();
      const res = await callPremiere("add_graphic", { ...args, text: cleanTxt || args.text, kind: args.kind === "title" ? "title" : "lower" });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "add_graphics_batch",
    "FAST BATCH GRAPHICS RENDER & INSERT (PREFERRED FOR FULL VIDEOS): Render and place up to 80 titles & highlight lower-thirds in parallel in ONE single call at their exact timeline timestamps (startSec) without calling set_playhead or add_graphic one-by-one. Uses ProRes 4444 transparent overlays matched to the active sequence FPS.",
    {
      items: z.array(z.object({
        kind: z.enum(["title", "lower_third"]).describe("title = chapter/section title, lower_third = highlight caption"),
        style: z.number().int().min(1).default(1).describe("Style index from list_graphic_styles"),
        text: z.string().describe("Exact verbatim spoken text (no leading/trailing punctuation)"),
        subtitle: z.string().default("").describe("Optional second line"),
        startSec: z.number().min(0).describe("Exact timeline start timestamp in seconds"),
        durationSec: z.number().min(1.2).max(20).default(3).describe("Clip duration on timeline in seconds"),
        trackIndex: z.number().int().min(0).default(3).describe("Video track index (3 = V4 captions, 4 = V5 titles)"),
        scale: z.number().min(45).max(130).default(85).describe("Visual size percentage (45–130)"),
        position: z.enum(["right", "left", "center", "top-right", "top-left"]).optional()
      })).min(1).max(80)
    },
    async ({ items }) => {
      const cleaned = items.map((it) => ({
        ...it,
        text: String(it.text || "").replace(/^[\s.,،؛:!؟…\-–—•"«»']+|[\s.,،؛:!؟…\-–—•"«»']+$/g, "").trim() || it.text,
        kind: it.kind === "title" ? "title" : "lower"
      }));
      const res = await callPremiere("add_graphics_batch", { items: cleaned }, 300000);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "get_timeline_clips",
    "List EVERY clip across all video (V1..Vn) and audio (A1..An) tracks with track lock/mute status, clipIndex, name, startSec, endSec, durationSec, mediaPath, isStill, selected, and disabled.",
    {},
    async () => {
      const res = await callPremiere("get_timeline_clips");
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "set_playhead",
    "Move the Premiere Pro timeline playhead to an exact timestamp in seconds.",
    { timeSec: z.number().min(0).describe("Target timeline position in seconds") },
    async (args) => {
      const res = await callPremiere("set_playhead", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "set_track_state",
    "Lock, unlock, mute, or unmute a specific video or audio track (e.g. lock A1 before ripple/gap operations so voiceover stays untouched).",
    {
      kind: z.enum(["video", "audio"]).default("video"),
      trackIndex: z.number().int().min(0).describe("0 = V1/A1, 1 = V2/A2, etc."),
      locked: z.boolean().optional().describe("true = lock track, false = unlock track"),
      muted: z.boolean().optional().describe("true = mute track, false = unmute track")
    },
    async (args) => {
      const res = await callPremiere("set_track_state", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "move_clip",
    "Move a clip in time and/or move it across video or audio tracks (preserving its in/out trim points).",
    {
      kind: z.enum(["video", "audio"]).default("video"),
      fromTrackIndex: z.number().int().min(0).describe("Current track index (0 = V1/A1)"),
      clipIndex: z.number().int().min(0).describe("Clip index from get_timeline_clips"),
      toTrackIndex: z.number().int().min(0).optional().describe("Destination track index (defaults to same track)"),
      newStartSec: z.number().min(0).optional().describe("New timeline start time in seconds (defaults to current start)")
    },
    async (args) => {
      const res = await callPremiere("move_clip", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "flatten_video_tracks",
    "Smartly move clips from upper video tracks (V2, V3, V4...) down to a single target track (default V1) without overwriting existing clips.",
    {
      targetTrackIndex: z.number().int().min(0).default(0).describe("Destination track (0 = V1)"),
      sourceTracksCsv: z.string().default("").describe("Optional comma-separated source track indices e.g. '1,2,3' (empty = all tracks above target)"),
      skipOverlaps: z.boolean().default(true).describe("Skip clips that would overlap an existing clip on the target track")
    },
    async (args) => {
      const res = await callPremiere("flatten_video_tracks", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "delete_clips",
    "Delete specific clip(s) by trackIndex/clipIndex (or delete currently selected clips if targets is empty), with optional ripple delete.",
    {
      targets: z.array(z.object({
        kind: z.enum(["video", "audio"]).default("video"),
        trackIndex: z.number().int().min(0),
        clipIndex: z.number().int().min(0)
      })).default([]).describe("List of clips to delete (leave empty to delete selected clips)"),
      ripple: z.boolean().default(false).describe("true = ripple delete (close gap), false = lift delete")
    },
    async (args) => {
      const res = await callPremiere("delete_clips", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "razor_cut",
    "Split/cut clips on the timeline at exact timestamp(s) in seconds.",
    {
      times: z.array(z.number().positive()).min(1).describe("Array of cut timestamps in seconds"),
      trackIndex: z.number().int().default(-1).describe("-1 = all unlocked tracks, or 0 = V1, 1 = V2")
    },
    async (args) => {
      const res = await callPremiere("razor_cut", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "trim_clip",
    "Trim a clip's start and/or end time on the timeline.",
    {
      kind: z.enum(["video", "audio"]).default("video"),
      trackIndex: z.number().int().min(0),
      clipIndex: z.number().int().min(0),
      newStartSec: z.number().min(0).optional(),
      newEndSec: z.number().positive().optional()
    },
    async (args) => {
      const res = await callPremiere("trim_clip", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "close_gaps",
    "Close all empty gaps between clips on a specific video track (e.g. V1) without touching audio tracks.",
    {
      trackIndex: z.number().int().min(0).default(0).describe("Video track index (0 = V1)")
    },
    async (args) => {
      const res = await callPremiere("close_gaps", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "cut_time_ranges",
    "Cut and ripple-delete exact time ranges [{start, end}] from the timeline — ideal for removing unwanted spoken words, mistakes, retakes, or filler phrases found via transcribe_timeline_audio.",
    {
      ranges: z.array(z.object({
        start: z.number().min(0).describe("Start time in timeline seconds"),
        end: z.number().positive().describe("End time in timeline seconds")
      })).min(1)
    },
    async (args) => {
      const res = await callPremiere("cut_time_ranges", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "set_clip_volume",
    "Adjust audio volume level (in dB, e.g. -6, 0, +3) on a specific audio clip or all selected audio clips.",
    {
      trackIndex: z.number().int().default(-1).describe("-1 = selected audio clips, or 0 = A1, 1 = A2"),
      clipIndex: z.number().int().default(-1).describe("-1 = all clips on trackIndex (or selected)"),
      gainDb: z.number().min(-48).max(15).default(0).describe("Target volume level in dB")
    },
    async (args) => {
      const res = await callPremiere("set_clip_volume", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "set_clip_enabled",
    "Enable or disable (mute/hide) a specific video or audio clip on the timeline.",
    {
      kind: z.enum(["video", "audio"]).default("video"),
      trackIndex: z.number().int().min(0),
      clipIndex: z.number().int().min(0),
      disabled: z.boolean().describe("true = disable/hide clip, false = enable clip")
    },
    async (args) => {
      const res = await callPremiere("set_clip_enabled", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "capture_timeline_frame",
    "SEE THE VIDEO: Capture an actual JPEG frame from the topmost visible video clip at timeSec (or current playhead) and return it as a real image so you can visually inspect framing, subjects, text, or color.",
    {
      timeSec: z.number().min(0).optional().describe("Timeline timestamp in seconds (defaults to current playhead)"),
      width: z.number().int().min(320).max(1280).default(960).describe("Output image width in pixels")
    },
    async (args) => {
      const res = await callPremiere("capture_timeline_frame", args);
      if (!res || !res.ok || !res.data || !res.data.imageBase64) {
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      const { imageBase64, mimeType, ...meta } = res.data;
      return {
        content: [
          { type: "image", data: imageBase64, mimeType: mimeType || "image/jpeg" },
          { type: "text", text: JSON.stringify({ ok: true, ...meta }, null, 2) }
        ]
      };
    }
  );

  server.tool(
    "capture_storyboard_frames",
    "SEE A WHOLE SCENE: Capture 2 to 6 evenly spaced JPEG frames across a timeline range [startSec..endSec] so you can visually review pacing, B-roll coverage, and framing.",
    {
      startSec: z.number().min(0).default(0),
      endSec: z.number().positive().optional(),
      count: z.number().int().min(2).max(6).default(4)
    },
    async (args) => {
      const res = await callPremiere("capture_storyboard_frames", args);
      if (!res || !res.ok || !res.data || !Array.isArray(res.data.frames)) {
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      const blocks = [];
      for (const fr of res.data.frames) {
        blocks.push({ type: "image", data: fr.imageBase64, mimeType: fr.mimeType || "image/jpeg" });
        blocks.push({ type: "text", text: `Frame @ ${fr.timelineSec}s — ${fr.clipName} (V${(fr.trackIndex || 0) + 1})` });
      }
      return { content: blocks };
    }
  );

  server.tool(
    "transcribe_timeline_audio",
    "HEAR THE VOICEOVER: Transcribe the active timeline audio/voiceover with exact timeline timestamps (word-level & segment-level) so you can read what is spoken, spot retakes/mistakes/fillers, and remove them with cut_time_ranges.",
    {
      timeSec: z.number().min(0).optional().describe("Timestamp on timeline to pick audio clip (defaults to playhead / first clip)"),
      language: z.string().default("ar").describe("Language code: 'ar', 'en', or 'auto'")
    },
    async (args) => {
      const res = await callPremiere("transcribe_timeline_audio", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );

  server.tool(
    "get_editing_skills",
    "Return the MediaLab Premiere Pro editing best practices and workflow instructions.",
    {},
    async () => {
      const skillsText = fs.readFileSync(path.join(__dirname, "SKILLS.md"), "utf8");
      return { content: [{ type: "text", text: skillsText }] };
    }
  );

  server.tool(
    "get_motion_graphics_skills",
    "Return the universal Motion Graphics & Remotion craft skill (design rules, motion patterns, theme template) compatible with Antigravity, Gemini, Codex, ChatGPT, Cursor, and Claude.",
    {
      section: z.enum(["all", "skill", "design_rules", "motion_patterns", "theme"]).default("skill").describe("Which part of the motion graphics skill to load")
    },
    async ({ section }) => {
      const base = path.join(__dirname, "skills", "motion-graphics");
      const readSafe = (rel) => {
        try { return fs.readFileSync(path.join(base, rel), "utf8"); } catch { return ""; }
      };
      let out = "";
      if (section === "skill") out = readSafe("SKILL.md");
      else if (section === "design_rules") out = readSafe(path.join("references", "design-rules.md"));
      else if (section === "motion_patterns") out = readSafe(path.join("references", "motion-patterns.md"));
      else if (section === "theme") out = readSafe(path.join("assets", "theme.ts"));
      else {
        out = [
          readSafe("SKILL.md"),
          "\n\n=== DESIGN RULES ===\n\n" + readSafe(path.join("references", "design-rules.md")),
          "\n\n=== MOTION PATTERNS ===\n\n" + readSafe(path.join("references", "motion-patterns.md")),
          "\n\n=== THEME TEMPLATE ===\n\n" + readSafe(path.join("assets", "theme.ts"))
        ].join("");
      }
      return { content: [{ type: "text", text: out || "Motion graphics skill files not found." }] };
    }
  );


  server.tool(
    "get_video_watch_skill",
    "Return the MediaLab Video Watch skill (inspired by bradautomates/claude-video) for visually inspecting Premiere Pro sequences or local reference videos with aligned keyframes and spoken transcripts.",
    {},
    async () => {
      try {
        const txt = fs.readFileSync(path.join(__dirname, "skills", "video-watch", "SKILL.md"), "utf8");
        return { content: [{ type: "text", text: txt }] };
      } catch {
        return { content: [{ type: "text", text: "Video watch skill file not found." }] };
      }
    }
  );

  server.tool(
    "get_remotion_skill",
    "Return the Remotion-to-Premiere motion graphics skill (React/TSX contract, transparent ProRes 4444 alpha overlays, Arabic RTL typography, and auto-import into Premiere Pro).",
    {},
    async () => {
      try {
        const txt = fs.readFileSync(path.join(__dirname, "skills", "remotion-premiere", "SKILL.md"), "utf8");
        return { content: [{ type: "text", text: txt }] };
      } catch {
        return { content: [{ type: "text", text: "Remotion skill file not found." }] };
      }
    }
  );

  server.tool(
    "watch_timeline_scene",
    "WATCH & HEAR PREMIERE TIMELINE (claude-video style): Capture evenly spaced visual JPEG frames across [startSec..endSec] AND align each frame with the exact spoken voiceover words at that timestamp in one call.",
    {
      startSec: z.number().min(0).default(0).describe("Scene start time in seconds"),
      endSec: z.number().positive().optional().describe("Scene end time in seconds (defaults to sequence end)"),
      count: z.number().int().min(2).max(8).default(6).describe("Number of evenly spaced frames to inspect (2–8)"),
      language: z.string().default("ar").describe("Voiceover language: 'ar', 'en', or 'auto'")
    },
    async ({ startSec, endSec, count, language }) => {
      const [framesRes, txRes] = await Promise.all([
        callPremiere("capture_storyboard_frames", { startSec, endSec, count }),
        callPremiere("transcribe_timeline_audio", { timeSec: startSec, language })
      ]);

      const segments =
        txRes?.data?.segments ||
        txRes?.segments ||
        (Array.isArray(txRes?.data?.cues) ? txRes.data.cues : []);

      const blocks = [];
      if (framesRes && framesRes.ok && framesRes.data && Array.isArray(framesRes.data.frames)) {
        for (const fr of framesRes.data.frames) {
          const sec = Number(fr.timelineSec || 0);
          const spoken = extractSpokenAround(segments, sec, 3.5);
          blocks.push({ type: "image", data: fr.imageBase64, mimeType: fr.mimeType || "image/jpeg" });
          blocks.push({
            type: "text",
            text: `[${formatMmSs(sec)} | ${sec.toFixed(1)}s] Clip: ${fr.clipName || "Unknown"} (V${(fr.trackIndex || 0) + 1})${spoken ? `\nSpoken: ${spoken}` : ""}`
          });
        }
      } else {
        blocks.push({ type: "text", text: "Frame capture note: " + JSON.stringify(framesRes || {}) });
      }

      if (segments.length) {
        const filtered = segments.filter((s) => {
          const st = Number(s.start ?? s.startSec ?? 0);
          return st >= Math.max(0, startSec - 2) && (!endSec || st <= endSec + 2);
        });
        const lines = (filtered.length ? filtered : segments).slice(0, 80).map((s) => {
          const st = Number(s.start ?? s.startSec ?? 0);
          const en = Number(s.end ?? s.endSec ?? st);
          return `[${formatMmSs(st)}-${formatMmSs(en)}] ${String(s.text || "").trim()}`;
        });
        blocks.push({ type: "text", text: "=== ALIGNED TRANSCRIPT ===\n" + lines.join("\n") });
      } else if (txRes && !txRes.ok) {
        blocks.push({ type: "text", text: "Transcript note: " + (txRes.error || "No voiceover transcript available.") });
      }

      return { content: blocks };
    }
  );

  server.tool(
    "watch_video_file",
    "WATCH ANY LOCAL VIDEO FILE (claude-video style): Extract smartly spaced JPEG keyframes from a local video file via FFmpeg (without importing into Premiere) and align them with any matching .srt/.vtt subtitle sidecar.",
    {
      filePath: z.string().describe("Full local path to the video file on the user's PC"),
      startSec: z.number().min(0).default(0).describe("Start timestamp in seconds"),
      endSec: z.number().positive().optional().describe("End timestamp in seconds (defaults to full video duration)"),
      count: z.number().int().min(2).max(20).default(8).describe("Number of frames to extract (2–20, capped for token efficiency)"),
      width: z.number().int().min(320).max(1280).default(960).describe("Max frame width in pixels")
    },
    async ({ filePath, startSec, endSec, count, width }) => {
      if (!filePath || !fs.existsSync(filePath)) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "Video file not found: " + filePath }) }] };
      }
      const ffmpegBin = resolveFfmpegBin();
      const totalDur = await probeVideoDurationSec(ffmpegBin, filePath);
      const fromSec = Math.max(0, startSec || 0);
      const toSec = endSec ? Math.min(endSec, totalDur || endSec) : (totalDur || 30);
      const span = Math.max(1, toSec - fromSec);
      const sidecar = parseSubtitleSidecar(filePath);
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "medialab-watch-"));

      try {
        const blocks = [];
        for (let i = 0; i < count; i++) {
          const ts = count === 1 ? fromSec : fromSec + (span * i) / Math.max(1, count - 1);
          const outJpg = path.join(tmpDir, `frame_${String(i).padStart(3, "0")}.jpg`);
          try {
            await execFileAsync(
              ffmpegBin,
              [
                "-y", "-ss", ts.toFixed(2), "-i", filePath,
                "-frames:v", "1",
                "-vf", `scale='min(${width},iw)':-2`,
                "-q:v", "4",
                outJpg
              ],
              { timeout: 25000, windowsHide: true }
            );
            if (fs.existsSync(outJpg)) {
              const b64 = fs.readFileSync(outJpg).toString("base64");
              const spoken = sidecar ? extractSpokenAround(sidecar.cues, ts, 3.5) : "";
              blocks.push({ type: "image", data: b64, mimeType: "image/jpeg" });
              blocks.push({
                type: "text",
                text: `[${formatMmSs(ts)} | ${ts.toFixed(1)}s] ${path.basename(filePath)}${spoken ? `\nSubtitle: ${spoken}` : ""}`
              });
            }
          } catch (_) {}
        }

        blocks.push({
          type: "text",
          text: JSON.stringify({
            ok: blocks.length > 0,
            file: path.basename(filePath),
            durationSec: Number(totalDur.toFixed(2)),
            inspectedRange: [Number(fromSec.toFixed(2)), Number(toSec.toFixed(2))],
            subtitleSidecar: sidecar ? path.basename(sidecar.path) : null
          }, null, 2)
        });
        return { content: blocks };
      } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      }
    }
  );

  server.tool(
    "render_remotion_motion",
    "RENDER REMOTION MOTION GRAPHIC & IMPORT TO PREMIERE: Render a React/TSX Remotion component on the user's PC (transparent ProRes 4444 .mov overlay or H.264 .mp4) and optionally place it directly onto the Premiere Pro timeline. Runs completely inside MCP (zero Premiere extension bloat). Installs Remotion lazily on first run.",
    {
      componentCode: z.string().min(20).describe("Complete TSX code exporting a default React component using 'remotion' (useCurrentFrame, interpolate, spring, AbsoluteFill)"),
      sceneName: z.string().default("MediaLabMotion").describe("Safe output filename prefix (letters/numbers/underscores)"),
      width: z.number().int().min(320).max(3840).default(1920),
      height: z.number().int().min(320).max(3840).default(1080),
      fps: z.number().int().min(15).max(60).default(30),
      durationInFrames: z.number().int().min(15).max(1800).default(150),
      transparent: z.boolean().default(true).describe("true = ProRes 4444 .mov with transparent alpha channel for Premiere overlays; false = H.264 .mp4"),
      autoImportToPremiere: z.boolean().default(true).describe("Automatically import and insert the rendered clip onto the Premiere Pro timeline"),
      trackIndex: z.number().int().min(0).max(10).default(1).describe("Premiere video track index (1 = V2, 2 = V3)"),
      playheadSec: z.number().min(0).optional().describe("Optional timeline timestamp in seconds to move playhead before inserting")
    },
    async ({ componentCode, sceneName, width, height, fps, durationInFrames, transparent, autoImportToPremiere, trackIndex, playheadSec }) => {
      const safeName = String(sceneName || "MediaLabMotion").replace(/[^a-zA-Z0-9_-]/g, "_") || "MediaLabMotion";
      const wsDir = path.join(getAppDataDir(), "remotion-workspace");
      const srcDir = path.join(wsDir, "src");
      const outDir = (await resolveMcpExchangeDirs()).outputDir;
      fs.mkdirSync(srcDir, { recursive: true });
      fs.mkdirSync(outDir, { recursive: true });

      const pkgPath = path.join(wsDir, "package.json");
      if (!fs.existsSync(pkgPath)) {
        fs.writeFileSync(pkgPath, JSON.stringify({
          name: "medialab-remotion-workspace",
          private: true,
          version: "1.0.0",
          dependencies: {
            "react": "^18.3.1",
            "react-dom": "^18.3.1",
            "remotion": "^4.0.240",
            "@remotion/cli": "^4.0.240"
          }
        }, null, 2), "utf8");
      }

      const cliPath = path.join(wsDir, "node_modules", "@remotion", "cli", "remotion-cli.js");
      if (!fs.existsSync(cliPath) || !fs.existsSync(path.join(wsDir, "package-lock.json"))) {
        try {
          const npm = resolveNpmCommand();
          await execFileAsync(npm.bin, [...npm.args, "install", "--no-audit", "--no-fund"], {
            cwd: wsDir,
            timeout: 240000,
            windowsHide: true
          });
        } catch (e) {
          return {
            content: [{
              type: "text",
              text: JSON.stringify({
                ok: false,
                error: "Failed to initialize Remotion workspace on first run: " + (e.stderr || e.message)
              }, null, 2)
            }]
          };
        }
      }

      fs.writeFileSync(path.join(srcDir, "GeneratedScene.tsx"), componentCode, "utf8");
      fs.writeFileSync(path.join(srcDir, "Root.tsx"), `import React from "react";
import { Composition } from "remotion";
import Scene from "./GeneratedScene";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="GeneratedScene"
    component={Scene}
    durationInFrames={${durationInFrames}}
    fps={${fps}}
    width={${width}}
    height={${height}}
  />
);
`, "utf8");
      fs.writeFileSync(path.join(srcDir, "index.ts"), `import { registerRoot } from "remotion";
import { RemotionRoot } from "./Root";
registerRoot(RemotionRoot);
`, "utf8");

      const ext = transparent ? ".mov" : ".mp4";
      const outFile = path.join(outDir, `${safeName}_${Date.now()}${ext}`);
      const browserCandidates = process.platform === "win32" ? [
        path.join(process.env["ProgramFiles"] || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
        path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
        path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
        path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(process.env["ProgramFiles"] || "C:\\Program Files", "Microsoft", "Edge", "Application", "msedge.exe")
      ] : [];
      const sysBrowser = browserCandidates.find((p) => p && fs.existsSync(p));
      const renderArgs = [
        cliPath, "render", "src/index.ts", "GeneratedScene", outFile,
        ...(sysBrowser ? [`--browser-executable=${sysBrowser}`] : []),
        ...(transparent
          ? ["--codec=prores", "--prores-profile=4444", "--image-format=png", "--pixel-format=yuva444p10le"]
          : ["--codec=h264", "--pixel-format=yuv420p"])
      ];

      try {
        await execFileAsync(process.execPath, renderArgs, {
          cwd: wsDir,
          timeout: 300000,
          windowsHide: true
        });
      } catch (e) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: false,
              error: "Remotion render failed: " + String(e.stderr || e.stdout || e.message).slice(-1200)
            }, null, 2)
          }]
        };
      }

      let premiereResult = null;
      if (autoImportToPremiere) {
        if (typeof playheadSec === "number") {
          await callPremiere("set_playhead", { timeSec: playheadSec });
        }
        premiereResult = await callPremiere("import_media", {
          filePath: outFile,
          trackIndex,
          isAudioOnly: false
        });
      }

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: true,
            outputFile: outFile,
            transparent,
            resolution: `${width}x${height}@${fps}fps`,
            durationSec: Number((durationInFrames / fps).toFixed(2)),
            importedToPremiere: autoImportToPremiere,
            premiereResult
          }, null, 2)
        }]
      };
    }
  );


  server.tool(
    "load_skill",
    "Unified MediaLab MCP Skill Loader (OpenChatCut style): Load specialized workflow instructions on demand without bloating context. Available skills: 'editing', 'video-watch', 'remotion-premiere', 'motion-graphics', 'talking-head-guide', 'viral-shorts', 'motion-md'.",
    {
      name: z.enum([
        "editing",
        "video-watch",
        "remotion-premiere",
        "motion-graphics",
        "talking-head-guide",
        "viral-shorts",
        "motion-md",
        "studio-menu"
      ]).describe("Skill name to load")
    },
    async ({ name }) => {
      const map = {
        "editing": path.join(__dirname, "SKILLS.md"),
        "video-watch": path.join(__dirname, "skills", "video-watch", "SKILL.md"),
        "remotion-premiere": path.join(__dirname, "skills", "remotion-premiere", "SKILL.md"),
        "motion-graphics": path.join(__dirname, "skills", "motion-graphics", "SKILL.md"),
        "talking-head-guide": path.join(__dirname, "skills", "talking-head-guide", "SKILL.md"),
        "viral-shorts": path.join(__dirname, "skills", "viral-shorts", "SKILL.md"),
        "motion-md": path.join(__dirname, "skills", "motion-md", "SKILL.md"),
        "studio-menu": path.join(__dirname, "skills", "studio-menu", "SKILL.md")
      };
      try {
        const content = fs.readFileSync(map[name], "utf8");
        return { content: [{ type: "text", text: content }] };
      } catch {
        return { content: [{ type: "text", text: `Skill '${name}' not found.` }] };
      }
    }
  );

  server.tool(
    "inspect_frame_crop",
    "FOCUSED FRAME INSPECTION (OpenChatCut style): Zoom into a normalized region [left, top, width, height] (0..1) of a video frame at timeSec to verify small Arabic/English text, lower thirds, or subtle visual details.",
    {
      filePath: z.string().optional().describe("Optional local video path; if omitted, captures from the active Premiere Pro timeline at timeSec"),
      timeSec: z.number().min(0).optional().describe("Timestamp in seconds (defaults to playhead in Premiere or 0 for local file)"),
      left: z.number().min(0).max(0.95).default(0.15).describe("Normalized crop left (0..1)"),
      top: z.number().min(0).max(0.95).default(0.15).describe("Normalized crop top (0..1)"),
      width: z.number().min(0.05).max(1).default(0.7).describe("Normalized crop width (0..1)"),
      height: z.number().min(0.05).max(1).default(0.7).describe("Normalized crop height (0..1)")
    },
    async ({ filePath, timeSec, left, top, width, height }) => {
      const ffmpegBin = resolveFfmpegBin();
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "medialab-crop-"));
      try {
        let srcInput = filePath;
        const outJpg = path.join(tmpDir, "crop.jpg");
        const wClamped = Math.min(width, 1 - left);
        const hClamped = Math.min(height, 1 - top);
        const cropExpr = `crop=iw*${wClamped.toFixed(4)}:ih*${hClamped.toFixed(4)}:iw*${left.toFixed(4)}:ih*${top.toFixed(4)},scale='min(1280,iw)':-2`;

        if (!srcInput) {
          const cap = await callPremiere("capture_timeline_frame", { timeSec, width: 1280 });
          if (!cap || !cap.ok || !cap.data || !cap.data.imageBase64) {
            return { content: [{ type: "text", text: JSON.stringify(cap || { ok: false, error: "Could not capture Premiere frame." }) }] };
          }
          srcInput = path.join(tmpDir, "src.jpg");
          fs.writeFileSync(srcInput, Buffer.from(cap.data.imageBase64, "base64"));
          await execFileAsync(ffmpegBin, ["-y", "-i", srcInput, "-vf", cropExpr, "-q:v", "2", outJpg], { timeout: 20000, windowsHide: true });
        } else {
          if (!fs.existsSync(srcInput)) {
            return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "File not found: " + srcInput }) }] };
          }
          await execFileAsync(
            ffmpegBin,
            ["-y", "-ss", String(timeSec || 0), "-i", srcInput, "-frames:v", "1", "-vf", cropExpr, "-q:v", "2", outJpg],
            { timeout: 25000, windowsHide: true }
          );
        }

        const b64 = fs.readFileSync(outJpg).toString("base64");
        return {
          content: [
            { type: "image", data: b64, mimeType: "image/jpeg" },
            { type: "text", text: JSON.stringify({ ok: true, timeSec: timeSec ?? "playhead", crop: { left, top, width: wClamped, height: hClamped } }) }
          ]
        };
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: e.stderr || e.message }) }] };
      } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      }
    }
  );

  server.tool(
    "export_vertical_short",
    "EXPORT 9:16 VERTICAL SHORT/REEL (OpenShorts style): Cut [startSec..endSec] from a local video and reframe to 1080x1920 vertical MP4 via FFmpeg in 'crop' (center/speaker focus) or 'blur_bg' (blurred background for wide/screen shots) mode, with optional auto-import into Premiere Pro.",
    {
      filePath: z.string().describe("Full local path to the source video file"),
      startSec: z.number().min(0).describe("Clip start time in seconds"),
      endSec: z.number().positive().describe("Clip end time in seconds"),
      reframeMode: z.enum(["crop", "blur_bg"]).default("crop").describe("'crop' = fill 9:16 vertical frame; 'blur_bg' = fit full wide video over blurred background"),
      focusX: z.number().min(0).max(1).default(0.5).describe("Horizontal crop focus (0 = left, 0.5 = center, 1 = right; used in 'crop' mode)"),
      clipTitle: z.string().default("ShortClip").describe("Safe output filename prefix"),
      autoImportToPremiere: z.boolean().default(false).describe("Optionally import the exported 9:16 clip onto the Premiere Pro timeline"),
      trackIndex: z.number().int().min(0).max(10).default(1)
    },
    async ({ filePath, startSec, endSec, reframeMode, focusX, clipTitle, autoImportToPremiere, trackIndex }) => {
      if (!filePath || !fs.existsSync(filePath)) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "Source video not found: " + filePath }) }] };
      }
      const duration = endSec - startSec;
      if (duration <= 0) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "endSec must be greater than startSec." }) }] };
      }
      const safeTitle = String(clipTitle || "ShortClip").replace(/[^a-zA-Z0-9_-]/g, "_") || "ShortClip";
      const outDir = (await resolveMcpExchangeDirs()).outputDir;
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${safeTitle}_${Date.now()}.mp4`);
      const ffmpegBin = resolveFfmpegBin();

      const vf =
        reframeMode === "blur_bg"
          ? "[0:v]split=2[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:10[bgb];[fg]scale=1080:-2:force_original_aspect_ratio=decrease[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2[v]"
          : `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:(iw-1080)*${focusX.toFixed(4)}:(ih-1920)/2,setsar=1[v]`;

      try {
        await execFileAsync(
          ffmpegBin,
          [
            "-y",
            "-ss", startSec.toFixed(2),
            "-i", filePath,
            "-t", duration.toFixed(2),
            "-filter_complex", vf,
            "-map", "[v]",
            "-map", "0:a?",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            outFile
          ],
          { timeout: 180000, windowsHide: true }
        );
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "FFmpeg 9:16 export failed: " + String(e.stderr || e.message).slice(-1000) }) }] };
      }

      let premiereResult = null;
      if (autoImportToPremiere) {
        premiereResult = await callPremiere("import_media", { filePath: outFile, trackIndex, isAudioOnly: false });
      }

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: true,
            outputFile: outFile,
            resolution: "1080x1920",
            reframeMode,
            range: [startSec, endSec],
            durationSec: Number(duration.toFixed(2)),
            importedToPremiere: autoImportToPremiere,
            premiereResult
          }, null, 2)
        }]
      };
    }
  );


  server.tool(
    "open_studio_menu",
    "STUDIO LAUNCHER (Zero-API): Call this whenever the user invokes MediaLab MCP in Gemini to display the professional 7-option Premiere Pro workflow menu (Gemini-native SRT/Highlights/Titles, Scene-Aware Music + Auto-Ducking, Visual Frame Inspection & Cutting, Rough Cut, 9:16 Reels, Remotion Graphics, Motion.md) and load the pre-execution interview questions.",
    {},
    async () => {
      try {
        const menuSkill = fs.readFileSync(path.join(__dirname, "skills", "studio-menu", "SKILL.md"), "utf8");
        return { content: [{ type: "text", text: menuSkill }] };
      } catch {
        return { content: [{ type: "text", text: "Studio menu skill file not found." }] };
      }
    }
  );

  server.tool(
    "export_timeline_audio_clip",
    "ZERO-API AUDIO EXTRACTOR FOR GEMINI: Extract a lightweight mono MP3 of the active Premiere Pro timeline audio (full or [startSec..endSec]) to the user's Downloads folder using local FFmpeg only (zero external API keys, zero Whisper) so the user can drop it directly into Gemini chat for native Gemini transcription, SRT generation, and highlight/title placement.",
    {
      startSec: z.number().min(0).default(0).describe("Optional start timestamp in seconds"),
      endSec: z.number().positive().optional().describe("Optional end timestamp in seconds (defaults to full clip)"),
      audioTrackIndex: z.number().int().min(0).default(0).describe("Premiere audio track index (0 = A1 voiceover)")
    },
    async ({ startSec, endSec, audioTrackIndex }) => {
      const clipsRes = await callPremiere("get_timeline_clips");
      const audioTracks = clipsRes?.data?.audioTracks || clipsRes?.audioTracks || [];
      const track = audioTracks[audioTrackIndex] || audioTracks.find((t) => Array.isArray(t.clips) && t.clips.length);
      const validClips = (track && Array.isArray(track.clips) ? track.clips : [])
        .filter((c) => c && !c.disabled && c.mediaPath && fs.existsSync(c.mediaPath) && (Number(c.durationSec) || 0) > 0.05)
        .sort((a, b) => (Number(a.startSec) || 0) - (Number(b.startSec) || 0));

      if (!validClips.length) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: false,
              error: "No local audio clip found on the active Premiere timeline. Ensure the sequence has an audio clip on A1 and Premiere Pro is open."
            }, null, 2)
          }]
        };
      }

      const { outputDir } = await resolveMcpExchangeDirs();
      const outMp3 = path.join(outputDir, `MediaLab_Audio_${Date.now()}.mp3`);
      const ffmpegBin = resolveFfmpegBin();
      const rangeStart = Math.max(0, Number(startSec) || 0);
      const maxClipEnd = validClips.reduce((m, c) => Math.max(m, (Number(c.startSec) || 0) + (Number(c.durationSec) || 0)), 0);
      const rangeEnd = (endSec && endSec > rangeStart) ? endSec : maxClipEnd;

      // Build 100% timeline-synced audio (exact cuts, inPoints, gaps, and multi-clip order)
      const args = ["-y"];
      const singleUntrimmed = validClips.length === 1 && (Number(validClips[0].startSec) || 0) < 0.05 && (Number(validClips[0].inPointSec) || 0) < 0.05;
      if (singleUntrimmed) {
        if (rangeStart > 0) args.push("-ss", rangeStart.toFixed(3));
        args.push("-i", validClips[0].mediaPath);
        if (rangeEnd > rangeStart) args.push("-t", (rangeEnd - rangeStart).toFixed(3));
        args.push("-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", outMp3);
      } else {
        // Deduplicate input media paths and assemble exact timeline placement with silent gaps preserved
        const mediaList = [];
        const mediaIdx = new Map();
        const segs = [];
        for (const c of validClips) {
          const cStart = Number(c.startSec) || 0;
          const cDur = Number(c.durationSec) || 0;
          const cEnd = cStart + cDur;
          if (cEnd <= rangeStart || cStart >= rangeEnd) continue;
          const clipStart = Math.max(cStart, rangeStart);
          const clipEnd = Math.min(cEnd, rangeEnd);
          const segDur = clipEnd - clipStart;
          if (segDur <= 0.03) continue;
          const srcIn = Math.max(0, (Number(c.inPointSec) || 0) + (clipStart - cStart));
          const delayMs = Math.max(0, Math.round((clipStart - rangeStart) * 1000));
          let mIdx = mediaIdx.get(c.mediaPath);
          if (mIdx === undefined) { mIdx = mediaList.length; mediaIdx.set(c.mediaPath, mIdx); mediaList.push(c.mediaPath); }
          segs.push({ mIdx, srcIn, segDur, delayMs });
        }
        const totalDur = Math.max(0.5, rangeEnd - rangeStart);
        args.push("-f", "lavfi", "-t", totalDur.toFixed(3), "-i", "anullsrc=r=16000:cl=mono");
        for (const mp of mediaList) args.push("-i", mp);
        const fcParts = [];
        const mixLabels = ["[0:a]"];
        segs.forEach((sg, i) => {
          const lbl = `[s${i}]`;
          fcParts.push(`[${sg.mIdx + 1}:a]atrim=start=${sg.srcIn.toFixed(3)}:duration=${sg.segDur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=16000,aformat=channel_layouts=mono,adelay=${sg.delayMs}|${sg.delayMs}${lbl}`);
          mixLabels.push(lbl);
        });
        fcParts.push(`${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:normalize=0[aout]`);
        args.push("-filter_complex", fcParts.join(";"), "-map", "[aout]", "-ac", "1", "-ar", "16000", "-b:a", "32k", outMp3);
      }

      try {
        await execFileAsync(ffmpegBin, args, { timeout: 180000, windowsHide: true });
        const sizeMb = (fs.statSync(outMp3).size / (1024 * 1024)).toFixed(2);
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: true,
              exportedAudioPath: outMp3,
              sizeMb: Number(sizeMb),
              timelineSynced: true,
              clipCount: validClips.length,
              durationSec: Number((rangeEnd - rangeStart).toFixed(2)),
              sourceClip: validClips[0].name || path.basename(validClips[0].mediaPath),
              nextStep: "Ask the user to attach this timeline-synced MP3 in Gemini chat so you can transcribe it natively without any API key, then call add_graphics_batch (or import_srt_captions if requested)."
            }, null, 2)
          }]
        };
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "FFmpeg audio export failed: " + String(e.stderr || e.message).slice(-800) }, null, 2) }] };
      }
    }
  );

  server.tool(
    "place_music_with_ducking",
    "FULL-VIDEO MULTI-TRACK MUSIC + HARMONIC CROSSFADE + DYNAMIC VOICE-TRACKING DUCKING: Build a full-video soundtrack covering 0:00 to the end of the sequence by combining multiple mood-matched music tracks (reusing/alternating tracks across sections without monotony), blending every transition with smooth FFmpeg acrossfade, AND dynamically tracking the narrator's voice loudness (when the narrator gets quieter, the music automatically ducks proportionally lower; during natural pauses, music gently breathes). Places the mastered mix on Premiere audio track (default A2).",
    {
      filePath: z.string().optional().describe("Optional single music file path (backward-compatible). For full-video varied music, pass 'tracks' array instead."),
      tracks: z.array(z.object({
        filePath: z.string().describe("Full path or filename inside MCP/input for this section's music track"),
        durationSec: z.number().positive().optional().describe("Planned duration of this section in seconds"),
        startSec: z.number().min(0).optional().describe("Optional section start time in seconds"),
        endSec: z.number().positive().optional().describe("Optional section end time in seconds"),
        trimStartSec: z.number().min(0).default(0).describe("Start offset inside this music track in seconds so you can cut straight to the quiet intro, energetic build, or dramatic drop that matches the scene"),
        gainDb: z.number().min(-12).max(6).default(0).describe("Optional relative volume trim in dB for this section (e.g. -3 for quiet intro, +2 for climax)"),
        mood: z.string().optional().describe("Optional mood/section label (e.g. 'quiet_intro', 'tension_build', 'epic_climax', 'warm_outro')")
      })).optional().describe("Ordered list of varied, cut-to-beat music segments covering the video from start to end"),
      startSec: z.number().min(0).default(0).describe("Timeline timestamp in seconds where the soundtrack starts (default 0)"),
      totalDurationSec: z.number().positive().optional().describe("Target total duration in seconds (defaults to full active Premiere sequence / voiceover duration)"),
      crossfadeSec: z.number().min(0.5).max(6).default(3.0).describe("Smooth crossfade/remix overlap duration between music tracks in seconds (default 3.0)"),
      trackIndex: z.number().int().min(0).max(10).default(1).describe("Target Premiere audio track index (1 = A2, 2 = A3)"),
      voiceTrackIndex: z.number().int().min(0).max(10).default(0).describe("Narrator voiceover track index for dynamic ducking analysis (0 = A1)"),
      voiceFilePath: z.string().optional().describe("Optional explicit voiceover audio path (auto-detected from Premiere A1 if omitted)"),
      duckDb: z.number().min(-42).max(-4).default(-20).describe("Baseline background music level in dB under normal speech (automatically ducks even lower when narrator speaks softly)"),
      dynamicDucking: z.boolean().default(true).describe("true = analyze narrator voiceover RMS and dynamically follow narrator loudness (recommended); false = static clip volume")
    },
    async ({ filePath, tracks, startSec, totalDurationSec, crossfadeSec, trackIndex, voiceTrackIndex, voiceFilePath, duckDb, dynamicDucking }) => {
      const { inputDir, outputDir, root: mcpRoot } = await resolveMcpExchangeDirs();
      const ffmpegBin = resolveFfmpegBin();
      const audioExts = new Set([".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"]);

      const resolveAudioPath = (p) => {
        if (!p) return "";
        if (fs.existsSync(p)) return p;
        const inInput = path.join(inputDir, p);
        if (fs.existsSync(inInput)) return inInput;
        const inDl = path.join(os.homedir(), "Downloads", p);
        if (fs.existsSync(inDl)) return inDl;
        return "";
      };

      // 1) Inspect Premiere timeline for sequence duration & voiceover audio clip
      let detectedDuration = Number(totalDurationSec) || 0;
      let detectedVoice = voiceFilePath && fs.existsSync(voiceFilePath) ? voiceFilePath : "";
      try {
        const [infoRes, clipsRes] = await Promise.all([
          callPremiere("get_timeline_info"),
          callPremiere("get_timeline_clips")
        ]);
        const seqDur = Number(infoRes?.data?.durationSec || infoRes?.durationSec || 0);
        const audioTracks = clipsRes?.data?.audioTracks || clipsRes?.audioTracks || [];
        const vTrack = audioTracks[voiceTrackIndex] || audioTracks.find((t) => Array.isArray(t.clips) && t.clips.length);
        let maxEnd = seqDur;
        if (vTrack && Array.isArray(vTrack.clips)) {
          for (const c of vTrack.clips) {
            const endS = Number(c.endSec || 0);
            if (endS > maxEnd) maxEnd = endS;
            if (!detectedVoice && c.mediaPath && fs.existsSync(c.mediaPath)) {
              detectedVoice = c.mediaPath;
            }
          }
        }
        if (!detectedDuration && maxEnd > 0) detectedDuration = Math.max(1, maxEnd - startSec);
      } catch (_) {}

      // 2) Gather music segments
      let segments = [];
      if (Array.isArray(tracks) && tracks.length) {
        for (const t of tracks) {
          const resolved = resolveAudioPath(t.filePath);
          if (!resolved) continue;
          let segDur = Number(t.durationSec || 0);
          if (!segDur && typeof t.startSec === "number" && typeof t.endSec === "number" && t.endSec > t.startSec) {
            segDur = t.endSec - t.startSec;
          }
          segments.push({ filePath: resolved, segDur, trimStartSec: Math.max(0, Number(t.trimStartSec) || 0), gainDb: Number(t.gainDb) || 0, mood: t.mood || "" });
        }
      } else if (filePath) {
        const resolved = resolveAudioPath(filePath);
        if (resolved) segments.push({ filePath: resolved, segDur: detectedDuration || 0, mood: "" });
      } else {
        // Auto-discover music files in project MCP/input (preferring multiple varied files if present), then Downloads
        const listAudio = (dir) => {
          if (!fs.existsSync(dir)) return [];
          return fs.readdirSync(dir)
            .map((name) => path.join(dir, name))
            .filter((p) => {
              try {
                const st = fs.statSync(p);
                return st.isFile() && audioExts.has(path.extname(p).toLowerCase()) && !path.basename(p).startsWith("MediaLab_Audio_") && !path.basename(p).startsWith("MediaLab_MusicMix_");
              } catch { return false; }
            })
            .sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
        };
        const inputFiles = listAudio(inputDir);
        if (inputFiles.length) {
          segments = inputFiles.map((f) => ({ filePath: f, segDur: 0, mood: "" }));
        } else {
          const dlFiles = listAudio(path.join(os.homedir(), "Downloads")).reverse();
          if (dlFiles.length) segments = [{ filePath: dlFiles[0], segDur: 0, mood: "" }];
        }
      }

      if (!segments.length) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: false,
              mcpInputFolder: inputDir,
              error: `No music audio files found in ${inputDir} or Downloads. Place your generated music tracks in MCP/input and call place_music_with_ducking again.`
            }, null, 2)
          }]
        };
      }

      // Probe raw durations for segments missing explicit duration
      for (const seg of segments) {
        const rawDur = await probeVideoDurationSec(ffmpegBin, seg.filePath);
        seg.rawDur = rawDur > 0 ? rawDur : 30;
      }

      if (!detectedDuration) {
        detectedDuration = segments.reduce((sum, s) => sum + (s.segDur || s.rawDur), 0);
      }

      // Fill any unset segment durations evenly & extend/alternate tracks to cover the ENTIRE video
      const unsetCount = segments.filter((s) => !s.segDur).length;
      if (unsetCount > 0) {
        const usedDur = segments.reduce((sum, s) => sum + (s.segDur || 0), 0);
        const remaining = Math.max(15, detectedDuration - usedDur);
        const each = Math.max(18, remaining / unsetCount);
        for (const s of segments) {
          if (!s.segDur) s.segDur = Math.min(each, Math.max(20, s.rawDur));
        }
      }

      // Ensure total coverage reaches detectedDuration (alternating tracks cleanly, avoiding immediate repeat when >=2 tracks)
      const basePool = segments.map((s) => ({ ...s }));
      let covered = segments.reduce((sum, s) => sum + s.segDur, 0);
      let poolCursor = 0;
      while (covered < detectedDuration - 1 && segments.length < 40) {
        let pick = basePool[poolCursor % basePool.length];
        if (basePool.length >= 2 && segments[segments.length - 1].filePath === pick.filePath) {
          poolCursor++;
          pick = basePool[poolCursor % basePool.length];
        }
        poolCursor++;
        const left = detectedDuration - covered;
        const segDur = Math.min(left, Math.max(20, pick.segDur || pick.rawDur));
        segments.push({ filePath: pick.filePath, segDur, trimStartSec: pick.trimStartSec || 0, gainDb: pick.gainDb || 0, mood: pick.mood || "cycle" });
        covered += segDur;
      }

      // 3) Render crossfaded bed + dynamic voice-level-tracking ducking via FFmpeg
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "medialab-music-"));
      let finalMusicPath = "";
      let appliedDynamicDucking = false;
      let voiceMedianDb = null;

      try {
        const bedWav = path.join(tmpDir, "bed_crossfaded.wav");
        await buildCrossfadedMusicBed(ffmpegBin, segments, detectedDuration, crossfadeSec, bedWav);

        const outFile = path.join(outputDir, `MediaLab_MusicMix_${Date.now()}.wav`);
        if (dynamicDucking && detectedVoice && fs.existsSync(detectedVoice)) {
          const voiceEnv = await analyzeVoiceEnvelopeDb(ffmpegBin, detectedVoice, 0.5);
          if (voiceEnv && voiceEnv.envDb.length > 2) {
            voiceMedianDb = Number(voiceEnv.medianSpeechDb.toFixed(1));
            const curve = buildDynamicGainCurve(voiceEnv, duckDb, detectedDuration);
            await applyEnvelopeToAudioFile(ffmpegBin, bedWav, outFile, curve);
            finalMusicPath = outFile;
            appliedDynamicDucking = true;
          }
        }
        if (!finalMusicPath) {
          fs.copyFileSync(bedWav, outFile);
          finalMusicPath = outFile;
        }
      } catch (e) {
        // Fallback to placing first track directly if FFmpeg mix fails
        finalMusicPath = segments[0].filePath;
      } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      }

      await callPremiere("set_playhead", { timeSec: startSec });
      const importRes = await callPremiere("import_media", {
        filePath: finalMusicPath,
        trackIndex,
        isAudioOnly: true
      });

      // If dynamic ducking was already baked into the mastered mix, leave Premiere track at 0 dB; otherwise apply static duckDb
      const volRes = appliedDynamicDucking
        ? { ok: true, note: "Dynamic voice-tracking ducking baked into mastered mix (0 dB clip gain)" }
        : await callPremiere("set_clip_volume", { trackIndex, clipIndex: -1, gainDb: duckDb });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: !!(importRes && importRes.ok),
            masteredMusicFile: finalMusicPath,
            mcpFolder: mcpRoot,
            placedAtSec: startSec,
            coveredDurationSec: Number(detectedDuration.toFixed(2)),
            segmentsCount: segments.length,
            segments: segments.map((s) => ({ file: path.basename(s.filePath), durationSec: Number(s.segDur.toFixed(1)), mood: s.mood })),
            crossfadeSec,
            dynamicVoiceDucking: appliedDynamicDucking,
            voiceMedianDb,
            baselineDuckDb: duckDb,
            audioTrack: `A${trackIndex + 1}`,
            importRes,
            volRes
          }, null, 2)
        }]
      };
    }
  );


  server.tool(
    "list_mcp_files",
    "LIST MCP INPUT & OUTPUT FOLDERS: Show all files inside the extension's MCP/input folder (files the user placed for MCP: music from Gemini, reference videos, photos/clips) and MCP/output folder (files MCP exported for the user: lightweight MP3 audio, 9:16 Reels, Remotion graphics), along with exact folder paths.",
    {},
    async () => {
      const { root, inputDir, outputDir, scope, projectDir } = await resolveMcpExchangeDirs();
      const scan = (dir) => {
        try {
          return fs.readdirSync(dir)
            .map((name) => {
              const full = path.join(dir, name);
              const st = fs.statSync(full);
              return st.isFile() ? { name, path: full, sizeKb: Math.round(st.size / 1024), modifiedAt: st.mtime.toISOString() } : null;
            })
            .filter(Boolean)
            .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
        } catch { return []; }
      };
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: true,
            scope,
            projectDir: projectDir || null,
            mcpFolder: root,
            inputFolder: inputDir,
            outputFolder: outputDir,
            inputFiles: scan(inputDir),
            outputFiles: scan(outputDir)
          }, null, 2)
        }]
      };
    }
  );


  server.tool(
    "scale_selected_clip",
    "RESIZE TITLE/CLIP LIVE ON TIMELINE: Instantly scale the selected clip (or clip under the playhead) directly in Premiere Pro's Motion → Scale without re-rendering.",
    {
      scalePct: z.number().min(20).max(300).optional().describe("Exact Motion Scale percentage (e.g. 75, 100, 120)"),
      deltaPct: z.number().min(-100).max(100).optional().describe("Relative change in percentage (e.g. +10 to enlarge, -10 to shrink)")
    },
    async (args) => {
      const res = await callPremiere("scale_selected_clip", args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
  );


  server.tool(
    "separate_audio",
    "AI AUDIO SEPARATION (OFFLINE): Remove narrator/vocals (keeping music + external SFX), attempt to isolate external/ambient SFX (music suppression is approximate), or isolate vocals only, then insert the clean audio track directly into Premiere Pro.",
    {
      mode: z.enum(["no_vocals", "sfx_only", "vocals_only"]).default("no_vocals").describe("no_vocals = remove narrator & keep music+SFX; sfx_only = remove narrator and suppress tonal music (approximate, may retain music or affect SFX); vocals_only = keep narrator only"),
      inputPath: z.string().optional().describe("Optional absolute path to video/audio file. If omitted, automatically uses the currently selected clip in Premiere Pro."),
      audioTrackIndex: z.number().int().min(0).max(12).default(1).describe("Target Premiere audio track index (0=A1, 1=A2 default so original A1 stays safe)"),
      musicStrength: z.number().min(0.25).max(0.95).default(0.75).describe("Music suppression strength when mode='sfx_only' (0.25 to 0.95)"),
      insertIntoTimeline: z.boolean().default(true).describe("Insert resulting clean audio clip into Premiere timeline automatically")
    },
    async (args) => {
      try {
        let mediaPath = args.inputPath || "";
        let startSec = 0, durSec = 0, timelineStartSec = 0, sequenceId = "";
        if (!mediaPath) {
          const sel = await callPremiere("get_selected_media_items", {includeAudio:true});
          const items = sel?.data?.items || sel?.items || [];
          if (!items.length) {
            return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: "No clip selected in Premiere Pro and no inputPath provided." }) }] };
          }
          const cl = items.find(x=>x.kind==="audio" && x.source==="timeline_selected") || items.find(x=>x.source!=="project_bin");
          if(!cl)throw new Error("Select a timeline clip or supply an inputPath.");
          sequenceId=cl.sequenceId||"";
          if(Math.abs((Number(cl.outPointSec)-Number(cl.inPointSec))-Number(cl.durationSec))>.08)throw new Error("Retimed clip: export a copy first.");
          mediaPath = cl.mediaPath;
          startSec = Number(cl.inPointSec || 0);
          durSec = Number(cl.durationSec || 0);
          timelineStartSec = Number(cl.startSec || 0);
        }
        if(!mediaPath || !fs.existsSync(mediaPath) || !fs.statSync(mediaPath).isFile()) throw new Error("Input media not found.");
        const outDir = path.join((await resolveMcpExchangeDirs()).outputDir, "AudioSeparated");
        fs.mkdirSync(outDir, { recursive: true });
        const outFile = path.join(outDir, `ML_AUDIO_${args.mode}_${Date.now()}.wav`);
        const runner = path.join(__dirname, "smart-blur-runner.mjs");
        const runArgs = [
          runner, "separate-audio",
          "--input", mediaPath,
          "--output", outFile,
          "--mode", args.mode,
          "--music-strength", String(args.musicStrength ?? 0.75),
          "--ffmpeg", process.env.FFMPEG_PATH || resolveFfmpegBin()
        ];
        if (startSec > 0) runArgs.push("--start", String(startSec));
        if (durSec > 0) runArgs.push("--duration", String(durSec));

        await new Promise((resolve, reject) => {
          const child = spawn(process.execPath, runArgs, { windowsHide: true });
          let errText = "";
          child.stderr.on("data", (d) => { errText += d.toString(); });
          child.stdout.on("data", (d) => {
            for (const line of d.toString().split(/\r?\n/)) {
              if (line.startsWith("MLSB:ERROR:")) {
                try { errText = JSON.parse(line.slice("MLSB:ERROR:".length)).error || errText; } catch (_) {}
              }
            }
          });
          child.on("error", reject);
          child.on("close", (code) => code === 0 ? resolve() : reject(new Error(errText.trim() || `Audio separation failed (${code})`)));
        });

        if(!fs.existsSync(outFile)||fs.statSync(outFile).size===0)throw new Error("Audio separation produced no output.");
        let insertRes = null;
        if (args.insertIntoTimeline !== false) {
          if(sequenceId){const info=await callPremiere("get_timeline_info");if(info?.data?.sequenceId!==sequenceId)throw new Error("Sequence changed. Rendered file kept at "+outFile);}
          insertRes = await callPremiere("insert_media_at_time", {
            filePath: outFile,
            trackIndex: args.audioTrackIndex ?? 1,
            timeSec: timelineStartSec,
            isAudioOnly: true,
            durationHint: durSec || undefined
          });
        }
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ ok: !insertRes || insertRes.ok === true, mode: args.mode, outputFile: outFile, timelineStartSec, inserted: insertRes }, null, 2)
          }]
        };
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ ok: false, error: e.message || String(e) }) }] };
      }
    }
  );

  return server;
}

const isHttp = process.argv.includes("--http");
const portIdx = process.argv.indexOf("--port");
const httpPort = portIdx > -1 ? Number(process.argv[portIdx + 1]) : 47891;

if (isHttp && !AUTH_TOKEN) {
  console.error("[MediaLab MCP] Refusing to start HTTP mode without MEDIALAB_TOKEN. Use 2-Start-Mobile-MCP-Tunnel.bat.");
  process.exit(1);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

if (isHttp) {
  const httpServer = http.createServer(async (req, res) => {
    // Gemini calls this server from Google's backend, not from a browser, so no CORS is needed.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, Accept");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlObj = new URL(req.url, `http://localhost:${httpPort}`);
    if (req.method === "GET" && urlObj.pathname === "/health") {
      let bridgeOk = false;
      try {
        const hr = await fetch(BRIDGE_URL.replace(/\/api\/execute$/, "/health"), {
          signal: AbortSignal.timeout(1000),
        });
        bridgeOk = hr.ok;
      } catch (_) {}
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({
        ok: true, service: "MediaLab Premiere MCP", version: "1.0.40",
        bridgeReachable: bridgeOk
      }));
      return;
    }

    const headerAuth = req.headers.authorization || "";
    const queryToken = urlObj.searchParams.get("token") || "";
    const authorized = safeEqual(headerAuth, `Bearer ${AUTH_TOKEN}`) || safeEqual(queryToken, AUTH_TOKEN);
    if (!authorized) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized MCP token" }));
      return;
    }

    if (urlObj.pathname === "/mcp" || urlObj.pathname === "/mcp/") {
      try {
        const server = createMediaLabMcpServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        res.on("close", () => {
          Promise.resolve(transport.close()).catch(() => {});
          Promise.resolve(server.close()).catch(() => {});
        });
        await server.connect(transport);
        await transport.handleRequest(req, res);
      } catch (e) {
        console.error("[MediaLab MCP] request error:", e);
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Internal MCP error" }));
        }
      }
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "MediaLab Premiere MCP", endpoint: "/mcp" }));
  });

  httpServer.listen(httpPort, "127.0.0.1", () => {
    console.log(`[MediaLab MCP] Online HTTP server listening on http://127.0.0.1:${httpServer.address().port}/mcp`);
  });
} else {
  const server = createMediaLabMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
