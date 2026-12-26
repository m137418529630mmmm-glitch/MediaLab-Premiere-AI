---
name: studio-menu
description: Interactive MediaLab Premiere Pro Studio Launcher (100% Zero-API workflow). Presents a professional menu of editing workflows when invoked in Gemini, asks smart clarifying questions before executing, and relies on Gemini's native intelligence plus local Premiere/FFmpeg MCP tools with zero external API keys.
---

# MediaLab AI Studio — Interactive Premiere Pro Launcher (Zero-API Mode)

When the user invokes MediaLab MCP in Gemini (e.g., "ابدأ بريمير", "افتح قائمة ميديا لاب", "MediaLab", or asks what you can do), **immediately present this clean professional menu** in the user's language and wait for their choice:

1. **الترجمة والكابشن المميز والعناوين (عبر Gemini مباشرة — بدون API):**
   تفريغ الصوت وتوليد ملف `SRT`، اختيار الجمل المفتاحية والعناوين وتنسيقها، ثم إدراجها مباشرة على التايملاين.
2. **التأليف والموسيقى التصويرية مع خفض الصوت تلقائيًا (Audio Ducking):**
   تحليل الحالة الدرامية لكل مشهد بصريًا، توليد موسيقى مناسبة لكل جزء، إدراجها على تراك الموسيقى، وخفض مستواها تلقائيًا تحت صوت المعلق.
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

## Mandatory Pre-Execution Questions (Ask Before Mutating Premiere)

### If the user chooses (1) — Captions, SRT, Highlight Captions & Titles (Zero-API / Gemini-Native)
- **Do NOT call `transcribe_timeline_audio` (Whisper).** Perform all transcription, Arabic proofreading, SRT timing, and highlight/title selection directly inside Gemini.
- If the user has not attached the audio yet, call **`export_timeline_audio_clip`** (local FFmpeg, zero API) to export a tiny compressed `.mp3` of the timeline audio to the extension's **`MCP/output`** folder (tell the user they can open it in 1 click via **📂 فتح مجلد ملفات MCP** in the MediaLab desktop app) and ask them to drop it into chat (or confirm if they already have the audio/script).
- Before placing captions/titles on the timeline, ask concisely:
  1. **الجزء الزمني:** هل نطبّق على الفيديو بالكامل أم على جزء محدد (من الدقيقة كذا إلى كذا)؟
  2. **التراك المستهدف:** على أي تراك فيديو ندرج العناوين والكابشن المميز (`V4` للكابشن و`V5` للعناوين كافتراضي، أو تراك آخر)؟
  3. **أنواع الكابشن المميز المطلوبة (نفس فئات الإكستنشن):** أي الفئات تريد استخراجها وإبرازها؟ (`🔢 أرقام`، `📏 قياسات`، `💰 أسعار`، `👤 شخصيات`، `📍 أماكن وعلامات`، `✨ عبارات مميزة`، `📌 عناوين فقرات` — أم الكل؟)
  4. **أسلوب القوالب:** هل تفضل **توزيع قوالب متنوعة عشوائيًا من كل القوالب** أم **قالبًا محددًا** (يمكن عرض القائمة عبر `list_graphic_styles`)؟
  5. **حجم العناوين والكابشن:** ما النسبة المئوية للحجم التي تفضلها (`70%` صغير، `85%` متوسط، أم `100%` كبير — تُمرّر عبر معامل `scale`)؟
- **قاعدة التوقيت بدون تداخل (آلية MediaLab SRT):** يجب أن يظهر كل كابشن مميز لحظة نطق الكلمة الأولى فيه بالضبط، وألا يتداخل أي كابشن مع الذي يليه (اجعل نهاية كل كابشن قبل بداية التالي بـ `0.08` ثانية على الأقل).
- Once confirmed, execute via `import_srt_captions` and `add_graphic` (moving `set_playhead` to each timestamp).

### If the user chooses (2) — Scene-Aware Music + Auto-Ducking (Zero-API)
- Call `watch_timeline_scene` across the target range to understand each scene's visual mood and exact timestamps (`[startSec..endSec]`).
- Ask concisely before placing:
  1. **نطاق المشاهد:** هل نغطي الفيديو بالكامل أم مشاهد محددة؟
  2. **التراك ومستوى الخفض:** هل ندرج الموسيقى على تراك `A2` بمستوى `-20 dB` تحت المعلق (أو قيمة أخرى تفضلها)؟
- Generate the tailored music track(s) directly inside Gemini for each scene mood. Once the user downloads the track to the extension's **`MCP/output`** folder (tell the user they can open it in 1 click via **📂 فتح مجلد ملفات MCP** in the MediaLab desktop app) (or provides its path), call **`place_music_with_ducking`** to insert it at `startSec` on `A2` and automatically duck its volume under the voiceover.

### If the user chooses (3) — Visual Inspection & Frame Cutting (Zero-API)
- Ask concisely:
  1. **نطاق الفحص:** الفيديو بالكامل أم جزء محدد؟
  2. **نوع القص المطلوب:** إزالة الصمت واللقطات الميتة فقط، أم الأخطاء البصرية والتكرار أيضًا؟
- Always call `duplicate_sequence` first, inspect via `watch_timeline_scene` / `inspect_frame_crop`, report exact timestamps found, and apply `cut_time_ranges` / `razor_cut` / `close_gaps`.

---

## MCP File Exchange Folders (`MCP/input` & `MCP/output`)
- **`MCP/input`**: Where the user drops files for MCP (music generated in Gemini, reference videos, photos/clips to import into Premiere). Call **`list_mcp_files`** to inspect available files.
- **`MCP/output`**: Where MCP saves files exported for the user (lightweight `MP3` audio for Gemini transcription, `9:16` Reels/Shorts, transparent Remotion graphics).
