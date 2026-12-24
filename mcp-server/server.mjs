import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import path from "node:path";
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

function createMediaLabMcpServer() {
  const server = new McpServer({
    name: "medialab-premiere-ai",
    version: "1.0.7"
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
      trackIndex: z.number().int().default(1).describe("Video track index (0 = V1, 1 = V2)"),
      font: z.string().optional().describe("Installed font name")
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
      res.end(JSON.stringify({ ok: true, service: "MediaLab Premiere MCP", version: "1.0.7", bridgeReachable: bridgeOk }));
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
