---
name: remotion-premiere
description: Build and render programmatic React motion graphics (transparent ProRes 4444 overlays or MP4 clips) using Remotion via MCP and import them directly onto the Adobe Premiere Pro timeline.
---

# MediaLab Remotion-to-Premiere Motion Graphics Skill

Use this workflow when the user asks for **custom, data-driven, or complex motion graphics** that go beyond built-in titles—such as animated charts, infographics, comparison cards, kinetic typography, map callouts, social UI mockups, or branded intros—and wants them placed straight into Adobe Premiere Pro.

> Note: For quick standard titles and lower thirds, prefer `add_graphic` (instant Canvas render). Use **`render_remotion_motion`** when the scene benefits from React/CSS layout, spring physics, SVG data visualization, or custom choreography.

## 1. Component Contract for `render_remotion_motion`
Pass valid **TSX** code in `componentCode` exporting a default React component (`export default function Scene() { ... }`):
- Import from `"remotion"`: `AbsoluteFill`, `useCurrentFrame`, `useVideoConfig`, `interpolate`, `spring`, `Easing`, `Sequence`.
- **Transparent overlays (`transparent: true`, default)**:
  - Keep `<AbsoluteFill style={{ backgroundColor: "transparent" }}>` so Premiere Pro composites the clip cleanly over V1 footage.
  - Rendered as **Apple ProRes 4444 (`.mov`) with alpha channel** (`yuva444p10le`), natively supported by Adobe Premiere Pro 2022–2026 with zero chroma keying needed.
- **Full-screen opaque scenes (`transparent: false`)**:
  - Set an explicit background color/gradient on `<AbsoluteFill>` and render as H.264 `.mp4`.

## 2. Animation & Craft Rules
- **Frame-driven only**: Never use CSS `@keyframes` or `transition` for timing—drive every value with `useCurrentFrame()`, `spring()`, or `interpolate(..., { extrapolateLeft: "clamp", extrapolateRight: "clamp" })`.
- **Arabic / RTL Typography**:
  - Set `direction: "rtl"` and `textAlign: "right"` (or `"center"`) on Arabic text containers.
  - Use clean system/web sans fonts (`"Cairo", "Tajawal", "Segoe UI", "Tahoma", sans-serif`) with generous `lineHeight` (`1.35`–`1.5`) so Arabic diacritics and descenders never clip.
- **Safe Margins**: Keep critical text inside 8% horizontal / 8% vertical safe padding (e.g., `padding: "86px 150px"` on 1920×1080).
- **Duration & FPS**: Default `width: 1920`, `height: 1080`, `fps: 30`, `durationInFrames: 150` (5 seconds). Match the active sequence FPS/resolution from `get_timeline_info` when possible.
- **Design Discipline**: Also call `get_motion_graphics_skills` (`section: "design_rules"`) for palette, hierarchy, and motion timing guidelines.

## 3. Auto-Placement into Premiere Pro
- Leave `autoImportToPremiere: true` (default) and set `trackIndex: 1` (V2) or `trackIndex: 2` (V3) so the rendered clip drops directly above the main video track at the playhead (or at `playheadSec` if provided).
- After import, optionally call `capture_timeline_frame` to visually verify the overlay on the sequence.
