---
name: studio-menu
description: Interactive MediaLab Premiere Pro Studio Launcher (100% Zero-API workflow). Presents a professional menu of editing workflows when invoked in Gemini, asks smart clarifying questions before executing, and relies on Gemini's native intelligence plus local Premiere/FFmpeg MCP tools with zero external API keys.
---

# MediaLab AI Studio — Interactive Premiere Pro Launcher (Zero-API Mode)

When the user invokes MediaLab MCP in Gemini (e.g., "ابدأ بريمير", "افتح قائمة ميديا لاب", "MediaLab", or asks what you can do), **immediately present this clean professional menu** in the user's language and wait for their choice:

1. **الكابشن المميز والعناوين (أو ملف SRT عند الطلب — عبر Gemini مباشرة):**
   تفريغ الصوت بدقة، استخراج الكابشن المميز والعناوين **من كلام المعلق حرفيًا فقط**، ثم إدراجها مباشرة على التايملاين.
2. **الموسيقى التصويرية الكاملة والمتنوعة مع خفض الصوت الديناميكي (Dynamic Audio Ducking):**
   تحليل الحالة الدرامية لكل فقرة ومشهد من بداية الفيديو حتى نهايته، توليد مقطوعات متنوعة لكل فقرة، دمجها بانتقالات متناغمة (`Crossfade / Remix`)، وخفض مستواها ديناميكيًا مع مستوى صوت المعلق (إذا انخفض صوت المعلق تنخفض الموسيقى معه تلقائيًا).
3. **الفحص البصري وقص الأخطاء والفريمات:**
   مشاهدة التايملاين فريمًا بفريم لاكتشاف اللقطات الميتة، الأخطاء البصرية، والوقفات الصامتة وقصّها وتنظيف الفجوات بأمان.
4. **المونتاج الإيقاعي السريع (Rough Cut & Pacing):**
   إنشاء نسخة احتياطية من السيكونس، إزالة الصمت، إضافة زوم ديناميكي على نقاط التركيز، وإضافة انتقالات احترافية بين القصات.
5. **استخراج مقاطع Reels / Shorts عمودية (9:16):**
   تحديد أقوى اللحظات الجاذبة (15–60 ثانية)، وضع علامات (`Markers`) عليها، وتصديرها بمقاس `1080×1920`.
6. **توليد موشن جرافيك وإنفوجرافيك شفاف (Remotion):**
   تصميم رسوم بيانية أو بطاقات إحصائية عربية بخلفية شفافة وإدراجها فوق الفيديو.
7. **محاكاة أسلوب فيديو مرجعي (`Motion.md`):**
   تحليل فيديو مرجعي وبناء مخطط لقطات لتطبيق نفس الإيقاع وأسلوب العناوين في مشروعك.

---

## Mandatory Pre-Execution Rules & Questions (Ask Before Mutating Premiere)

### If the user chooses (1) — Highlight Captions & Titles (Zero-API / Gemini-Native)
- **STRICT RULE #1 — NO UNREQUESTED SRT TRACK:**
  **NEVER call `import_srt_captions`** when the user asks for Highlight Captions (`كابشن مميز` / `المميز`) or Titles (`عناوين`). ONLY call `import_srt_captions` if the user explicitly asks to insert a full SRT subtitle track!
- **STRICT RULE #2 — 100% VERBATIM SPOKEN WORDS ONLY:**
  **NEVER invent, summarize, rephrase, or write creative highlight text from your own imagination.** Every single highlight caption placed via `add_graphic` MUST be an **exact verbatim substring** spoken by the narrator in the audio, with **NO trailing or leading punctuation** (no `.`, `,`, `،`, `؛`, `:`, `!`, `؟`, `-`).
- **STRICT RULE #3 — EXACT SPEECH ONSET TIMING & ZERO OVERLAP:**
  Each highlight caption MUST appear at the exact moment the narrator starts speaking its first word (never before), and must end at least `0.08s` before the next caption starts.
- **EXACT WORD-LEVEL TIMING FOR CAPTIONS:** ALWAYS call **`transcribe_timeline_audio`** first (runs offline Whisper locally with zero API key, or Groq Whisper if configured) to obtain exact millisecond word-level timestamps on the Premiere timeline so Highlight Captions NEVER drift! You may also use `export_timeline_audio_clip` if you want to hear tone/emphasis, then pass exact word-onset `startSec` and `durationSec` into **`add_graphics_batch`** (which also auto-snaps captions to exact word onset and prevents overlaps).
- If the user has not attached the audio yet, call **`export_timeline_audio_clip`** (local FFmpeg, zero API) to export a tiny compressed `.mp3` into the active project's **`<ProjectFolder>/MediaLab AI Studio/MCP/output`** folder (tell the user they can open it in 1 click via **Open MCP Folder** in MediaLab AI Studio) and ask them to drop it into chat.
- Before placing highlights/titles on the timeline, ask concisely:
  1. **الجزء الزمني:** هل نطبّق على الفيديو بالكامل أم على جزء محدد؟
  2. **التراك المستهدف:** `V4` للكابشن المميز و`V5` للعناوين (الافتراضي)، أم تراك آخر؟
  3. **فئات الكابشن المميز:** أي الفئات تريد إبرازها؟ (`أرقام`، `قياسات`، `أسعار`، `شخصيات`، `أماكن`، `عبارات مفتاحية`، `عناوين فقرات` — أم الكل؟)
  4. **أسلوب القوالب والحجم:** هل نوزّع القوالب عشوائيًا أم قالبًا محددًا (عبر `list_graphic_styles`)؟ وما الحجم المناسب (`70%` صغير، `85%` متوسط، `100%` كبير)؟
- Once confirmed, ALWAYS execute via **`add_graphics_batch`** (sending all titles and highlights in 1–2 batch calls instead of calling `set_playhead` + `add_graphic` one by one!).

### If the user chooses (2) — Cinematic Documentary Music Direction + Smart Cutting + Dynamic Voice Ducking
- **STRICT RULE #1 — CINEMATIC, ATMOSPHERIC QUALITY (ZERO CHEESY BEATS):**
  - ALWAYS match the real emotional weight and genre of the video (documentary, mystery, history, engineering, thriller, storytelling).
  - When generating music tracks with Gemini/Lyria, write rich **film-score / Netflix-documentary prompts**: subtle low cello/string ostinato, deep warm sub-bass pulse, muted hybrid percussion, restrained ambient synth pads, minimal piano — **100% instrumental, NO vocals, NO cheesy pop melodies, NO cartoonish/video-game loops, NO bright corporate ukulele jingles**.
- **STRICT RULE #2 — STORY-ARC MAPPING & SMART TRACK CUTTING (`trimStartSec` + `gainDb`):**
  - First read the voiceover arc (`transcribe_timeline_audio` / `export_timeline_audio_clip`) and `watch_timeline_scene` across the **entire video** (`0:00` to `durationSec`) to pinpoint exact narrative shifts (e.g., `00:00–00:25` quiet mysterious/curious hook -> `00:25–00:52` rising tension/excitement into the reveal -> mid-video documentary pulse -> dramatic climax -> warm reflective outro).
  - **Listen to each music track and CUT it to fit the moment:** You do NOT have to start every track from `0:00`! Use **`trimStartSec`** and **`durationSec`** on each segment in `place_music_with_ducking` to cut straight to the quiet opening, suspenseful build, or energetic drop so musical transitions hit right on the narrator's turning points, and use **`gainDb`** (e.g. `-3` for quiet intro, `+1.5` for climax) to sculpt dynamic energy!
  - Plan **3 to 5 distinct mood-matched tracks** covering 0:00 to the very last second (alternating cleanly without monotony).
- Ask concisely before placing:
  1. **نطاق المشاهد:** هل نغطي الفيديو بالكامل من البداية للنهاية (الافتراضي) أم جزءًا محددًا؟
  2. **التراك ومستوى الخفض الأساسي:** هل ندرج المزيج النهائي على تراك `A2` بمستوى `-20 dB` مع خفض ديناميكي تلقائي يتبع علو وانخفاض صوت المعلق؟
- Generate the tailored cinematic music tracks directly inside Gemini for each narrative mood, and ask the user to save them in the active project's **`<ProjectFolder>/MediaLab AI Studio/MCP/input`** folder.
- Call **`place_music_with_ducking`** passing the ordered **`tracks`** array (`[{ filePath, trimStartSec, durationSec, gainDb, mood }, ...]`), `totalDurationSec`, `crossfadeSec: 2.5`, and `dynamicDucking: true`. MCP will automatically:
  1. Cut each track at its exact `trimStartSec` and `durationSec` to hit every emotional beat,
  2. Blend every transition with a smooth sinusoidal `acrossfade` (zero abrupt cuts),
  3. Analyze the narrator's voiceover loudness on `A1` and dynamically duck the music **even lower whenever the narrator's voice drops**, while letting it breathe gently during pauses.

### If the user chooses (3) — Visual Inspection & Frame Cutting (Zero-API)
- Ask concisely:
  1. **نطاق الفحص:** الفيديو بالكامل أم جزء محدد؟
  2. **نوع القص المطلوب:** إزالة الصمت واللقطات الميتة فقط، أم الأخطاء البصرية والتكرار أيضًا؟
- Always call `duplicate_sequence` first, inspect via `watch_timeline_scene` / `inspect_frame_crop`, report exact timestamps found, and apply `cut_time_ranges` / `razor_cut` / `close_gaps`.

---

## Per-Project MCP File Exchange Folders (`<ProjectFolder>/MediaLab AI Studio/MCP/`)
Every Premiere Pro project automatically gets its own isolated MCP folder inside its **`MediaLab AI Studio`** directory:
- **`<ProjectFolder>/MediaLab AI Studio/MCP/input`**: Where the user drops music tracks from Gemini, reference videos, or media for this specific project. Call **`list_mcp_files`** to inspect available files.
- **`<ProjectFolder>/MediaLab AI Studio/MCP/output`**: Where MCP saves exported lightweight `MP3` audio, mastered crossfaded music mixes, `9:16` Reels/Shorts, and transparent Remotion graphics for this specific project.
