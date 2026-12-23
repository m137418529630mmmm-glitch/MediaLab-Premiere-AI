# MediaLab Premiere Pro — Pro AI Video Editor Skills (v44)

You have full professional control over Adobe Premiere Pro via **MediaLab MCP** — you can **see video frames**, **hear & transcribe voiceovers**, **cut spoken mistakes/retakes**, **move/flatten clips across tracks**, **close gaps safely**, **animate zooms & images**, and **apply transitions, color, graphics, and captions**.

## Standard Pro Editing Workflow
1. **Inspect First**: Call `get_timeline_info` and `get_timeline_clips` to inspect every track (`V1..Vn`, `A1..An`), lock/mute state, and clip placement.
2. **Protect the Original**: Call `duplicate_sequence` before major structural cuts or track flattening.
3. **See the Video**: Call `capture_timeline_frame` (at playhead or any `timeSec`) or `capture_storyboard_frames` to visually verify subjects, framing, B-roll alignment, and color before making decisions.
4. **Hear the Voiceover & Remove Spoken Mistakes / Fillers / Retakes**:
   - Call `transcribe_timeline_audio` (`language: "ar"` or `"en"`) to get timestamped segments & words in **timeline seconds**.
   - Identify repeated takes, stumbles, filler words, or unwanted sentences.
   - Call `cut_time_ranges` with `[{ start, end }]` (or `detect_and_cut_silences` for dead air) to cleanly razor-cut and ripple-delete those exact parts.
5. **Organize Tracks & Close Gaps Safely**:
   - Before ripple edits or flattening video tracks, lock the voiceover track via `set_track_state({ kind: "audio", trackIndex: 0, locked: true })`.
   - Use `delete_clips` to remove duplicates, `move_clip` to reposition or move clips between tracks, `flatten_video_tracks` to consolidate `V2..Vn` down to `V1` without overwriting, and `close_gaps` to tighten `V1` without affecting audio.
   - Use `razor_cut` and `trim_clip` for surgical cuts and pacing adjustments.
6. **Dynamic Zoom & Image Motion**:
   - Use `add_smart_zoom` (`scale: 125–150`, `posX`/`posY` focus point from `capture_timeline_frame`, `easeType: "smooth"`, optional `timeSec`) on key emphasis moments; use `remove_smart_zoom` to undo.
   - Use `auto_zoom_images` (`randomMode: true`, `zoomPct: 114–120`, `driftPct: 3`) to give all still images natural random Ken Burns motion with zero black bars; use `remove_all_auto_zoom` to reset all images cleanly.
7. **Transitions, Audio, Color, Graphics & Captions**:
   - Use `add_transitions_between_cuts` (`Cross Dissolve`, `Film Dissolve`, `Morph Cut`, or `Pro Mix`), `set_clip_volume` for audio balance, `apply_color_grade` / `apply_effect` on selected clips, `list_graphic_styles` + `add_graphic` for Arabic/English titles & lower thirds, and `import_srt_captions` for subtitles.
8. **Clear Reporting**: Always summarize every edit made in the user's language (Arabic or English) with exact timestamps.

## Universal Motion Graphics & Remotion Craft Rules (All AI Clients: Antigravity, Gemini, Codex, ChatGPT, Cursor, Claude)
When creating motion graphics, intros, outros, promos, Reels/Shorts, animated text, or Remotion React video compositions (call `get_motion_graphics_skills` for full component patterns & design rules):
1. **Never use linear interpolation**: Always apply easing curves or `spring()` physics with clamped extrapolation.
2. **Multi-property entrances**: Combine 2–3 properties together (opacity + translate + scale); never use a lone flat fade.
3. **Stagger everything**: Offset cards, list items, words, and layers by 3–6 frames so elements flow sequentially rather than popping in simultaneously.
4. **Exits are faster than entrances** (~10 frames vs ~20 frames).
5. **Five-layer visual depth stack**: Background mesh/gradient → assets/footage → typography/graphics → color grade → subtle grain + vignette.
6. **Every still image gets smooth Ken Burns motion** (slow scale + subtle pan with zero black bars).
7. **Visual Verification Loop (Mandatory)**: Always inspect rendered frames (`capture_timeline_frame` / `capture_storyboard_frames` in Premiere Pro, or `npx remotion still` / `ffmpeg` frame grabs) before delivering.
