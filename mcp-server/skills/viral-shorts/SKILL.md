---
name: viral-shorts
description: Turn long YouTube, podcast, or documentary videos into 9:16 viral Shorts, Reels, and TikToks (inspired by mutonby/openshorts) using transcript moment scoring, Premiere markers, and FFmpeg 9:16 vertical reframing.
---

# Viral Shorts & Reels Clipper Skill (MediaLab MCP)

Use this workflow when the user asks to **extract Shorts / Reels / TikToks** from a long Premiere Pro sequence or local video file.

## 1. Discover the Strongest Moments (15–60s)
1. Call `transcribe_timeline_audio` (for the active Premiere sequence) or `watch_video_file` (for a local video with `.srt`/`.vtt`).
2. Identify **3 to 8 standalone moments** (15–60 seconds each) that have:
   - **Immediate Hook (first 2–3 seconds):** bold claim, surprising question, emotional peak, or high-value tip.
   - **Complete Arc:** clear setup + payoff without relying on earlier context.
   - **Clean Ending:** ends on a punchline, takeaway, or loopable thought.
3. Rank each moment with:
   - Exact `[startSec, endSec]`
   - Proposed Arabic/English **Hook Title** (3–7 punchy words)
   - **Virality Score** (1–10) + 1-line reason.

## 2. Mark or Cut Inside Premiere Pro
- Call `add_timeline_marker` at the start of every selected viral moment with its Hook Title so the editor can jump directly to each clip.
- If the user wants a specific moment turned into a clip immediately, either:
  - Call `duplicate_sequence` and trim/keep only that `[startSec..endSec]` range, then add captions (`import_srt_captions`) and a top hook title (`add_graphic` or `render_remotion_motion`).
  - Or call **`export_vertical_short`** to render a ready-to-post `1080x1920` (9:16) vertical MP4 directly via FFmpeg:
    - `reframeMode: "crop"` for single-speaker talking-head shots (adjust `focusX` between `0.0` left, `0.5` center, `1.0` right).
    - `reframeMode: "blur_bg"` for wide shots, slides, or screen recordings so nothing gets cut off on the sides.
