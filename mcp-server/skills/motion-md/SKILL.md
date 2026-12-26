---
name: motion-md
description: Reverse-engineer any reference video into a portable Motion.md shot-by-shot blueprint (inspired by nexu-io/openmotion) and recreate its pacing, typography, and motion graphics in Premiere Pro + Remotion with the user's own brand kit.
---

# Motion.md Blueprint & Video Recreation Skill (MediaLab MCP)

Use this workflow when the user gives you a **reference video** (or describes a target style) and asks to **recreate its style, hook, or motion graphics** for their own topic and brand inside Adobe Premiere Pro.

## 1. Deconstruct the Reference Video
1. Call `watch_video_file` on the reference video (start with `startSec: 0, endSec: 20, count: 10` for the opening hook, or sample the full video).
2. Extract its structure into a concise **`Motion.md`** blueprint before editing:
   - **Brand Kit:** Primary color, accent color, dark/light canvas, Arabic/English font pairing, safe margins.
   - **Pacing & Rhythm:** Average shot length (e.g., 1.8s–3.0s), cut cadence, transition style.
   - **Shot-by-Shot Table:**
     - `Shot #` | `Time (00:00–00:03)` | `Visual Layer (V1)` | `Motion Overlay (V2/V3)` | `Transition` | `Copy / Keyword`

## 2. Recreate Inside Adobe Premiere Pro
Translate each shot from the `Motion.md` blueprint directly into Premiere Pro MCP actions:
- **Standard kinetic titles & lower thirds:** call `add_graphic` for instant transparent Arabic/English overlays.
- **Custom hero shots, stat cards, charts, UI mockups, or animated diagrams:** call `get_remotion_skill` + `render_remotion_motion` (`transparent: true`, `trackIndex: 1` or `2`) to render ProRes 4444 alpha overlays and drop them directly on the timeline.
- **Camera movement & rhythm:** apply `add_smart_zoom` and `auto_zoom_images` for energy, and `add_transitions_between_cuts` for matching cut polish.
- **Verify:** call `capture_timeline_frame` on the recreated shots to confirm visual match with the blueprint.
