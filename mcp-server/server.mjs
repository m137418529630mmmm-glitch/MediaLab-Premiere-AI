import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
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

async function callPremiere(action, params = {}) {
  try {
    const resp = await fetch(BRIDGE_URL, {
      method: "POST",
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



function getMcpExchangeDirs() {
  const appData = process.env.APPDATA || os.homedir();
  const extDir = path.join(appData, "Adobe", "CEP", "extensions", "com.medialab.premiere.ai");
  const root = fs.existsSync(extDir) ? path.join(extDir, "MCP") : path.join(getAppDataDir(), "MCP");
  const inputDir = path.join(root, "input");
  const outputDir = path.join(root, "output");
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  const readme = path.join(root, "README.txt");
  if (!fs.existsSync(readme)) {
    try {
      fs.writeFileSync(readme, [
        "MediaLab AI Studio — مجلد ملفات MCP (input / output)",
        "1) input  ← ضع هنا الملفات التي تريد إرسالها إلى MCP (موسيقى من Gemini، فيديوهات مرجعية، صور/فيديوهات).",
        "2) output ← تجد هنا كل الملفات التي يستخرجها MCP (ملف الصوت الخفيف MP3، مقاطع 9:16، مشاهد Remotion)."
      ].join("\r\n"), "utf8");
    } catch (_) {}
  }
  return { root, inputDir, outputDir };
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

function resolveNpxBin() {
  const rt = resolveRuntimePaths();
  if (rt.node && fs.existsSync(rt.node)) {
    const dir = path.dirname(rt.node);
    const cand = path.join(dir, process.platform === "win32" ? "npx.cmd" : "npx");
    if (fs.existsSync(cand)) return cand;
  }
  return process.platform === "win32" ? "npx.cmd" : "npx";
}

function resolveNpmBin() {
  const rt = resolveRuntimePaths();
  if (rt.node && fs.existsSync(rt.node)) {
    const dir = path.dirname(rt.node);
    const cand = path.join(dir, process.platform === "win32" ? "npm.cmd" : "npm");
    if (fs.existsSync(cand)) return cand;
  }
  return process.platform === "win32" ? "npm.cmd" : "npm";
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
    version: "1.0.19"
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
    "Save an SRT subtitle string and import it directly as a caption track in Premiere Pro.",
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
      const res = await callPremiere("add_graphic", { ...args, kind: args.kind === "title" ? "title" : "lower" });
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
      const outDir = getMcpExchangeDirs().outputDir;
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

      const npmBin = resolveNpmBin();
      const npxBin = resolveNpxBin();
      if (!fs.existsSync(path.join(wsDir, "node_modules", "remotion"))) {
        try {
          await execFileAsync(npmBin, ["install", "--no-audit", "--no-fund"], {
            cwd: wsDir,
            timeout: 240000,
            windowsHide: true,
            shell: process.platform === "win32"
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
        "remotion", "render", "src/index.ts", "GeneratedScene", outFile,
        ...(sysBrowser ? [`--browser-executable=${sysBrowser}`] : []),
        ...(transparent
          ? ["--codec=prores", "--prores-profile=4444", "--image-format=png", "--pixel-format=yuva444p10le"]
          : ["--codec=h264", "--pixel-format=yuv420p"])
      ];

      try {
        await execFileAsync(npxBin, renderArgs, {
          cwd: wsDir,
          timeout: 300000,
          windowsHide: true,
          shell: process.platform === "win32"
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
      const duration = Math.max(1, endSec - startSec);
      const safeTitle = String(clipTitle || "ShortClip").replace(/[^a-zA-Z0-9_-]/g, "_") || "ShortClip";
      const outDir = getMcpExchangeDirs().outputDir;
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${safeTitle}_${Date.now()}.mp4`);
      const ffmpegBin = resolveFfmpegBin();

      const vf =
        reframeMode === "blur_bg"
          ? "[0:v]split=2[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:10[bgb];[fg]scale=1080:-2:force_original_aspect_ratio=decrease[fgs];[bgb][fgs]overlay=(W-w)/2:(H-h)/2[v]"
          : `[0:v]scale=-2:1920,crop=1080:1920:(iw-1080)*${focusX.toFixed(4)}:0[v]`;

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
      const clip = track && Array.isArray(track.clips)
        ? track.clips.find((c) => c && c.mediaPath && fs.existsSync(c.mediaPath))
        : null;

      if (!clip) {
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

      const { outputDir } = getMcpExchangeDirs();
      const outMp3 = path.join(outputDir, `MediaLab_Audio_${Date.now()}.mp3`);
      const ffmpegBin = resolveFfmpegBin();
      const args = ["-y"];
      if (startSec > 0) args.push("-ss", startSec.toFixed(2));
      args.push("-i", clip.mediaPath);
      if (endSec && endSec > startSec) args.push("-t", (endSec - startSec).toFixed(2));
      args.push("-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", outMp3);

      try {
        await execFileAsync(ffmpegBin, args, { timeout: 120000, windowsHide: true });
        const sizeMb = (fs.statSync(outMp3).size / (1024 * 1024)).toFixed(2);
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: true,
              exportedAudioPath: outMp3,
              sizeMb: Number(sizeMb),
              sourceClip: clip.name || path.basename(clip.mediaPath),
              nextStep: "Ask the user to attach this lightweight MP3 in Gemini chat so you can transcribe it natively without any API key, then call import_srt_captions and add_graphic."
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
    "ZERO-API MUSIC PLACEMENT + AUTO-DUCKING: Pick up a generated music file (explicit filePath or automatically the newest audio file in the user's Downloads folder), place it on the Premiere Pro music track (default A2) at startSec, and automatically lower its volume (default -20 dB) so it never overpowers the voiceover.",
    {
      filePath: z.string().optional().describe("Full path to the music audio file; if omitted, automatically picks the newest .mp3/.wav/.m4a/.ogg file in Downloads"),
      startSec: z.number().min(0).default(0).describe("Timeline timestamp in seconds where this music track should start"),
      trackIndex: z.number().int().min(0).max(10).default(1).describe("Target Premiere audio track index (1 = A2, 2 = A3)"),
      duckDb: z.number().min(-42).max(0).default(-20).describe("Target background music volume in dB (recommended -22 to -18 dB under voiceover)")
    },
    async ({ filePath, startSec, trackIndex, duckDb }) => {
      let chosen = filePath && fs.existsSync(filePath) ? filePath : "";
      if (!chosen) {
        const { inputDir } = getMcpExchangeDirs();
        const searchDirs = [inputDir, path.join(os.homedir(), "Downloads")];
        const audioExts = new Set([".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"]);
        for (const dir of searchDirs) {
          if (!fs.existsSync(dir)) continue;
          const candidates = fs.readdirSync(dir)
            .map((name) => path.join(dir, name))
            .filter((p) => {
              try {
                const st = fs.statSync(p);
                return st.isFile() && audioExts.has(path.extname(p).toLowerCase()) && !path.basename(p).startsWith("MediaLab_Audio_");
              } catch { return false; }
            })
            .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
          if (candidates.length) { chosen = candidates[0]; break; }
        }
      }

      if (!chosen) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              ok: false,
              error: "No music audio file found in Downloads. Generate the music track in Gemini, click Download, and run place_music_with_ducking again (or pass filePath)."
            }, null, 2)
          }]
        };
      }

      await callPremiere("set_playhead", { timeSec: startSec });
      const importRes = await callPremiere("import_media", {
        filePath: chosen,
        trackIndex,
        isAudioOnly: true
      });
      const volRes = await callPremiere("set_clip_volume", {
        trackIndex,
        clipIndex: -1,
        gainDb: duckDb
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ok: !!(importRes && importRes.ok),
            musicFile: chosen,
            placedAtSec: startSec,
            audioTrack: `A${trackIndex + 1}`,
            volumeDb: duckDb,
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
      const { root, inputDir, outputDir } = getMcpExchangeDirs();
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
        const hr = await fetch(BRIDGE_URL.replace(/\/api\/execute$/, "/health"));
        bridgeOk = hr.ok;
      } catch (_) {}
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "MediaLab Premiere MCP", version: "1.0.19", bridgeReachable: bridgeOk }));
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
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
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
    console.log(`[MediaLab MCP] Online HTTP server listening on http://127.0.0.1:${httpPort}/mcp`);
  });
} else {
  const server = createMediaLabMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
