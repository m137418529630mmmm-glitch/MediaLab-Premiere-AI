/* global CSInterface, SystemPath */
(function () {
  "use strict";

  const csInterface = new CSInterface();
  const hasNode = typeof window.cep_node !== "undefined" || typeof require === "function";
  const nodeReq = typeof window.cep_node !== "undefined" ? window.cep_node.require : (typeof require === "function" ? require : null);

  const fs = hasNode ? nodeReq("fs") : null;
  const path = hasNode ? nodeReq("path") : null;
  const http = hasNode ? nodeReq("http") : null;
  const https = hasNode ? nodeReq("https") : null;
  const cp = hasNode ? nodeReq("child_process") : null;
  const os = hasNode ? nodeReq("os") : null;

  const crypto = hasNode ? nodeReq("crypto") : null;

  const BRIDGE_PORT = 47890;

  // Shared secret between the panel bridge and the MCP server (stored in %APPDATA%).
  function getBridgeToken() {
    if (!hasNode) return "";
    const env = (typeof process !== "undefined" && process.env) ? process.env : {};
    const dir = path.join(env.APPDATA || os.homedir(), "MediaLab-Premiere-AI");
    const file = path.join(dir, "bridge.token");
    try {
      if (fs.existsSync(file)) {
        const t = fs.readFileSync(file, "utf8").trim();
        if (t.length >= 32) return t;
      }
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const t = crypto.randomBytes(24).toString("hex");
      fs.writeFileSync(file, t, "utf8");
      return t;
    } catch (e) {
      console.error("Token file error:", e);
      return crypto.randomBytes(24).toString("hex"); // in-memory only
    }
  }

  function escapeHtml(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function numOrNull(v) {
    const n = Number(v);
    return v === undefined || v === null || v === "" || !isFinite(n) ? "null" : String(n);
  }
  let lastProjectInfo = null;
  let detectedSilences = [];
  let analyzedClipDuration = 60;
  let selectedAnchor = { x: 0.5, y: 0.5 };
  let recentPastes = [];

  // -------------------------------------------------------------------------
  // i18n Dictionary (English default + Arabic matching MediaLab)
  // -------------------------------------------------------------------------
  const I18N = {
    en: {
      tab_ai: "AI & MCP", tab_silence: "Silence", tab_zoom: "Zoom",
      tab_paste: "Paste", tab_stock: "Stock", tab_mogrt: "MOGRT",
      tab_fx: "Cuts & FX", tab_srt: "SRT", tab_gfx: "Titles",
      gfx_title: "Titles & Lower Thirds", gfx_add: "Add to Timeline",
      trans_title: "Auto Transitions Between Cuts", trans_style: "Transition Style",
      trans_dur: "Duration (sec)", trans_track: "Video Track", trans_apply: "Add Transitions Between Cuts",
      img_title: "Auto Zoom on Images", img_zoom: "Zoom (%)", img_drift: "Drift (%)", img_apply: "Auto Zoom All Images",
      fx_title: "Effects & Looks", fx_apply: "Apply Effect to Selected",
      srt_title: "SRT Subtitles", srt_import: "Import as Captions",
      mogrt_search: "Search MOGRT...",
      active_project: "Active Project", mcp_remote_title: "MCP Control (Antigravity & Mobile Gemini)",
      auto_approve_label: "Auto-Apply AI Edits (Mobile Mode)",
      auto_approve_desc: "Allow Gemini / Antigravity to edit without asking",
      copy_antigravity: "Copy Antigravity MCP", copy_skills: "Copy Editing Skills",
      byok_title: "Smart Editor Chat (Your Own API Key)", send: "Send",
      silence_title: "Auto Silence Remover", threshold: "Threshold (dB)",
      min_silence: "Min Silence (s)", padding: "Padding (s)",
      analyze_clip: "Analyze Clip", cut_silences: "Cut Silences",
      zoom_title: "Smart Keyframed Zoom", zoom_scale: "Zoom Scale",
      zoom_duration: "Duration (sec)", zoom_ease: "Motion Style",
      zoom_target: "Focus Point", target_track: "Target Video Track (0 = V1, 1 = V2...)",
      apply_zoom: "Apply Zoom at Playhead",
      paste_title: "Instant Paste (Image / PNG / GIF)",
      paste_cta: "Click to Paste from Clipboard (or Ctrl+V)",
      paste_sub: "Auto-saves inside MediaLab AI Studio & inserts at Playhead",
      paste_track: "Insert on Video Track (1 = V2)",
      stock_title: "Royalty-Free Library", search: "Search",
      mogrt_title: "My MOGRT Library", scan_folder: "Scan Folder",
      mogrt_folder: "Local MOGRT Folder Path",
      settings_title: "MediaLab Settings", save_settings: "Save Settings"
    },
    ar: {
      tab_ai: "الذكاء وMCP", tab_silence: "السكتات", tab_zoom: "الزووم",
      tab_paste: "لصق فوري", tab_stock: "المكتبة", tab_mogrt: "مكتبتي",
      tab_fx: "انتقالات وتأثيرات", tab_srt: "الترجمة SRT", tab_gfx: "عناوين",
      gfx_title: "العناوين والكتابة الجانبية", gfx_add: "إضافة للتايم لاين",
      trans_title: "انتقالات تلقائية بين التقطيعات", trans_style: "شكل الانتقال",
      trans_dur: "المدة (ثانية)", trans_track: "تراك الفيديو", trans_apply: "إضافة انتقالات بين التقطيعات",
      img_title: "زووم عشوائي على الصور", img_zoom: "نسبة الزووم (%)", img_drift: "الحركة الجانبية (%)", img_apply: "زووم عشوائي لكل الصور",
      fx_title: "التأثيرات والألوان", fx_apply: "تطبيق التأثير على المحدد",
      srt_title: "ترجمة SRT", srt_import: "استيراد كترجمة",
      mogrt_search: "ابحث في قوالب MOGRT...",
      active_project: "المشروع المفتوح", mcp_remote_title: "تحكم MCP (Antigravity والموبايل Gemini)",
      auto_approve_label: "تطبيق تعديلات الذكاء تلقائياً (وضع الموبايل)",
      auto_approve_desc: "السماح لـ Gemini وAntigravity بالتعديل دون انتظار موافقة",
      copy_antigravity: "نسخ إعداد Antigravity", copy_skills: "نسخ مهارات المونتاج",
      byok_title: "المونتير الذكي (بمفتاح API الخاص بك)", send: "إرسال",
      silence_title: "قص السكتات تلقائياً", threshold: "حد الصوت (dB)",
      min_silence: "أقل مدة صمت (ث)", padding: "هامش الأمان (ث)",
      analyze_clip: "تحليل الكليب", cut_silences: "قص السكتات",
      zoom_title: "الزووم الذكي (Keyframed Zoom)", zoom_scale: "نسبة الزووم",
      zoom_duration: "المدة (ثانية)", zoom_ease: "نعومة الحركة",
      zoom_target: "نقطة التركيز", target_track: "تراك الفيديو (0 = V1، 1 = V2...)",
      apply_zoom: "إضافة زووم عند المؤشر",
      paste_title: "لصق فوري (صور / PNG / GIF)",
      paste_cta: "اضغط للصق من الحافظة (أو Ctrl+V)",
      paste_sub: "يُحفظ تلقائياً داخل مجلد MediaLab AI Studio ويُدرج على التايم لاين",
      paste_track: "إدراج على تراك الفيديو (1 = V2)",
      stock_title: "مكتبة الوسائط بدون حقوق", search: "بحث",
      mogrt_title: "مكتبة قوالب MOGRT", scan_folder: "فحص المجلد",
      mogrt_folder: "مسار مجلد ملفات MOGRT",
      settings_title: "إعدادات MediaLab", save_settings: "حفظ الإعدادات"
    }
  };

  // -------------------------------------------------------------------------
  // Settings Storage
  // -------------------------------------------------------------------------
  function getHiddenDefaultKey(k) {
    try {
      const cfg = (typeof window !== "undefined" && window.MEDIALAB_DEFAULT_KEYS) ? window.MEDIALAB_DEFAULT_KEYS : {};
      const b64Map = { keyGemini: "_gk", keyGroq: "_gq", keyPixabay: "_px", keyPexels: "_pe", keyGiphy: "_gp", keyFreesound: "_fs" };
      const b64Field = b64Map[k];
      if (b64Field && cfg[b64Field]) {
        return Buffer.from(String(cfg[b64Field]), "base64").toString("utf8").trim();
      }
      return cfg[k] ? String(cfg[k]).trim() : "";
    } catch (_) {
      return "";
    }
  }

  let _cachedFfmpegBin = null;
  function readSavedRuntimePaths() {
    try {
      const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
      const rpFile = path.join(appData, "MediaLab-Premiere-AI", "runtime-paths.json");
      if (fs.existsSync(rpFile)) return JSON.parse(fs.readFileSync(rpFile, "utf8")) || {};
    } catch (_) {}
    return {};
  }

  function resolveFfmpegBin(configured) {
    const cfg = (configured || "").trim();
    if (cfg && cfg !== "ffmpeg" && cfg !== "ffmpeg.exe") {
      try { if (fs.existsSync(cfg)) return cfg; } catch (_) {}
    }
    if (_cachedFfmpegBin) {
      try { if (fs.existsSync(_cachedFfmpegBin)) return _cachedFfmpegBin; } catch (_) {}
      _cachedFfmpegBin = null;
    }
    try {
      const savedRt = readSavedRuntimePaths();
      const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
      const candidates = [
        savedRt.ffmpeg || "",
        path.join(localAppData, "MediaLab-AI-Studio-Runtimes", "ffmpeg", "ffmpeg.exe"),
        path.join(localAppData, "MediaLab-AI-Studio-Runtimes", "ffmpeg", "bin", "ffmpeg.exe"),
        path.join(path.dirname(getMcpServerDir()), "runtime", "ffmpeg", "ffmpeg.exe"),
        path.join(localAppData, "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
        path.join(process.env.USERPROFILE || os.homedir(), "scoop", "shims", "ffmpeg.exe"),
        "C:\\ffmpeg\\bin\\ffmpeg.exe",
        "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
        "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe"
      ];
      for (const c of candidates) {
        if (c && fs.existsSync(c)) { _cachedFfmpegBin = c; return c; }
      }
      if (process.platform === "win32" && cp && cp.execFileSync) {
        try {
          const out = String(cp.execFileSync("where.exe", ["ffmpeg.exe"], { windowsHide: true, timeout: 2500, encoding: "utf8" }) || "");
          const first = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && fs.existsSync(s));
          if (first) { _cachedFfmpegBin = first; return first; }
        } catch (_) {}
      }
    } catch (_) {}
    return "ffmpeg";
  }

  function getSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("medialab_ppro_settings") || "{}"); } catch (_) {}
    const merged = Object.assign({}, saved);
    ["keyGemini", "keyGroq", "keyPexels", "keyPixabay", "keyGiphy", "keyFreesound"].forEach((k) => {
      if (!merged[k]) {
        const hk = getHiddenDefaultKey(k);
        if (hk) merged[k] = hk;
      }
    });
    if (hasNode && fs && path) {
      merged.ffmpegPath = resolveFfmpegBin(merged.ffmpegPath);
    }
    return merged;
  }

  function resolveBundledNodeBin() {
    if (hasNode && fs && path) {
      try {
        const savedRt = readSavedRuntimePaths();
        if (savedRt.node && fs.existsSync(savedRt.node)) return savedRt.node;
        const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
        const localNode = path.join(localAppData, "MediaLab-AI-Studio-Runtimes", "node", "node.exe");
        const bundledNode = path.join(path.dirname(getMcpServerDir()), "runtime", "node", "node.exe");
        if (fs.existsSync(localNode)) return localNode;
        if (fs.existsSync(bundledNode)) return bundledNode;
      } catch (_) {}
    }
    return "node";
  }

  function saveSettings(obj) {
    localStorage.setItem("medialab_ppro_settings", JSON.stringify(obj));
    applyUiPreferences(obj);
  }

  function applyUiPreferences(s) {
    const lang = s.uiLang || "en";
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.body.classList.toggle("theme-dark", s.theme === "dark");
    const dict = I18N[lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key]) el.textContent = dict[key];
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      const key = el.getAttribute("data-i18n-ph");
      if (dict[key]) el.placeholder = dict[key];
    });

    const AR_FULL = {
      "Titles (30)": "العناوين (30)",
      "Lower Thirds (50)": "الكتابة الجانبية (50)",
      "Font (any installed font)": "الخط (أي خط مثبت)",
      "Duration (sec)": "المدة (ثانية)",
      "Size": "المقاس",
      "Frame rate": "معدل الإطارات",
      "Video track (0 = V1)": "تراك الفيديو (0 = V1)",
      "Colors (optional)": "الألوان (اختياري)",
      "Reset": "استعادة",
      "Lower-Third Position": "مكان الكتابة الجانبية",
      "Right (يمين)": "يمين",
      "Center (في النص)": "في النص",
      "Left (شمال)": "شمال",
      "Transition Placement": "توزيع الانتقالات",
      "Every cut (100%)": "في كل التقطيعات (100%)",
      "Random 70% of cuts (Documentary feel)": "عشوائي بنسبة 70% (مناسب للدوكيمنتري)",
      "Add audio crossfade too (Constant Power)": "إضافة تلاشي صوتي أيضاً (Constant Power)",
      "Works between touching clips on the same track (e.g. after cutting silences). Clips need spare handle frames for long transitions.": "يعمل بين الكليبات المتلامسة على نفس التراك (مثلاً بعد قص الصمت).",
      "Google Gemini API Key": "مفتاح Google Gemini API",
      "OpenAI / DeepSeek / OpenRouter API Key": "مفتاح OpenAI / DeepSeek / OpenRouter",
      "Pexels API Key (Free)": "مفتاح Pexels API (مجاني)",
      "GIPHY API Key (Free)": "مفتاح GIPHY API (مجاني)",
      "Freesound API Key (Free)": "مفتاح Freesound API (مجاني)",
      "Pixabay API Key (Free)": "مفتاح Pixabay API (مجاني)",
      "FFmpeg Path (Optional)": "مسار FFmpeg (اختياري)",
      "Get Gemini API Key ↗": "احصل على مفتاح Gemini ↗",
      "Get Pexels Key ↗": "احصل على مفتاح Pexels ↗",
      "Get GIPHY Key ↗": "احصل على مفتاح GIPHY ↗",
      "Get Freesound Key ↗": "احصل على مفتاح Freesound ↗",
      "Get Pixabay Key ↗": "احصل على مفتاح Pixabay ↗",
      "OpenAI Key ↗": "مفتاح OpenAI ↗",
      "DeepSeek Key ↗": "مفتاح DeepSeek ↗",
      "OpenRouter Key ↗": "مفتاح OpenRouter ↗",
      "All tracks": "كل التراكات",
      "Bridge Ready": "الجسر متصل",
      "No Sequence": "لا يوجد سيكوينس",
      "Open a sequence in Premiere Pro 2024 and click refresh.": "افتح سيكوينس في بريمير 2024 واضغط تحديث.",
      "Ready! Tell me to cut silences, add a zoom, duplicate sequence, add markers, or color grade your timeline.": "جاهز! اطلب مني قص الصمت، إضافة زوم، نسخ السيكوينس، إضافة ماركرز، أو تصحيح الألوان.",
      "For Mobile Gemini: run 2-Start-Mobile-MCP-Tunnel.bat and paste the HTTPS URL in Gemini Connected Apps.": "لموبايل Gemini: شغّل 2-Start-Mobile-MCP-Tunnel.bat والصق رابط HTTPS في التطبيقات المتصلة.",
      "Auto Silence Remover": "إزالة الصمت تلقائياً",
      "Threshold (dB)": "مستوى الصوت (dB)",
      "Min Silence (s)": "أقل مدة صمت (ث)",
      "Padding (s)": "هامش أمان (ث)",
      "Detect Silences": "اكتشاف الصمت",
      "Cut Silences": "قص الصمت",
      "Smart Zoom & Framing": "زوم ذكي وتأطير",
      "Apply Smart Zoom": "تطبيق الزوم الذكي",
      "Apply Effect to Selected": "تطبيق التأثير على المحدد",
      "Effects & Looks": "التأثيرات والألوان",
      "Auto Zoom on Images": "زوم تلقائي على الصور",
      "Auto Zoom All Images": "تطبيق الزوم على كل الصور",
      "SRT Subtitles": "الترجمة (SRT)",
      "Import as Captions": "استيراد كترجمة",
      "Stock Media": "مكتبة الوسائط",
      "Local MOGRTs": "قوالب MOGRT المحلية",
      "Paste Clipboard Image": "لصق صورة من الحافظة",
      "Save Settings": "حفظ الإعدادات",
      "MediaLab Settings": "إعدادات MediaLab"
    };

    document.querySelectorAll("label, button, span, div.ml-muted, div.ml-card-title, option, a.api-key-link").forEach((el) => {
      if (el.children.length > 0 && el.tagName !== "OPTION") return;
      const cur = (el.textContent || "").trim();
      if (!cur) return;
      if (!el.dataset.origEn) el.dataset.origEn = cur;
      if (lang === "ar") {
        if (AR_FULL[el.dataset.origEn]) el.textContent = AR_FULL[el.dataset.origEn];
      } else {
        if (el.dataset.origEn && AR_FULL[el.dataset.origEn]) el.textContent = el.dataset.origEn;
      }
    });
  
    // v30: Complete Bi-Directional English <-> Arabic UI Translator (100% coverage)
    const BI_PAIRS = [
      ["🤖 AI & MCP", "🤖 الذكاء و MCP"],
      ["✂️ Silence", "✂️ السكتات"],
      ["⚡ Cuts & FX", "⚡ انتقالات وتأثيرات"],
      ["🎬 Titles", "🎬 عناوين"],
      ["🎙 SRT", "🎙 الترجمة SRT"],
      ["📚 My Library", "📚 مكتبتي"],
      ["🌐 Media", "🌐 ميديا"],
      ["Transitions", "الانتقالات"],
      ["Backgrounds", "خلفيات"],
      ["Photo Templates", "قوالب الصور"],
      ["MOGRT", "موجرت"],
      ["➕ New Section", "➕ قسم جديد"],
      ["➕ Add file / item to this section", "➕ إضافة ملف / عنصر جديد داخل هذا القسم"],
      ["📂 Files", "📂 ملفات"],
      ["📁 Folder", "📁 مجلد"],
      ["💾 Save & Add to Current Section", "💾 حفظ وإضافة للقسم الحالي"],
      ["✨ Creative Transitions (Overlays)", "✨ انتقالات إبداعية (Creative Overlays)"],
      ["34 Styles", "34 تصميم"],
      ["Apply Mode", "طريقة التطبيق"],
      ["Selected design on cuts", "التصميم المختار على التقطيعات"],
      ["Mix 6 designs rotating", "خلطة 6 تصاميم بالتبديل"],
      ["Different design per cut", "تصميم مختلف لكل تقطيعة"],
      ["Coverage", "نسبة التوزيع"],
      ["All cuts (100%)", "كل التقطيعات (100%)"],
      ["Random 70% (Documentary)", "عشوائي 70% (دوكيمنتري)"],
      ["Duration (sec)", "المدة (ثانية)"],
      ["Video Track (0=V1, 1=V2)", "تراك الفيديو (0=V1, 1=V2)"],
      ["Overlay Track (1=V2, 2=V3)", "تراك الانتقالات فوقه (1=V2, 2=V3)"],
      ["Resolution", "الدقة"],
      ["✨ Apply on Cuts", "✨ إضافة على التقطيعات"],
      ["🗑 Remove All Transitions", "🗑 مسح كل الانتقالات"],
      ["➕ Add One at Playhead", "➕ إضافة واحدة عند المؤشر"],
      ["🖼 Animated Built-in Backgrounds (Hover to Preview)", "🖼 خلفيات جاهزة متحركة (مرر الماوس للمعاينة)"],
      ["8 Backgrounds", "8 خلفيات"],
      ["Track", "التراك"],
      ["🖼 Auto Photo Templates", "🖼 قوالب الصور التلقائية"],
      ["Photos in Template", "عدد الصور في القالب"],
      ["1 Photo", "1 صورة"],
      ["2 Photos", "2 صور"],
      ["3 Photos", "3 صور"],
      ["4 Photos", "4 صور"],
      ["5 Photos", "5 صور"],
      ["6 Photos", "6 صور"],
      ["📂 Load Photos from PC", "📂 تحميل صور من الجهاز"],
      ["📋 Paste Photo (Ctrl+V)", "📋 لصق صورة (Ctrl+V)"],
      ["🎬 Insert Template to Timeline", "🎬 إدراج القالب على التايم لاين"],
      ["🗑 Clear Photos", "🗑 مسح الصور"],
      ["✨ Choose Template Style (20 Designs)", "✨ اختر شكل القالب (20 تصميم)"],
      ["✨ Apply SRT Highlights & Section Titles", "✨ تطبيق الكابشن المميز وعناوين الـ SRT"],
      ["📌 Section Titles Template", "📌 قالب العناوين (Titles)"],
      ["📌 Section Headings Template (Title)", "📌 قالب عناوين الفقرات (Title)"],
      ["✨ Highlight Caption Template", "✨ قالب الكابشن المميز"],
      ["🎨 Auto-mix Title Templates", "🎨 تنويع قوالب العناوين"],
      ["🎨 Auto-mix Highlight Templates", "🎨 تنويع قوالب المميز"],
      ["🎨 Auto-mix Highlight Caption Templates", "🎨 تنويع تلقائي بين قوالب الكابشن المميز"],
      ["🎨 Auto-mix Section Heading Templates (Titles)", "🎨 تنويع تلقائي بين قوالب عناوين الفقرات (Titles)"],
      ["🚀 Apply Highlights & Titles to Timeline", "🚀 تطبيق الكابشن المميز والعناوين على التايم لاين"],
      ["🚀 Apply Highlight Captions to Timeline (4s)", "🚀 تطبيق الكابشن المميز في قوالب الإضافة على التايم لاين (4 ثواني)"],
      ["✨ Extract with Gemini", "✨ استخراج بـ Gemini"],
      ["➕ Add Sentence Manually", "➕ إضافة جملة يدوياً"],
      ["Duration (sec — default 4s)", "المدة (ثانية — افتراضي 4s)"],
      ["Template Position", "مكان القالب (Position)"],
      ["Video Track", "تراك الفيديو"],
      ["Right", "يمين (Right)"],
      ["Center", "في النص (Center)"],
      ["Left", "شمال (Left)"],
      ["Numbers", "🔢 أرقام"],
      ["Measurements", "📏 قياسات"],
      ["Prices", "💰 أسعار"],
      ["People", "👤 شخصيات"],
      ["Places & Brands", "📍 أماكن وعلامات"],
      ["Key Concepts", "✨ عبارات مميزة"],
      ["Section Headings", "📌 عناوين فقرات"],
      ["Required Categories (7 MediaLab SRT Colors):", "الفئات المطلوبة (7 فئات بألوان MediaLab SRT):"],
      ["✨ Highlight Captions (MediaLab SRT)", "✨ الكابشن المميز (MediaLab SRT)"],
      ["⚡ Instant add to timeline on template click", "⚡ إضافة فورية للتايم لاين عند الضغط على أي قالب"],
      ["➕ Add to Timeline", "➕ إضافة للتايم لاين"],
      ["✏️ Update Selected Clip", "✏️ تعديل الكليب المحدد"],
      ["📋 Quick Paste", "📋 لصق سريع"],
      ["🌐 Stock Media", "🌐 مكتبة الميديا"],
      ["Search Stock", "بحث في الميديا"],
      ["🔄 Scan", "🔄 فحص"],
      ["Replace All", "استبدال الكل"],
      ["⬇ Clean TXT", "⬇ TXT صافي"],
      ["✔ Create Section", "✔ إنشاء القسم"],
      ["Cancel", "إلغاء"],
      ["Track V1", "تراك V1"],
      ["Track V2", "تراك V2"],
      ["Track V3", "تراك V3"],
      ["Track V4", "تراك V4"],
      ["Track V5", "تراك V5"],
      ["Track V6", "تراك V6"],
      ["Optional caption or title on template...", "عنوان أو وصف اختياري على القالب..."],
      ["Search by template # (e.g. #12) or name...", "ابحث برقم القالب (مثلاً #12) أو الاسم..."],
      ["Search by transition # (e.g. #5) or name...", "ابحث برقم الانتقال (مثلاً #5) أو الاسم..."],
      ["Item name (optional)", "اسم العنصر (اختياري)"],
      ["Find...", "بحث عن..."],
      ["Replace with...", "استبدال بـ..."]
    ];

    const enToAr = new Map();
    const arToEn = new Map();
    BI_PAIRS.forEach(([en, ar]) => {
      enToAr.set(en.trim(), ar);
      arToEn.set(ar.trim(), en);
    });
    const mapNow = lang === "ar" ? enToAr : arToEn;

    document.querySelectorAll("button, label, span, option, div.ml-card-title, div.ml-label, div.ml-muted").forEach((el) => {
      if (el.children.length === 0) {
        const t = (el.textContent || "").trim();
        if (mapNow.has(t)) el.textContent = mapNow.get(t);
      } else {
        // Also translate direct text nodes inside labels containing inputs
        for (let i = 0; i < el.childNodes.length; i++) {
          const n = el.childNodes[i];
          if (n.nodeType === 3) {
            const t = (n.nodeValue || "").trim();
            if (mapNow.has(t)) n.nodeValue = " " + mapNow.get(t) + " ";
          }
        }
      }
    });
    document.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
      const ph = (el.placeholder || "").trim();
      if (mapNow.has(ph)) el.placeholder = mapNow.get(ph);
    });
    // Also refresh My Library section pills in the active language
    if (typeof window.__mlRefreshLibLang === "function") {
      try { window.__mlRefreshLibLang(); } catch (_) {}
    }
}

  function toast(msg, isError) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.className = "ml-toast show" + (isError ? " error" : "");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), isError ? 6500 : 3200);
  }

  // -------------------------------------------------------------------------
  // ExtendScript Promise Wrapper
  // -------------------------------------------------------------------------
  function escapeExtendScriptAscii(str) {
    return String(str || "").replace(/[\u0080-\uFFFF]/g, (ch) => {
      return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
    });
  }

  function getHostJsxPathEscaped() {
    try {
      const extDir = csInterface && typeof csInterface.getSystemPath === "function"
        ? csInterface.getSystemPath(SystemPath.EXTENSION)
        : "";
      if (extDir) {
        const jsxPath = String(extDir).replace(/\\/g, "/") + "/host/premiere.jsx";
        return escapeExtendScriptAscii(JSON.stringify(jsxPath));
      }
    } catch (_) {}
    return '""';
  }

  function evalPpro(fnCall) {
    return new Promise((resolve) => {
      const safeCall = escapeExtendScriptAscii(fnCall);
      const jsxLit = getHostJsxPathEscaped();
      const wrapped = [
        "(function(){try{",
        "if(typeof MediaLabPPRO==='undefined'){var _p=" + jsxLit + ";if(_p){$.evalFile(_p);}}",
        "if(typeof MediaLabPPRO==='undefined'){return '{\"ok\":false,\"error\":\"MediaLabPPRO host script not loaded. Restart Premiere Pro.\"}';}",
        "return " + safeCall + ";",
        "}catch(_e){",
        "var _m=String(_e).replace(/\\\\/g,'\\\\\\\\').replace(/\"/g,'\\\\\"').replace(/[\\r\\n]+/g,' ');",
        "return '{\"ok\":false,\"error\":\"'+_m+'\"}';",
        "}})()"
      ].join("");

      csInterface.evalScript(wrapped, (raw) => {
        try {
          const parsed = JSON.parse(raw);
          resolve(parsed);
        } catch (e) {
          resolve({ ok: false, error: raw || "Empty response from Premiere Pro" });
        }
      });
    });
  }

  async function refreshProjectInfo() {
    const res = await evalPpro("MediaLabPPRO.getProjectInfo()");
    if (res.ok && res.data) {
      lastProjectInfo = res.data;
      document.getElementById("seqBadge").textContent = res.data.hasSequence ? res.data.sequenceName : "No Sequence";
      document.getElementById("projectSummary").textContent =
        `${res.data.projectName || "Project"} • ${Number(res.data.durationSec || 0).toFixed(1)}s • Playhead ${Number(res.data.playheadSec || 0).toFixed(1)}s • V:${res.data.videoTracks || 0} A:${res.data.audioTracks || 0}`;
    } else {
      document.getElementById("projectSummary").textContent = res.error || "Premiere Pro not ready";
    }
    return res;
  }

  function runPowerShellUtf8(scriptBody) {
    return new Promise((resolve, reject) => {
      if (!hasNode) return reject(new Error("Node.js unavailable"));
      const stamp = Date.now() + "_" + Math.floor(Math.random() * 99999);
      const psFile = path.join(os.tmpdir(), `ml_ps_${stamp}.ps1`);
      const outFile = path.join(os.tmpdir(), `ml_ps_out_${stamp}.txt`);
      const safeOut = outFile.replace(/'/g, "''");
      const wrapped = [
        "$ErrorActionPreference = 'Stop'",
        "$mlOutFile = '" + safeOut + "'",
        "function Write-MlOut([string]$v) { [System.IO.File]::WriteAllText($mlOutFile, $v, [System.Text.Encoding]::UTF8) }",
        scriptBody
      ].join("\r\n");
      try {
        // Write with UTF-8 BOM so PowerShell 5.1 reads Arabic string literals 100% accurately
        fs.writeFileSync(psFile, "\uFEFF" + wrapped, "utf8");
      } catch (eW) {
        return reject(eW);
      }
      cp.execFile("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", psFile], { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
        let result = "";
        try {
          if (fs.existsSync(outFile)) {
            result = fs.readFileSync(outFile, "utf8").replace(/^\uFEFF/, "").trim();
          }
        } catch (_) {}
        try { if (fs.existsSync(psFile)) fs.unlinkSync(psFile); } catch (_) {}
        try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch (_) {}
        if (!result && stdout) result = String(stdout || "").trim();
        if (err && !result) return reject(new Error(stderr || err.message));
        resolve(result);
      });
    });
  }

  let _lastProjDirSyncAt = 0;

  async function ensureFreshProjectDir() {
    const now = Date.now();
    if (now - _lastProjDirSyncAt < 2000 && lastProjectInfo && lastProjectInfo.projectDir) {
      return lastProjectInfo.projectDir;
    }
    try {
      const res = await evalPpro("MediaLabPPRO.getProjectInfo()");
      if (res && res.ok && res.data) {
        lastProjectInfo = res.data;
        _lastProjDirSyncAt = Date.now();
        return res.data.projectDir || "";
      }
    } catch (_) {}
    return (lastProjectInfo && lastProjectInfo.projectDir) || "";
  }

  function getAssetsDir(subFolder) {
    if (!hasNode) return "";
    const sub = subFolder ? String(subFolder).replace(/[<>:"/\\|?*]+/g, "").trim() : "";
    // v31: Save directly inside the active Premiere Pro project folder under "MediaLab AI Studio/<subFolder>"
    let rootDir = "";
    try {
      const projDir = lastProjectInfo && lastProjectInfo.projectDir ? String(lastProjectInfo.projectDir).trim() : "";
      if (projDir && fs.existsSync(projDir)) {
        rootDir = path.join(projDir, "MediaLab AI Studio");
      }
    } catch (_) {}

    if (!rootDir) {
      let base = os.homedir();
      if (!base) base = process.env.SystemDrive ? (process.env.SystemDrive + "\\") : os.tmpdir();
      rootDir = path.join(base, "MediaLab AI Studio");
    }

    const targetDir = sub ? path.join(rootDir, sub) : rootDir;
    try {
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      return targetDir;
    } catch (_) {
      const fb = sub ? path.join(os.tmpdir(), "MediaLab AI Studio", sub) : path.join(os.tmpdir(), "MediaLab AI Studio");
      try { if (!fs.existsSync(fb)) fs.mkdirSync(fb, { recursive: true }); } catch (_2) {}
      return fb;
    }
  }

  // -------------------------------------------------------------------------
  // FFmpeg Silence Detection
  // -------------------------------------------------------------------------
  function runFfmpegSilenceDetect(mediaPath, thresholdDb, minSilenceSec) {
    return new Promise((resolve, reject) => {
      if (!hasNode) return reject(new Error("Node.js unavailable in CEP."));
      const s = getSettings();
      const ffmpegBin = s.ffmpegPath || "ffmpeg";
      const args = [
        "-i", mediaPath,
        "-af", `silencedetect=noise=${thresholdDb}dB:d=${minSilenceSec}`,
        "-f", "null", "-"
      ];
      cp.execFile(ffmpegBin, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
        const log = (stderr || "") + "\n" + (stdout || "");
        const durMatch = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(log);
        let duration = 60;
        if (durMatch) {
          duration = Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
        }
        const silences = [];
        let curStart = null;
        const lines = log.split(/\r?\n/);
        for (const line of lines) {
          const mStart = /silence_start:\s*([\d.]+)/.exec(line);
          if (mStart) curStart = parseFloat(mStart[1]);
          const mEnd = /silence_end:\s*([\d.]+)/.exec(line);
          if (mEnd && curStart !== null) {
            silences.push({ start: curStart, end: parseFloat(mEnd[1]) });
            curStart = null;
          }
        }
        if (err && silences.length === 0 && !durMatch) {
          return reject(new Error("FFmpeg not found or failed. Install FFmpeg and set its path in Settings."));
        }
        resolve({ duration, silences });
      });
    });
  }

  let silenceView = [];   // {s,e: source secs, start,end: timeline secs, off: skipped by user}
  let waveformPeaks = null;

  function runFfmpegWaveform(mediaPath, buckets) {
    return new Promise((resolve, reject) => {
      if (!hasNode) return reject(new Error("Node.js unavailable in CEP."));
      const bin = getSettings().ffmpegPath || "ffmpeg";
      const proc = cp.spawn(bin, ["-v", "error", "-i", mediaPath, "-vn", "-ac", "1", "-ar", "4000", "-f", "s16le", "-"]);
      const chunks = [];
      let total = 0;
      proc.stdout.on("data", (d) => { chunks.push(d); total += d.length; });
      proc.on("error", reject);
      proc.on("close", () => {
        const buf = Buffer.concat(chunks, total);
        const n = Math.floor(buf.length / 2);
        if (!n) return reject(new Error("No audio stream"));
        const per = Math.max(1, Math.floor(n / buckets));
        const peaks = [];
        let maxPeak = 1;
        for (let b = 0; b < buckets; b++) {
          let m = 0;
          const from = b * per, to = Math.min(n, from + per);
          for (let i = from; i < to; i++) {
            const v = Math.abs(buf.readInt16LE(i * 2));
            if (v > m) m = v;
          }
          peaks.push(m);
          if (m > maxPeak) maxPeak = m;
        }
        resolve(peaks.map((p) => p / maxPeak));
      });
    });
  }

  function drawWaveformPreview(duration, silences, peaks) {
    const canvas = document.getElementById("waveformCanvas");
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, w, h);

    const bars = peaks && peaks.length ? peaks.length : 95;
    for (let i = 0; i < bars; i++) {
      const t = (i / bars) * duration;
      const seg = silences.find((x) => t >= x.s && t <= x.e);
      const amp = peaks ? Math.max(0.03, peaks[i]) : (0.28 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.43)) * 0.62);
      const bh = Math.max(3, amp * (h - 10));
      ctx.fillStyle = seg ? (seg.off ? "rgba(148,163,184,0.8)" : "rgba(222,56,49,0.9)") : "#38BDF8";
      ctx.fillRect(i * (w / bars) + 1, (h - bh) / 2, Math.max(2, (w / bars) - 2), bh);
    }
  }

  function refreshSilenceUi() {
    const active = silenceView.filter((x) => !x.off).length;
    document.getElementById("silenceCountBadge").textContent = `${active} cuts`;
    drawWaveformPreview(analyzedClipDuration, silenceView, waveformPeaks);
  }

  // -------------------------------------------------------------------------
  // Windows Clipboard Paste (Image / PNG / GIF / URL)
  // -------------------------------------------------------------------------
  async function grabClipboardImageFile(subFolder) {
    if (!hasNode) throw new Error("Node.js unavailable");
    await ensureFreshProjectDir();
    const assetsDir = getAssetsDir(subFolder || "Paste");
    const stamp = Date.now();
    const outBase = path.join(assetsDir, `paste_${stamp}`);
    const outPng = outBase + ".png";

    const psScript = [
      "Add-Type -AssemblyName System.Windows.Forms;",
      "Add-Type -AssemblyName System.Drawing;",
      "$out = '';",
      "if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {",
      "  $files = [System.Windows.Forms.Clipboard]::GetFileDropList();",
      "  if ($files.Count -gt 0) {",
      "    $src = $files[0];",
      "    $ext = [System.IO.Path]::GetExtension($src); if (-not $ext) { $ext = '.png'; }",
      `    $dst = '${outBase.replace(/'/g, "''")}' + $ext;`,
      "    Copy-Item -LiteralPath $src -Destination $dst -Force;",
      "    $out = 'READY:' + $dst;",
      "  }",
      "} elseif ([System.Windows.Forms.Clipboard]::ContainsImage()) {",
      "  $img = [System.Windows.Forms.Clipboard]::GetImage();",
      `  $img.Save('${outPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png);`,
      `  $out = 'READY:${outPng.replace(/'/g, "''")}';`,
      "} elseif ([System.Windows.Forms.Clipboard]::ContainsText()) {",
      "  $txt = [System.Windows.Forms.Clipboard]::GetText().Trim();",
      "  if ($txt -match '^https?://.+\.(png|jpg|jpeg|gif|webp)(\?.*)?$') { $out = 'URL:' + $txt; }",
      "}",
      "Write-MlOut $out;"
    ].join("\n");

    const line = await runPowerShellUtf8(psScript);
    if (!line) throw new Error("الكليب بورد فاضي — انسخ صورة أو Screenshot أولاً (Ctrl+C).");
    if (line.startsWith("READY:")) return line.slice(6).trim();
    if (line.startsWith("FILE:")) {
      const srcFile = line.slice(5).trim();
      const ext = path.extname(srcFile) || ".png";
      const dest = path.join(assetsDir, `paste_${stamp}${ext}`);
      if (srcFile.toLowerCase() !== dest.toLowerCase()) fs.copyFileSync(srcFile, dest);
      return dest;
    }
    if (line.startsWith("URL:")) {
      const url = line.slice(4).trim();
      const extMatch = /\.(png|jpg|jpeg|gif|webp)/i.exec(url);
      const ext = extMatch ? "." + extMatch[1].toLowerCase() : ".png";
      const finalFile = path.join(assetsDir, `paste_${stamp}${ext}`);
      await downloadFile(url, finalFile);
      return finalFile;
    }
    throw new Error("محتوى الكليب بورد ليس صورة صالحة.");
  }

  async function pasteClipboardToPremiere() {
    const finalFile = await grabClipboardImageFile("Paste");
    const trackEl = document.getElementById("numPasteTrack");
    const trackIdx = parseInt(trackEl ? trackEl.value : "1", 10);
    const res = await evalPpro(
      `MediaLabPPRO.importAndInsertMedia(${JSON.stringify(finalFile)}, ${trackIdx}, true, false)`
    );
    if (!res.ok) throw new Error(res.error);
    recentPastes.unshift({ path: finalFile, name: path.basename(finalFile) });
    renderRecentPastes();
    return res.data;
  }

  function renderRecentPastes() {
    const grid = document.getElementById("recentPastes");
    grid.innerHTML = "";
    recentPastes.slice(0, 6).forEach((item) => {
      const card = document.createElement("div");
      card.className = "media-item";
      card.innerHTML = `
        <img class="media-thumb" src="file:///${escapeHtml(item.path.replace(/\\/g, "/"))}" />
        <div class="media-meta">
          <div class="media-name">${escapeHtml(item.name)}</div>
          <button class="btn btn-soft">Insert Again</button>
        </div>
      `;
      card.querySelector("button").onclick = async () => {
        const trackIdx = parseInt(document.getElementById("numPasteTrack").value || "1", 10);
        const r = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(item.path)}, ${trackIdx}, true, false)`);
        toast(r.ok ? "Inserted on timeline!" : r.error, !r.ok);
      };
      grid.appendChild(card);
    });
  }

  function downloadFile(url, destPath) {
    return new Promise((resolve, reject) => {
      const mod = url.startsWith("https") ? https : http;
      const req = mod.get(url, { headers: { "User-Agent": "MediaLabAIStudio/1.40 (PremiereProExtension; https://medialab.local)" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return downloadFile(res.headers.location, destPath).then(resolve).catch(reject);
        }
        if (res.statusCode !== 200) return reject(new Error("Download HTTP " + res.statusCode));
        const file = fs.createWriteStream(destPath);
        res.pipe(file);
        file.on("finish", () => file.close(() => resolve(destPath)));
      });
      req.on("error", reject);
    });
  }

  // -------------------------------------------------------------------------
  // Embedded Local HTTP Bridge for MCP Server (Port 47890)
  // -------------------------------------------------------------------------
  async function executeBridgeAction(action, params, fromUi) {
    const autoApprove = document.getElementById("chkAutoApprove").checked;
    if (!autoApprove && !fromUi && action !== "get_timeline_info") {
      const allowed = window.confirm(`Allow AI/MCP to run "${action}" on Premiere Pro?`);
      if (!allowed) return { ok: false, error: "User denied action." };
    }

    switch (action) {
      case "get_timeline_info":
        return await refreshProjectInfo();
      case "duplicate_sequence":
        return await evalPpro(`MediaLabPPRO.duplicateSequence(${JSON.stringify(params.newName || "MediaLab_AI_Edit")})`);
      case "list_graphics":
        return { ok: true, data: MLGraphics.styles.map((x) => ({ id: x.id, kind: x.kind, index: x.index, name: x.name })) };
      case "add_graphic": {
        const kind = params.kind === "title" ? "title" : "lower";
        const idx = Math.max(1, Math.round(Number(params.style || 1)));
        const st = MLGraphics.styles.find((x) => x.kind === kind && x.index === idx);
        if (!st) return { ok: false, error: `No ${kind} style #${idx}` };
        const raw = { text: params.text || "", sub: params.subtitle || "" };
        if (params.font) raw.font = params.font;
        try {
          return await renderGraphicToTimeline(st.id, { raw, dur: params.durationSec, track: typeof params.trackIndex === "number" ? params.trackIndex : undefined });
        } catch (e) { return { ok: false, error: e.message }; }
      }
      case "add_transitions":
        return await evalPpro(
          `MediaLabPPRO.addTransitionsBetweenCuts(${JSON.stringify(String(params.transitions || "Cross Dissolve"))}, ${Number(params.durationSec || 0.5)}, ${typeof params.trackIndex === "number" ? params.trackIndex : -1}, ${!!params.audioCrossfade}, ${typeof params.coverageRatio === "number" ? params.coverageRatio : 1.0})`
        );
      case "auto_zoom_images":
        return await evalPpro(
          `MediaLabPPRO.autoZoomImages(${Number(params.zoomPct || 116)}, ${Number(params.driftPct != null ? params.driftPct : 3)}, ${typeof params.trackIndex === "number" ? params.trackIndex : -1}, ${params.randomMode !== false})`
        );
      case "remove_smart_zoom":
        return await evalPpro(
          `MediaLabPPRO.removeSmartZoomAtPlayhead(${typeof params.trackIndex === "number" ? params.trackIndex : -1})`
        );
      case "remove_all_auto_zoom":
        return await evalPpro(
          `MediaLabPPRO.removeAllAutoZoom(${typeof params.trackIndex === "number" ? params.trackIndex : -1})`
        );
      case "apply_effect":
        return await evalPpro(`MediaLabPPRO.applyEffectToSelected(${JSON.stringify(String(params.effectName || ""))})`);
      case "add_smart_zoom":
        if (params.useAdjustmentLayer) {
          return await evalPpro(
            `MediaLabPPRO.addAdjustmentLayerZoom(${Number(params.scale || 135)}, ${Number(params.posX || 0.5)}, ${Number(params.posY || 0.5)}, ${Number(params.durationSec || 2.5)}, ${JSON.stringify(params.easeType || "smooth")}, ${typeof params.trackIndex === "number" ? params.trackIndex : 0})`
          );
        }
        return await evalPpro(
          `MediaLabPPRO.addSmartZoom(${Number(params.scale || 135)}, ${Number(params.posX != null ? params.posX : 0.5)}, ${Number(params.posY != null ? params.posY : 0.5)}, ${Number(params.durationSec || 2.5)}, ${JSON.stringify(params.easeType || "smooth")}, ${typeof params.trackIndex === "number" ? params.trackIndex : -1}, ${typeof params.timeSec === "number" ? params.timeSec : -1})`
        );
      case "detect_and_cut_silences": {
        const clipRes = await evalPpro("MediaLabPPRO.getFirstMediaPathForSilence()");
        if (!clipRes.ok) return clipRes;
        const threshold = Number(params.thresholdDb || -38);
        const minDur = Number(params.minSilenceSec || 0.35);
        const pad = Number(params.paddingSec || 0.1);
        const det = await runFfmpegSilenceDetect(clipRes.data.mediaPath, threshold, minDur);
        const offset = clipRes.data.startSec - clipRes.data.inPointSec;
        const cutSegs = det.silences
          .map((s) => ({ start: s.start + pad + offset, end: s.end - pad + offset }))
          .filter((s) => s.end > s.start + 0.08);
        if (!cutSegs.length) return { ok: true, data: { cutsMade: 0, note: "No silences found." } };
        return await evalPpro(`MediaLabPPRO.cutSilences(${JSON.stringify(JSON.stringify(cutSegs))})`);
      }
      case "import_media":
        return await evalPpro(
          `MediaLabPPRO.importAndInsertMedia(${JSON.stringify(params.filePath)}, ${Number(params.trackIndex || 1)}, true, ${!!params.isAudioOnly})`
        );
      case "import_srt_captions": {
        if (!hasNode) return { ok: false, error: "Node.js required to write SRT." };
        const srtFile = path.join(getAssetsDir("SRT"), `captions_${Date.now()}.srt`);
        fs.writeFileSync(srtFile, String(params.srtContent || ""), "utf8");
        return await evalPpro(`MediaLabPPRO.importSrtCaptions(${JSON.stringify(srtFile)})`);
      }
      case "add_marker":
        return await evalPpro(
          `MediaLabPPRO.addMarker(${typeof params.timeSec === "number" ? params.timeSec : -1}, ${JSON.stringify(params.name || "AI Marker")}, ${JSON.stringify(params.comment || "")}, ${Number(params.colorIndex || 0)})`
        );
      case "apply_color_grade":
        return await evalPpro(
          `MediaLabPPRO.applyBasicColor(${numOrNull(params.exposure)}, ${numOrNull(params.contrast)}, ${numOrNull(params.saturation)}, ${numOrNull(params.temperature)})`
        );
      case "get_timeline_clips":
        return await evalPpro("MediaLabPPRO.getTimelineClips()");
      case "set_playhead":
        return await evalPpro(`MediaLabPPRO.setPlayhead(${Number(params.timeSec || 0)})`);
      case "set_track_state":
        return await evalPpro(
          `MediaLabPPRO.setTrackState(${JSON.stringify(String(params.kind || "video"))}, ${Number(params.trackIndex || 0)}, ${typeof params.locked === "boolean" ? params.locked : "null"}, ${typeof params.muted === "boolean" ? params.muted : "null"})`
        );
      case "move_clip":
        return await evalPpro(
          `MediaLabPPRO.moveClip(${JSON.stringify(String(params.kind || "video"))}, ${Number(params.fromTrackIndex || 0)}, ${Number(params.clipIndex || 0)}, ${typeof params.toTrackIndex === "number" ? params.toTrackIndex : Number(params.fromTrackIndex || 0)}, ${typeof params.newStartSec === "number" ? params.newStartSec : -1})`
        );
      case "flatten_video_tracks":
        return await evalPpro(
          `MediaLabPPRO.flattenVideoTracks(${typeof params.targetTrackIndex === "number" ? params.targetTrackIndex : 0}, ${JSON.stringify(String(params.sourceTracksCsv || ""))}, ${params.skipOverlaps !== false})`
        );
      case "delete_clips":
        return await evalPpro(
          `MediaLabPPRO.deleteClips(${JSON.stringify(JSON.stringify(params.targets || []))}, ${!!params.ripple})`
        );
      case "razor_cut":
        return await evalPpro(
          `MediaLabPPRO.razorCut(${JSON.stringify(JSON.stringify(params.times || []))}, ${typeof params.trackIndex === "number" ? params.trackIndex : -1})`
        );
      case "trim_clip":
        return await evalPpro(
          `MediaLabPPRO.trimClip(${JSON.stringify(String(params.kind || "video"))}, ${Number(params.trackIndex || 0)}, ${Number(params.clipIndex || 0)}, ${typeof params.newStartSec === "number" ? params.newStartSec : -1}, ${typeof params.newEndSec === "number" ? params.newEndSec : -1})`
        );
      case "close_gaps":
        return await evalPpro(`MediaLabPPRO.closeGaps(${typeof params.trackIndex === "number" ? params.trackIndex : 0})`);
      case "cut_time_ranges": {
        const ranges = Array.isArray(params.ranges) ? params.ranges.filter((r) => r && Number(r.end) > Number(r.start) + 0.05) : [];
        if (!ranges.length) return { ok: false, error: "Provide at least one {start, end} range in seconds." };
        return await evalPpro(`MediaLabPPRO.cutSilences(${JSON.stringify(JSON.stringify(ranges))})`);
      }
      case "set_clip_volume":
        return await evalPpro(
          `MediaLabPPRO.setClipVolume(${typeof params.trackIndex === "number" ? params.trackIndex : -1}, ${typeof params.clipIndex === "number" ? params.clipIndex : -1}, ${Number(params.gainDb || 0)})`
        );
      case "set_clip_enabled":
        return await evalPpro(
          `MediaLabPPRO.setClipEnabled(${JSON.stringify(String(params.kind || "video"))}, ${Number(params.trackIndex || 0)}, ${Number(params.clipIndex || 0)}, ${!!params.disabled})`
        );
      case "capture_timeline_frame": {
        if (!hasNode || !cp) return { ok: false, error: "FFmpeg frame capture requires Premiere CEP Node runtime." };
        const tSec = typeof params.timeSec === "number" ? params.timeSec : -1;
        const mRes = await evalPpro(`MediaLabPPRO.getMediaAtTime(${tSec}, "video")`);
        if (!mRes.ok) return mRes;
        const bin = getSettings().ffmpegPath || "ffmpeg";
        const width = Math.min(1280, Math.max(320, Number(params.width || 960)));
        const args = mRes.data.isStill
          ? ["-y", "-i", mRes.data.mediaPath, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"]
          : ["-y", "-ss", String(mRes.data.sourceSec), "-i", mRes.data.mediaPath, "-frames:v", "1", "-vf", `scale=${width}:-2`, "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"];
        try {
          const jpgBuf = await new Promise((resolve, reject) => {
            const p = cp.spawn(bin, args);
            const chunks = [];
            let err = "";
            p.stdout.on("data", (d) => chunks.push(d));
            p.stderr.on("data", (d) => (err += d.toString("utf8")));
            p.on("error", (e) => reject(e));
            p.on("close", (code) => code === 0 && chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error(err.slice(-260) || "FFmpeg frame grab failed")));
          });
          return {
            ok: true,
            data: {
              clipName: mRes.data.name,
              trackIndex: mRes.data.trackIndex,
              timelineSec: mRes.data.timelineSec,
              sourceSec: mRes.data.sourceSec,
              mimeType: "image/jpeg",
              imageBase64: jpgBuf.toString("base64")
            }
          };
        } catch (e) {
          return { ok: false, error: "Frame capture failed: " + e.message };
        }
      }
      case "capture_storyboard_frames": {
        if (!hasNode || !cp) return { ok: false, error: "FFmpeg requires Premiere CEP Node runtime." };
        const start = Math.max(0, Number(params.startSec || 0));
        const infoRes = await refreshProjectInfo();
        const maxDur = (infoRes && infoRes.ok && infoRes.data && infoRes.data.durationSec) ? infoRes.data.durationSec : (start + 30);
        const end = (typeof params.endSec === "number" && params.endSec > start) ? Math.min(params.endSec, maxDur) : Math.min(maxDur, start + 30);
        const count = Math.min(6, Math.max(2, Number(params.count || 4)));
        const frames = [];
        for (let i = 0; i < count; i++) {
          const t = count === 1 ? start : start + ((end - start) * i) / (count - 1);
          const fr = await executeBridgeAction("capture_timeline_frame", { timeSec: t, width: 640 }, true);
          if (fr && fr.ok) frames.push(fr.data);
        }
        if (!frames.length) return { ok: false, error: "No video frames could be captured in the requested range." };
        return { ok: true, data: { count: frames.length, frames } };
      }
      case "transcribe_timeline_audio": {
        if (!hasNode || !cp) return { ok: false, error: "Audio transcription requires Premiere CEP Node runtime." };
        const tSec = typeof params.timeSec === "number" ? params.timeSec : -1;
        let aRes = await evalPpro(`MediaLabPPRO.getMediaAtTime(${tSec}, "audio")`);
        if (!aRes.ok) aRes = await evalPpro("MediaLabPPRO.getFirstMediaPathForSilence()");
        if (!aRes.ok) return aRes;
        const mediaPath = aRes.data.mediaPath;
        const offsetSec = (Number(aRes.data.startSec) || 0) - (Number(aRes.data.inPointSec) || 0);
        const lang = String(params.language || "ar");
        const ffBin = getSettings().ffmpegPath || "ffmpeg";
        const groqKeys = parseKeyPoolV33(getSettings().keyGroq);

        if (groqKeys.length && typeof FormData !== "undefined" && typeof Blob !== "undefined") {
          const tmpMp3 = path.join(os.tmpdir(), `ml_mcp_aud_${Date.now()}.mp3`);
          try {
            await new Promise((resolve, reject) => {
              cp.execFile(ffBin, ["-y", "-i", mediaPath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", tmpMp3], (err) => err ? reject(err) : resolve());
            });
            const mp3Buf = fs.readFileSync(tmpMp3);
            const sttModels = ["whisper-large-v3-turbo", "whisper-large-v3"];
            for (let mi = 0; mi < sttModels.length; mi++) {
              for (let ki = 0; ki < groqKeys.length; ki++) {
                const form = new FormData();
                form.append("file", new Blob([mp3Buf], { type: "audio/mpeg" }), "voice.mp3");
                form.append("model", sttModels[mi]);
                form.append("response_format", "verbose_json");
                form.append("timestamp_granularities[]", "word");
                form.append("timestamp_granularities[]", "segment");
                if (lang && lang !== "auto") form.append("language", lang);
                const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${groqKeys[ki]}` },
                  body: form
                });
                if (resp.ok) {
                  const j = await resp.json();
                  const segs = (j.segments || []).map((s) => ({
                    startSec: Math.round((Number(s.start) + offsetSec) * 100) / 100,
                    endSec: Math.round((Number(s.end) + offsetSec) * 100) / 100,
                    text: String(s.text || "").trim()
                  }));
                  const words = (j.words || []).map((w) => ({
                    startSec: Math.round((Number(w.start) + offsetSec) * 100) / 100,
                    endSec: Math.round((Number(w.end) + offsetSec) * 100) / 100,
                    word: String(w.word || "").trim()
                  }));
                  return { ok: true, data: { engine: `groq-whisper (${sttModels[mi]})`, clipName: aRes.data.name || path.basename(mediaPath), text: j.text || "", segments: segs, words } };
                }
              }
            }
          } catch (_) {
          } finally {
            try { if (fs.existsSync(tmpMp3)) fs.unlinkSync(tmpMp3); } catch (_) {}
          }
        }

        const mcpDir = getMcpServerDir();
        const scriptPath = path.join(mcpDir, "whisper-transcribe.mjs");
        if (!fs.existsSync(scriptPath)) return { ok: false, error: "whisper-transcribe.mjs not found." };
        try {
          const rawSrt = await new Promise((resolve, reject) => {
            const p = cp.spawn(resolveBundledNodeBin(), [scriptPath, mediaPath, lang, ffBin], { cwd: mcpDir });
            let out = "", err = "";
            p.stdout.on("data", (d) => (out += d.toString("utf8")));
            p.stderr.on("data", (d) => (err += d.toString("utf8")));
            p.on("error", reject);
            p.on("close", (code) => code === 0 ? resolve(out) : reject(new Error(err.slice(-300) || "Whisper failed")));
          });
          const cues = parseSrtCuesLocal(rawSrt).map((c) => ({
            startSec: Math.round((c.start + offsetSec) * 100) / 100,
            endSec: Math.round((c.end + offsetSec) * 100) / 100,
            text: c.text
          }));
          return { ok: true, data: { engine: "whisper-tiny-local", clipName: aRes.data.name || path.basename(mediaPath), segments: cues, text: cues.map((c) => c.text).join(" ") } };
        } catch (e) {
          return { ok: false, error: "Audio transcription failed: " + e.message };
        }
      }
      default:
        return { ok: false, error: "Unknown action: " + action };
    }
  }

  function startLocalBridgeServer() {
    if (!hasNode || !http) {
      document.getElementById("bridgeStatusText").textContent = "Preview Mode";
      document.getElementById("bridgeStatus").classList.remove("online");
      return;
    }
    const bridgeToken = getBridgeToken();
    const tokenBuf = Buffer.from(bridgeToken);
    const isAuthorized = (req) => {
      // Browsers always attach Origin on cross-site requests -> reject them (blocks malicious web pages).
      if (req.headers.origin) return false;
      const given = Buffer.from(String(req.headers["x-medialab-token"] || ""));
      return given.length === tokenBuf.length && crypto.timingSafeEqual(given, tokenBuf);
    };
    const server = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET" && req.url === "/health") {
        res.end(JSON.stringify({ ok: true, app: "MediaLab AI Studio", port: BRIDGE_PORT }));
        return;
      }
      if (req.method === "POST" && req.url === "/api/execute") {
        if (!isAuthorized(req)) {
          res.statusCode = 401;
          res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
          return;
        }
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) req.destroy();
        });
        req.on("end", async () => {
          try {
            const payload = JSON.parse(body || "{}");
            const result = await executeBridgeAction(payload.action, payload.params || {});
            res.end(JSON.stringify(result));
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, error: e.message }));
          }
        });
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ ok: false, error: "Not found" }));
    });

    server.on("error", (err) => {
      document.getElementById("bridgeStatusText").textContent = "Port Busy";
      document.getElementById("bridgeStatus").classList.remove("online");
      console.error("Bridge error:", err);
    });

    server.listen(BRIDGE_PORT, "127.0.0.1", () => {
      document.getElementById("bridgeStatusText").textContent = `MCP :${BRIDGE_PORT}`;
      document.getElementById("bridgeStatus").classList.add("online");
    });
  }

  // -------------------------------------------------------------------------
  // BYOK Direct AI Chat (Gemini / OpenAI / DeepSeek / OpenRouter)
  // -------------------------------------------------------------------------
  async function handleChatSend() {
    const input = document.getElementById("chatInput");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    appendChat("user", text);

    const s = getSettings();
    const provider = document.getElementById("aiProviderSelect").value;
    const providerKeyMap = {
      gemini: s.keyGemini,
      groq: s.keyGroq,
      deepseek: s.keyDeepSeek || s.keyOtherAi,
      openai: s.keyOpenAI || s.keyOtherAi,
      openrouter: s.keyOtherAi
    };
    const apiKey = providerKeyMap[provider] || "";
    if (!apiKey && !s.keyGemini && !s.keyGroq && !s.keyDeepSeek && !s.keyOpenAI && !s.keyOtherAi) {
      appendChat("ai", "أضف مفتاح API في الإعدادات (⚙) أولاً.");
      return;
    }

    const proj = await refreshProjectInfo();
    const systemPrompt =
      'You are MediaLab AI Editor controlling Adobe Premiere Pro 2024. ' +
      'Respond ONLY with a JSON object: {"reply":"short message","actions":[{"action":"duplicate_sequence|detect_and_cut_silences|add_smart_zoom|add_transitions|auto_zoom_images|apply_effect|add_marker|apply_color_grade|import_srt_captions|add_graphic","params":{}}]}. ' +
      'For add_smart_zoom you can set useAdjustmentLayer:true. ' +
      'Current project info: ' + JSON.stringify(proj.data || {});

    try {
      let rawText = "";
      if (provider === "gemini") {
        const gRes = await callGeminiWithFailover(
          systemPrompt + "\n\nUser request: " + text,
          apiKey,
          null,
          { responseMimeType: "application/json" }
        );
        rawText = gRes.text || "";
      } else {
        const pRes = await callOpenAiCompatibleProviderV34(provider, apiKey, systemPrompt, text);
        if (!pRes.ok) throw new Error(pRes.error || `${provider} request failed`);
        rawText = pRes.text || "";
      }

      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/, "").trim();
      const plan = JSON.parse(cleaned);
      if (plan.reply) appendChat("ai", plan.reply);
      for (const act of plan.actions || []) {
        const res = await executeBridgeAction(act.action, act.params || {}, true);
        appendChat("ai", res.ok ? `✓ ${act.action}: Done` : `✕ ${act.action}: ${res.error}`);
      }
    } catch (e) {
      appendChat("ai", "Error: " + e.message);
    }
  }

  function appendChat(role, text) {
    const log = document.getElementById("chatLog");
    const div = document.createElement("div");
    div.className = "chat-msg " + role;
    div.textContent = text;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  // -------------------------------------------------------------------------
  // Stock Media Search (Pexels / GIPHY / Freesound)
  // -------------------------------------------------------------------------
  const AR_STOCK_DICT = {
    "حرب": "war battle", "جيش": "army soldiers", "جندي": "soldier", "معركة": "battlefield",
    "صحراء": "desert sand", "تاريخ": "history ancient", "قديم": "vintage ancient", "حضارة": "civilization monument",
    "ملك": "king crown", "قصر": "palace castle", "قلعة": "fortress castle", "متحف": "museum",
    "فلوس": "money cash", "مال": "money finance", "ذهب": "gold coins", "كنز": "treasure gold",
    "بنك": "bank finance", "اقتصاد": "economy stock market", "دولار": "dollar money",
    "مدينة": "city skyline", "شارع": "street city", "مبنى": "building architecture", "قرية": "village",
    "بحر": "ocean sea", "محيط": "ocean waves", "نهر": "river nature", "جبل": "mountain",
    "سماء": "sky clouds", "ليل": "night stars", "فضاء": "space galaxy", "كوكب": "planet earth",
    "نار": "fire flames", "انفجار": "explosion", "دخان": "smoke", "مطر": "rain storm",
    "شخص": "person portrait", "رجل": "man", "امرأة": "woman", "ناس": "people crowd",
    "عمل": "office work", "اجتماع": "business meeting", "كمبيوتر": "computer laptop", "تكنولوجيا": "technology futuristic",
    "ذكاء اصطناعي": "artificial intelligence", "روبوت": "robot", "برمجة": "coding programming",
    "سيارة": "car driving", "طائرة": "airplane flying", "سفينة": "ship ocean", "قطار": "train",
    "كتاب": "book reading", "مكتبة": "library books", "خريطة": "world map", "ورق": "paper document",
    "ساعة": "clock time", "وقت": "time hourglass", "نجاح": "success celebration", "فوز": "trophy win",
    "سعيد": "happy smile", "حزين": "sad", "مفاجأة": "shocked surprised", "ضحك": "laughing",
    "تصفيق": "applause clapping", "أخبار": "news broadcast", "كاميرا": "camera filming", "ميكروفون": "microphone podcast",
    "موسيقى": "music", "صوت": "sound wave", "ضربة": "whoosh impact", "انتقال": "whoosh transition",
    "نقرة": "click button", "جرس": "bell notification", "تنبيه": "alert chime", "خطأ": "error buzzer",
    "فيديو": "video", "غابة": "forest trees", "طبيعة": "nature landscape", "حيوان": "wildlife animal",
    "أسد": "lion", "صقر": "eagle", "حصان": "horse", "مصر": "egypt pyramids", "القاهرة": "cairo egypt"
  };

  function normalizeArKey(str) {
    return String(str || "")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .trim();
  }

  async function fetchJsonCrossPlatform(url, timeoutMs) {
    const ms = timeoutMs || 4500;
    try {
      const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      const tmr = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
      const resp = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
      if (tmr) clearTimeout(tmr);
      if (resp && resp.ok) return await resp.json();
    } catch (_) {}

    // Fallback via Node.js https inside Premiere CEP (bypasses browser CORS/CSP completely)
    if (hasNode && typeof require === "function") {
      try {
        const httpsMod = require("https");
        return await new Promise((resolve, reject) => {
          const req = httpsMod.get(url, {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
            timeout: ms
          }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              res.resume();
              fetchJsonCrossPlatform(res.headers.location, ms).then(resolve).catch(reject);
              return;
            }
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => { body += chunk; });
            res.on("end", () => {
              try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
            });
          });
          req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
          req.on("error", reject);
        });
      } catch (_) {}
    }
    return null;
  }

  async function translateStockQueryToEn(rawQ, geminiKey) {
    if (!/[\u0600-\u06FF]/.test(rawQ)) return rawQ;
    const clean = rawQ.replace(/[\u064B-\u065F\u0670\u0640]/g, "").trim();
    const normClean = normalizeArKey(clean);

    // 1. Instant offline dictionary if exact match (raw or normalized)
    if (AR_STOCK_DICT[clean]) return AR_STOCK_DICT[clean];
    for (const k in AR_STOCK_DICT) {
      if (Object.prototype.hasOwnProperty.call(AR_STOCK_DICT, k) && normalizeArKey(k) === normClean) {
        return AR_STOCK_DICT[k];
      }
    }

    // 2. Google Translate GTX endpoint (fetch + Node https fallback — works for ANY Arabic phrase)
    try {
      const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
      const gData = await fetchJsonCrossPlatform(gUrl, 4500);
      const gEn = Array.isArray(gData && gData[0])
        ? gData[0].map((seg) => (Array.isArray(seg) ? seg[0] : "")).join(" ").trim()
        : "";
      if (gEn && !/[\u0600-\u06FF]/.test(gEn)) {
        return gEn.replace(/[^a-zA-Z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
      }
    } catch (_) {}

    // 3. MyMemory API fallback (fetch + Node https fallback)
    try {
      const mData = await fetchJsonCrossPlatform(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=ar|en`, 4500);
      const mEn = String(mData?.responseData?.translatedText || "").trim();
      if (mEn && !/[\u0600-\u06FF]/.test(mEn) && mEn.toUpperCase().indexOf("MYMEMORY") === -1) {
        return mEn.replace(/[^a-zA-Z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
      }
    } catch (_) {}

    // 4. Gemini API fallback (if key provided)
    if (geminiKey) {
      try {
        const gRes = await callGeminiWithFailover(
          `Translate this media stock search query to 2-4 concise English search keywords only (no quotes, no explanation): ${clean}`,
          geminiKey
        );
        const en = (gRes.text || "").replace(/["'\n]/g, " ").trim();
        if (en && !/[\u0600-\u06FF]/.test(en)) return en;
      } catch (_) {}
    }

    // 5. Word-by-word offline dictionary fallback (with Arabic normalization)
    const normDict = {};
    for (const k in AR_STOCK_DICT) {
      if (Object.prototype.hasOwnProperty.call(AR_STOCK_DICT, k)) {
        normDict[normalizeArKey(k)] = AR_STOCK_DICT[k];
      }
    }
    const words = clean.split(/\s+/).map((w) => {
      const nw = normalizeArKey(w);
      return AR_STOCK_DICT[w] || normDict[nw] || normDict[nw.replace(/^ال/, "")] || "";
    }).filter(Boolean);
    if (words.length) return words.join(" ");
    return clean;
  }
  let stockPage = 1;
  async function searchStock(append) {
    const isAppend = (append === true);
    if (!isAppend) stockPage = 1; else stockPage++;
    const type = document.getElementById("selStockType").value;
    const rawQ = document.getElementById("stockQuery").value.trim();
    if (!rawQ) return toast("اكتب كلمة البحث أولاً", true);
    const s = getSettings();
    const grid = document.getElementById("stockResults");
    if (!isAppend) grid.innerHTML = '<div class="ml-muted">جاري البحث...</div>';
    const q = await translateStockQueryToEn(rawQ, s.keyGemini);
    if (!isAppend && q !== rawQ) {
      toast(`🔍 تم ترجمة البحث إلى: "${q}"`);
    }

    try {
      let items = [];
      if (type === "archive_videos") {
        // v41: Internet Archive Documentary & Stock Footage (MP4) — ZERO API key!
        const archUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${q}) AND mediatype:(movies)`)}&fl[]=identifier&fl[]=title&sort[]=downloads+desc&rows=24&page=${stockPage}&output=json`;
        const resp = await fetch(archUrl);
        const data = await resp.json().catch(() => ({}));
        const docs = (data && data.response && Array.isArray(data.response.docs)) ? data.response.docs : [];
        items = docs.map((d) => {
          const id = d.identifier;
          return {
            title: String(d.title || id).slice(0, 60),
            thumb: `https://archive.org/services/img/${encodeURIComponent(id)}`,
            downloadUrl: "",
            resolveDownloadUrl: async () => {
              const mr = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}/files`);
              const md = await mr.json().catch(() => ({}));
              const files = Array.isArray(md.result) ? md.result : [];
              const mp4s = files.filter((f) => f && f.name && /\.mp4$/i.test(f.name) && !/\.ia\.mp4$/i.test(f.name));
              const pool = mp4s.length ? mp4s : files.filter((f) => f && f.name && /\.mp4$/i.test(f.name));
              if (!pool.length) throw new Error("لم يتم العثور على ملف MP4 مباشر لهذا الفيديو.");
              pool.sort((a, b) => (Number(a.size) || 9e12) - (Number(b.size) || 9e12));
              const chosen = pool.find((f) => Number(f.size) >= 500000) || pool[0];
              return {
                url: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(chosen.name)}`,
                ext: ".mp4"
              };
            },
            ext: ".mp4",
            isAudio: false
          };
        });
      } else if (type === "wiki_videos") {
        // v41: Wikimedia Commons Real Documentary Videos — ZERO API key!
        const offset = (stockPage - 1) * 24;
        const resp = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + " filetype:video")}&gsrlimit=24&gsroffset=${offset}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=480&format=json&origin=*`);
        const data = await resp.json().catch(() => ({}));
        const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
        items = pages.map((pg) => {
          const ii = Array.isArray(pg.imageinfo) ? pg.imageinfo[0] : null;
          if (!ii || !ii.url) return null;
          const low = ii.url.toLowerCase();
          const ext = low.endsWith(".mp4") ? ".mp4" : (low.endsWith(".ogv") ? ".ogv" : ".webm");
          return {
            title: String(pg.title || "Wikimedia Video").replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, "").slice(0, 60),
            thumb: ii.thumburl || "",
            downloadUrl: ii.url,
            ext,
            isAudio: false
          };
        }).filter(Boolean);
      } else if (type === "nasa_videos") {
        // v41: NASA Official HD/4K Public Domain Footage — ZERO API key!
        const resp = await fetch(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=video&page=${stockPage}&page_size=24`);
        const data = await resp.json().catch(() => ({}));
        const col = (data && data.collection && Array.isArray(data.collection.items)) ? data.collection.items : [];
        items = col.map((it) => {
          const meta = (Array.isArray(it.data) && it.data[0]) ? it.data[0] : {};
          const thumbObj = (Array.isArray(it.links)) ? it.links.find((l) => l && l.href && /image/i.test(l.render || "")) || it.links[0] : null;
          const manifestUrl = it.href;
          if (!manifestUrl) return null;
          return {
            title: String(meta.title || "NASA Footage").slice(0, 60),
            thumb: thumbObj ? thumbObj.href : "",
            downloadUrl: "",
            resolveDownloadUrl: async () => {
              const mr = await fetch(manifestUrl);
              const urls = await mr.json().catch(() => []);
              const mp4s = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === "string" && /\.mp4$/i.test(u));
              if (!mp4s.length) throw new Error("لم يتم العثور على رابط MP4 لهذا الفيديو في NASA.");
              const chosen = mp4s.find((u) => /~medium\.mp4$/i.test(u)) || mp4s.find((u) => /~small\.mp4$/i.test(u)) || mp4s.find((u) => /~orig\.mp4$/i.test(u)) || mp4s[0];
              return { url: chosen.replace(/^http:\/\//i, "https://"), ext: ".mp4" };
            },
            ext: ".mp4",
            isAudio: false
          };
        }).filter(Boolean);
      } else if (type === "wiki_photos") {
        // v40: Direct real photos from Wikipedia (AR + EN) & Wikimedia Commons — ZERO API key needed!
        const offset = (stockPage - 1) * 20;
        const isAr = /[\u0600-\u06FF]/.test(rawQ);
        const queries = [];
        if (stockPage === 1) {
          if (isAr) {
            queries.push(
              fetch(`https://ar.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(rawQ)}&gsrlimit=12&prop=pageimages&piprop=original|thumbnail&pithumbsize=480&format=json&origin=*`)
                .then((r) => r.json()).catch(() => ({}))
            );
          }
          queries.push(
            fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=12&prop=pageimages&piprop=original|thumbnail&pithumbsize=480&format=json&origin=*`)
              .then((r) => r.json()).catch(() => ({}))
          );
        }
        queries.push(
          fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&gsrlimit=24&gsroffset=${offset}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=480&format=json&origin=*`)
            .then((r) => r.json()).catch(() => ({}))
        );
        const results = await Promise.all(queries);
        const seenUrls = new Set();
        const addWikiItem = (title, thumb, fullUrl, mime) => {
          if (!fullUrl || seenUrls.has(fullUrl)) return;
          const low = fullUrl.toLowerCase();
          if (low.endsWith(".svg") || low.endsWith(".pdf") || low.endsWith(".tif") || low.endsWith(".tiff") || low.endsWith(".ogv") || low.endsWith(".webm")) return;
          if (mime && !/^image\/(jpeg|jpg|png|webp)/i.test(mime)) return;
          seenUrls.add(fullUrl);
          const ext = low.endsWith(".png") ? ".png" : (low.endsWith(".webp") ? ".webp" : ".jpg");
          items.push({
            title: String(title || "Wikipedia Photo").replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, ""),
            thumb: thumb || fullUrl,
            downloadUrl: fullUrl,
            ext,
            isAudio: false
          });
        };
        results.forEach((data) => {
          const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
          pages.forEach((pg) => {
            if (pg.original && pg.original.source) {
              const w = Number(pg.original.width) || 0;
              if (!w || w >= 260) {
                addWikiItem(pg.title, (pg.thumbnail && pg.thumbnail.source) || pg.original.source, pg.original.source, "");
              }
            }
            if (Array.isArray(pg.imageinfo) && pg.imageinfo[0]) {
              const ii = pg.imageinfo[0];
              if ((Number(ii.width) || 0) >= 300) {
                addWikiItem(pg.title, ii.thumburl || ii.url, ii.url, ii.mime || "");
              }
            }
          });
        });
      } else if (type === "openverse_photos") {
        // v40: Openverse (Flickr + Wikimedia + Museums real photography) — ZERO API key needed!
        const resp = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=24&page=${stockPage}`);
        const data = await resp.json().catch(() => ({}));
        items = (data.results || []).map((img) => {
          const u = img.url || "";
          const low = u.toLowerCase();
          const ext = low.endsWith(".png") ? ".png" : (low.endsWith(".webp") ? ".webp" : ".jpg");
          return {
            title: img.title || `Photo (${img.source || "Openverse"})`,
            thumb: img.thumbnail || u,
            downloadUrl: u,
            ext,
            isAudio: false
          };
        }).filter((it) => it.downloadUrl && !it.downloadUrl.toLowerCase().endsWith(".svg"));
      } else if (type === "videos" || type === "photos") {
        if (!s.keyPexels) throw new Error("Add your free Pexels API key in Settings.");
        const url = type === "videos"
          ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=24&page=${stockPage}`
          : `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=24&page=${stockPage}`;
        const resp = await fetch(url, { headers: { Authorization: s.keyPexels } });
        const data = await resp.json();
        if (type === "videos") {
          const pickPexelsMax720 = (files) => {
            const mp4s = (files || []).filter((f) => f && f.link && (!f.file_type || /mp4/i.test(f.file_type)));
            const list = mp4s.length ? mp4s : (files || []).filter((f) => f && f.link);
            if (!list.length) return { link: "", label: "" };
            const score = (f) => {
              const w = Number(f.width) || 0;
              const h = Number(f.height) || 0;
              return (w && h) ? Math.min(w, h) : (h || w || 9999);
            };
            const underOr720 = list.filter((f) => score(f) <= 720).sort((a, b) => score(b) - score(a));
            const chosen = underOr720.length ? underOr720[0] : list.slice().sort((a, b) => score(a) - score(b))[0];
            const res = score(chosen);
            return { link: chosen.link, label: (res && res < 9999) ? `${res}p` : (chosen.quality || "") };
          };
          items = (data.videos || []).map((v) => {
            const picked = pickPexelsMax720(v.video_files);
            return {
              title: `Video #${v.id} (${v.duration}s${picked.label ? " · " + picked.label : ""})`,
              thumb: v.image,
              downloadUrl: picked.link,
              ext: ".mp4",
              isAudio: false
            };
          }).filter((it) => it.downloadUrl);
        } else {
          items = (data.photos || []).map((p) => ({
            title: p.alt || `Photo #${p.id}`,
            thumb: p.src.medium,
            downloadUrl: p.src.large2x || p.src.original,
            ext: ".jpg",
            isAudio: false
          }));
        }
      } else if (type === "pix_photos" || type === "pix_videos") {
        if (!s.keyPixabay) throw new Error("Add your free Pixabay API key in Settings.");
        const key = encodeURIComponent(s.keyPixabay);
        if (type === "pix_photos") {
          const resp = await fetch(`https://pixabay.com/api/?key=${key}&q=${encodeURIComponent(q)}&per_page=24&image_type=photo`);
          const data = await resp.json();
          items = (data.hits || []).map((h) => ({
            title: h.tags || `Photo #${h.id}`, thumb: h.previewURL, downloadUrl: h.largeImageURL, ext: ".jpg", isAudio: false
          }));
        } else {
          const resp = await fetch(`https://pixabay.com/api/videos/?key=${key}&q=${encodeURIComponent(q)}&per_page=24&page=${stockPage}`);
          const data = await resp.json();
          const pickPixabayMax720 = (vids) => {
            const candidates = ["large", "medium", "small", "tiny"]
              .map((k) => vids && vids[k] ? Object.assign({ tier: k }, vids[k]) : null)
              .filter((f) => f && f.url);
            if (!candidates.length) return { url: "", thumbnail: "", label: "" };
            const score = (f) => {
              const w = Number(f.width) || 0;
              const h = Number(f.height) || 0;
              if (w && h) return Math.min(w, h);
              if (f.tier === "tiny") return 360;
              if (f.tier === "small") return 540;
              if (f.tier === "medium") return 720;
              return 1080;
            };
            const underOr720 = candidates.filter((f) => score(f) <= 720).sort((a, b) => score(b) - score(a));
            const chosen = underOr720.length ? underOr720[0] : candidates.slice().sort((a, b) => score(a) - score(b))[0];
            return { url: chosen.url, thumbnail: chosen.thumbnail || "", label: `${score(chosen)}p` };
          };
          items = (data.hits || []).map((h) => {
            const vf = pickPixabayMax720(h.videos);
            return {
              title: `${h.tags || `Video #${h.id}`} · ${vf.label}`,
              thumb: vf.thumbnail,
              downloadUrl: vf.url,
              ext: ".mp4",
              isAudio: false
            };
          }).filter((it) => it.downloadUrl);
        }
      } else if (type === "gifs") {
        if (!s.keyGiphy) throw new Error("Add your free GIPHY API key in Settings.");
        const resp = await fetch(`https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(s.keyGiphy)}&q=${encodeURIComponent(q)}&limit=24`);
        const data = await resp.json();
        items = (data.data || []).map((g) => ({
          title: g.title || "GIF",
          thumb: g.images.fixed_width_small.url,
          downloadUrl: g.images.original.url,
          ext: ".gif",
          isAudio: false
        }));
      } else if (type === "sfx") {
        if (!s.keyFreesound) throw new Error("Add your free Freesound API key in Settings.");
        const resp = await fetch(`https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(q)}&fields=id,name,previews&page_size=24&page=${stockPage}&token=${encodeURIComponent(s.keyFreesound)}`);
        const data = await resp.json();
        items = (data.results || []).map((r) => ({
          title: r.name,
          thumb: "",
          downloadUrl: r.previews["preview-hq-mp3"],
          ext: ".mp3",
          isAudio: true
        }));
      }

      const oldMore = grid.querySelector(".btn-load-more-wrap");
      if (oldMore) oldMore.remove();
      if (!isAppend) grid.innerHTML = "";
      if (!items.length) {
        if (!isAppend) grid.innerHTML = '<div class="ml-muted">لم يتم العثور على نتائج — جرّب كلمة أقصر أو بالإنجليزي.</div>';
        else toast("No more results.");
        return;
      }
      items.forEach((it) => {
        const card = document.createElement("div");
        card.className = "media-item";
        let localPath = "";
        card.innerHTML = `
          ${it.thumb ? `<img class="media-thumb" src="${escapeHtml(it.thumb)}" draggable="false" />` : `<div class="media-thumb" style="display:flex;align-items:center;justify-content:center;color:#38BDF8;font-weight:700;">🔊 SFX</div>`}
          <div class="media-meta">
            <div class="media-name">${escapeHtml(it.title)}</div>
            <div class="stock-actions" style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-top:4px;">
              <button class="btn btn-primary btn-dl" style="flex:1;padding:4px 6px;font-size:11px;">⬇ Download</button>
              <button class="btn btn-add" style="display:none;flex:1;padding:4px 6px;font-size:11px;">+ Timeline</button>
              <button class="btn btn-dir" title="Show in Explorer" style="display:none;padding:4px 6px;font-size:11px;">📂</button>
            </div>
            <div class="drag-badge" style="display:none;margin-top:4px;font-size:10px;font-weight:700;color:#16A34A;cursor:grab;">✋ Drag card to Timeline / اسحب للتايم لاين</div>
          </div>
        `;
        const btnDl = card.querySelector(".btn-dl");
        const btnAdd = card.querySelector(".btn-add");
        const btnDir = card.querySelector(".btn-dir");
        const dragBadge = card.querySelector(".drag-badge");

        btnDl.onclick = async () => {
          try {
            btnDl.disabled = true;
            btnDl.textContent = "⏳ ...";
            await ensureFreshProjectDir();
            let dlUrl = it.downloadUrl;
            let dlExt = it.ext || ".mp4";
            if (!dlUrl && typeof it.resolveDownloadUrl === "function") {
              btnDl.textContent = "⏳ جلب الرابط...";
              const resolved = await it.resolveDownloadUrl();
              dlUrl = resolved.url;
              if (resolved.ext) dlExt = resolved.ext;
            }
            if (!dlUrl) throw new Error("لا يوجد رابط تحميل مباشر لهذا العنصر.");
            let dest = path.join(getAssetsDir("Stock"), `stock_${Date.now()}${dlExt}`);
            btnDl.textContent = "⏳ تحميل...";
            await downloadFile(dlUrl, dest);
            // Auto-convert .webm / .ogv to Premiere-friendly .mp4 via FFmpeg
            if ((dlExt === ".webm" || dlExt === ".ogv") && hasNode && cp) {
              btnDl.textContent = "⏳ تحويل MP4...";
              const mp4Dest = dest.replace(/\.(webm|ogv)$/i, ".mp4");
              const ffBin = (getSettings().ffmpegPath) || "ffmpeg";
              await new Promise((resolve, reject) => {
                cp.execFile(ffBin, ["-y", "-v", "error", "-i", dest, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-movflags", "+faststart", mp4Dest], { maxBuffer: 10 * 1024 * 1024 }, (err) => {
                  if (err) reject(new Error("تعذر تحويل الفيديو لـ MP4 عبر FFmpeg: " + err.message));
                  else resolve();
                });
              });
              try { fs.unlinkSync(dest); } catch (_) {}
              dest = mp4Dest;
            }
            localPath = dest;
            await evalPpro(`MediaLabPPRO.importMediaToBin(${JSON.stringify(dest)})`);
            btnDl.style.display = "none";
            btnAdd.style.display = "inline-flex";
            btnAdd.textContent = "+ تايم لاين (تراك فاضي)";
            btnDir.style.display = "inline-flex";
            btnDir.title = "فتح الملف في Windows للسحب منه";
            dragBadge.textContent = "✅ نزل في MediaLab AI Studio / Media (اسحبه أو اضغط + تايم لاين)";
            dragBadge.style.cursor = "default";
            dragBadge.style.display = "block";
            toast("تم التحميل والإضافة لـ MediaLab Assets في Project Panel!");
          } catch (e) {
            btnDl.disabled = false;
            btnDl.textContent = "⬇ Download";
            toast(e.message, true);
          }
        };

        btnAdd.onclick = async () => {
          if (!localPath) return;
          const r = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(localPath)}, 1, true, ${it.isAudio})`);
          toast(r.ok ? "Added to timeline!" : r.error, !r.ok);
        };

        btnDir.onclick = () => {
          if (!localPath || !hasNode) return;
          try { cp.execFile("explorer.exe", ["/select," + localPath]); } catch (_) {}
        };

        grid.appendChild(card);
      });
      const moreWrap = document.createElement("div");
      moreWrap.className = "btn-load-more-wrap";
      moreWrap.style.cssText = "grid-column:1/-1;margin-top:6px;";
      const moreBtn = document.createElement("button");
      moreBtn.className = "btn btn-full";
      moreBtn.textContent = "⬇ تحميل المزيد (+24) / Load More";
      moreBtn.onclick = () => searchStock(true);
      moreWrap.appendChild(moreBtn);
      grid.appendChild(moreWrap);
    } catch (e) {
      grid.innerHTML = `<div class="ml-muted">${escapeHtml(e.message)}</div>`;
    }
  }



  // -------------------------------------------------------------------------
  // MOGRT library with embedded thumbnails (a .mogrt is a ZIP with thumb.png / thumb.mp4)
  // -------------------------------------------------------------------------
  const mogrtThumbCache = {};
  let mogrtFiles = [];

  function readZipEntry(file, matcher) {
    const zlib = nodeReq("zlib");
    const buf = fs.readFileSync(file);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;
    const count = buf.readUInt16LE(eocd + 10);
    let off = buf.readUInt32LE(eocd + 16);
    for (let n = 0; n < count; n++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break;
      const method = buf.readUInt16LE(off + 10);
      const compSize = buf.readUInt32LE(off + 20);
      const nameLen = buf.readUInt16LE(off + 28);
      const extraLen = buf.readUInt16LE(off + 30);
      const cmtLen = buf.readUInt16LE(off + 32);
      const localOff = buf.readUInt32LE(off + 42);
      const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
      if (matcher(name)) {
        const lName = buf.readUInt16LE(localOff + 26);
        const lExtra = buf.readUInt16LE(localOff + 28);
        const st = localOff + 30 + lName + lExtra;
        const data = buf.slice(st, st + compSize);
        return { name, data: method === 0 ? data : zlib.inflateRawSync(data) };
      }
      off += 46 + nameLen + extraLen + cmtLen;
    }
    return null;
  }

  function getMogrtThumb(file) {
    if (mogrtThumbCache[file]) return mogrtThumbCache[file];
    let result = { kind: "none" };
    try {
      if (fs.statSync(file).size < 200 * 1024 * 1024) {
        const img = readZipEntry(file, (n) => /(^|\/)thumb[^\/]*\.(png|jpe?g)$/i.test(n));
        if (img) {
          const mime = /png$/i.test(img.name) ? "image/png" : "image/jpeg";
          result = { kind: "img", url: `data:${mime};base64,${img.data.toString("base64")}` };
        } else {
          const vid = readZipEntry(file, (n) => /(^|\/)thumb[^\/]*\.(mp4|mov)$/i.test(n));
          if (vid) result = { kind: "video", url: URL.createObjectURL(new Blob([vid.data], { type: "video/mp4" })) };
        }
      }
    } catch (e) { /* leave as none */ }
    mogrtThumbCache[file] = result;
    return result;
  }

  function renderMogrtGrid() {
    const grid = document.getElementById("mogrtResults");
    const q = (document.getElementById("txtMogrtSearch").value || "").trim().toLowerCase();
    const track = parseInt(document.getElementById("numMogrtTrack").value || "1", 10);
    grid.innerHTML = "";
    const list = mogrtFiles.filter((f) => !q || f.name.toLowerCase().includes(q));
    if (!list.length) {
      grid.innerHTML = '<div class="ml-muted">No .mogrt files found.</div>';
      return;
    }
    list.forEach((f, i) => {
      const card = document.createElement("div");
      card.className = "media-item";
      card.innerHTML = `
        <div class="media-thumb"></div>
        <div class="media-meta">
          <div class="media-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name.replace(/\.mogrt$/i, ""))}</div>
          <button class="btn btn-primary">+ Add</button>
        </div>`;
      const thumbBox = card.querySelector(".media-thumb");
      thumbBox.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#DE3831;font-weight:800;font-size:13px;">MOGRT</div>';
      card.querySelector("button").onclick = async () => {
        const liveTrack = parseInt(document.getElementById("numMogrtTrack").value || "1", 10);
        const r = await evalPpro(`MediaLabPPRO.insertMogrt(${JSON.stringify(f.full)}, ${liveTrack})`);
        toast(r.ok ? "MOGRT inserted!" : r.error, !r.ok);
      };
      grid.appendChild(card);
      // load thumbnails progressively so the panel never freezes
      setTimeout(() => {
        const t = getMogrtThumb(f.full);
        if (t.kind === "img") {
          thumbBox.innerHTML = `<img src="${t.url}" alt="" />`;
        } else if (t.kind === "video") {
          thumbBox.innerHTML = `<video src="${t.url}" muted loop playsinline></video>`;
          const v = thumbBox.querySelector("video");
          card.onmouseenter = () => v.play().catch(() => {});
          card.onmouseleave = () => { v.pause(); v.currentTime = 0; };
        }
      }, 30 * i);
    });
  }

  function scanMogrtFolder() {
    if (!hasNode) return toast("Node.js required", true);
    const dir = document.getElementById("txtMogrtFolder").value.trim();
    if (!dir || !fs.existsSync(dir)) return toast("Folder path not found", true);
    // recurse one level so sub-folders (e.g. Titles/, Lower Thirds/) are included
    const out = [];
    const walk = (d, depth) => {
      fs.readdirSync(d).forEach((n) => {
        const full = path.join(d, n);
        let st;
        try { st = fs.statSync(full); } catch (e) { return; }
        if (st.isDirectory() && depth < 2) walk(full, depth + 1);
        else if (n.toLowerCase().endsWith(".mogrt")) out.push({ name: n, full });
      });
    };
    walk(dir, 0);
    mogrtFiles = out;
    const st = getSettings();
    st.mogrtFolder = dir;
    localStorage.setItem("medialab_ppro_settings", JSON.stringify(st));
    renderMogrtGrid();
  }

  // -------------------------------------------------------------------------
  // SRT parsing / shifting / import
  // -------------------------------------------------------------------------
  function parseSrt(text) {
    const cues = [];
    String(text || "").replace(/\r/g, "").replace(/^\uFEFF/, "").trim().split(/\n\s*\n/).forEach((block) => {
      const lines = block.split("\n");
      const idx = lines.findIndex((l) => l.includes("-->"));
      if (idx < 0) return;
      const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[idx]);
      if (!m) return;
      const toSec = (h, mi, se, ms) => Number(h) * 3600 + Number(mi) * 60 + Number(se) + Number(ms.padEnd(3, "0").slice(0, 3)) / 1000;
      cues.push({
        start: toSec(m[1], m[2], m[3], m[4]),
        end: toSec(m[5], m[6], m[7], m[8]),
        text: lines.slice(idx + 1).join("\n").trim()
      });
    });
    return cues;
  }

  function fmtSrtTime(sec) {
    const t = Math.max(0, sec);
    const ms = Math.round((t - Math.floor(t)) * 1000);
    let total = Math.floor(t);
    if (ms === 1000) { total += 1; }
    const p = (n, l) => String(n).padStart(l || 2, "0");
    return `${p(Math.floor(total / 3600))}:${p(Math.floor(total / 60) % 60)}:${p(total % 60)},${p(ms === 1000 ? 0 : ms, 3)}`;
  }

  function buildSrt(cues, offset) {
    return cues.map((c, i) => `${i + 1}\n${fmtSrtTime(c.start + offset)} --> ${fmtSrtTime(c.end + offset)}\n${c.text}\n`).join("\n");
  }

  function updateSrtInfo() {
    const cues = parseSrt(document.getElementById("txtSrtContent").value);
    const info = document.getElementById("srtInfo");
    if (!cues.length) { info.textContent = "No valid subtitle cues yet."; return cues; }
    const last = cues[cues.length - 1].end;
    info.textContent = `${cues.length} cues - ends at ${Math.floor(last / 60)}m ${Math.round(last % 60)}s`;
    return cues;
  }

  async function importSrtFromUi() {
    const cues = updateSrtInfo();
    if (!cues.length) return toast("Paste or load a valid SRT first", true);
    let offset = Number(document.getElementById("numSrtOffset").value || 0);
    if (document.getElementById("chkSrtAtPlayhead").checked) {
      const info = await refreshProjectInfo();
      if (info.ok && info.data) offset += info.data.playheadSec;
    }
    const srtFile = path.join(getAssetsDir("SRT"), `captions_${Date.now()}.srt`);
    fs.writeFileSync(srtFile, buildSrt(cues, offset), "utf8");
    const r = await evalPpro(`MediaLabPPRO.importSrtCaptions(${JSON.stringify(srtFile)})`);
    toast(r.ok ? (r.data.addedToCaptionTrack ? "Captions added to timeline!" : "SRT imported to MediaLab Captions bin") : r.error, !r.ok);
  }

  function browseForFile(title, exts, cb) {
    try {
      const res = window.cep.fs.showOpenDialogEx(false, false, title, "", exts);
      if (res && res.data && res.data.length) cb(res.data[0]);
    } catch (e) {
      toast("File dialog unavailable - paste the path instead.", true);
    }
  }


  // -------------------------------------------------------------------------
  // 50 professional transitions (names verified against Adobe's docs; the panel checks
  // which ones your Premiere version actually has - Premiere 26+ renamed the classics).
  // -------------------------------------------------------------------------
  const TRANSITIONS_50 = [
    // 25 Pro MediaLab Adjustment-Layer Transitions (100% Premiere Pro 2024 Native, No Plugins Needed)
    ["Pro Zoom & Motion", "ML:Zoom In Punch", "Fast smooth zoom-in punch through cut"],
    ["Pro Zoom & Motion", "ML:Zoom Out Pull", "Smooth zoom-out pullback"],
    ["Pro Zoom & Motion", "ML:Zoom Blur In", "Zoom-in + Gaussian blur peak"],
    ["Pro Zoom & Motion", "ML:Zoom Blur Out", "Zoom-out + Gaussian blur peak"],
    ["Pro Zoom & Motion", "ML:Elastic Pop", "Spring overshoot scale bounce"],
    ["Pro Zoom & Motion", "ML:Micro Zoom Pulse", "Subtle 116% rhythmic beat cut"],
    ["Pro Whip & Pan", "ML:Whip Pan Left", "Fast horizontal whip pan left"],
    ["Pro Whip & Pan", "ML:Whip Pan Right", "Fast horizontal whip pan right"],
    ["Pro Whip & Pan", "ML:Whip Pan Up", "Fast vertical whip pan up"],
    ["Pro Whip & Pan", "ML:Whip Pan Down", "Fast vertical whip pan down"],
    ["Pro Whip & Pan", "ML:Diagonal Whip NE", "Diagonal whip pan upper-right"],
    ["Pro Whip & Pan", "ML:Diagonal Whip SW", "Diagonal whip pan lower-left"],
    ["Pro Spin & Tilt", "ML:Spin CW", "Clockwise 90° spin punch"],
    ["Pro Spin & Tilt", "ML:Spin CCW", "Counter-clockwise -90° spin punch"],
    ["Pro Spin & Tilt", "ML:Spin Zoom CW", "Combined zoom + clockwise spin"],
    ["Pro Spin & Tilt", "ML:Spin Zoom CCW", "Combined zoom + counter-clockwise spin"],
    ["Pro Spin & Tilt", "ML:Tilt Left", "Dynamic -14° camera tilt swing"],
    ["Pro Spin & Tilt", "ML:Tilt Right", "Dynamic +14° camera tilt swing"],
    ["Pro Flash & Glitch", "ML:White Flash", "Bright exposure flash peak"],
    ["Pro Flash & Glitch", "ML:Black Flash", "Quick dark dip flash"],
    ["Pro Flash & Glitch", "ML:Light Burn", "Warm bright glow + blur burn"],
    ["Pro Flash & Glitch", "ML:Soft Blur Cut", "Clean Gaussian blur ramp"],
    ["Pro Flash & Glitch", "ML:Heavy Blur Whip", "Heavy motion-style blur sweep"],
    ["Pro Flash & Glitch", "ML:Camera Shake", "Impact camera shake jolt"],
    ["Pro Flash & Glitch", "ML:Glitch Jolt", "Fast glitch position + scale jolt"],
    // 25 Native Premiere Pro 2024 Built-In Transitions
    ["Dissolve", "Cross Dissolve", "Clean classic dissolve"],
    ["Dissolve", "Film Dissolve", "Cinematic gamma blend"],
    ["Dissolve", "Additive Dissolve", "Bright glow blend"],
    ["Dissolve", "Non-Additive Dissolve", "Soft luminance overlay"],
    ["Dissolve", "Dip to Black", "Scene / chapter fade"],
    ["Dissolve", "Dip to White", "Bright flashback fade"],
    ["Dissolve", "Morph Cut", "Talking-head jump cut smoother"],
    ["Zoom & Slide", "Cross Zoom", "Native fast zoom through"],
    ["Zoom & Slide", "Push", "Classic push slide"],
    ["Zoom & Slide", "Slide", "Clean slide overlay"],
    ["Zoom & Slide", "Split", "Split open reveal"],
    ["Zoom & Slide", "Center Split", "Opens outward from center"],
    ["Zoom & Slide", "Band Slide", "Multi-band sliding reveal"],
    ["Zoom & Slide", "Barn Doors", "Doors opening reveal"],
    ["Page & Wipe", "Page Peel", "Curled page peel"],
    ["Page & Wipe", "Page Turn", "Full page turn"],
    ["Page & Wipe", "Wipe", "Directional linear wipe"],
    ["Page & Wipe", "Clock Wipe", "Circular clock sweep"],
    ["Page & Wipe", "Radial Wipe", "Corner radial reveal"],
    ["Page & Wipe", "Band Wipe", "Banded wipe reveal"],
    ["Page & Wipe", "Inset", "Expanding corner inset box"],
    ["Iris", "Iris Round", "Circle iris reveal"],
    ["Iris", "Iris Box", "Square box iris"],
    ["Iris", "Iris Diamond", "Diamond shape iris"],
    ["Iris", "Iris Cross", "Cross shape iris"]
  ];
  const TRANSITION_MIXES = [
    ["Documentary & Cultural Mix (Calm)", "Film Dissolve|Cross Dissolve|ML:Soft Blur Cut|ML:Micro Zoom Pulse|Dip to Black"],
    ["Editorial Storytelling Mix", "Film Dissolve|ML:Soft Blur Cut|ML:Light Burn|Cross Dissolve|Push"],
    ["Subtle Motion Mix (ML)", "ML:Micro Zoom Pulse|ML:Soft Blur Cut|ML:Tilt Left|ML:Tilt Right|Film Dissolve"],
    ["Pro YouTube Mix (ML)", "ML:Zoom Blur In|ML:Whip Pan Left|ML:Whip Pan Right|ML:White Flash|ML:Spin Zoom CW"],
    ["Native Clean Mix", "Cross Dissolve|Film Dissolve|Cross Zoom|Push|Slide"]
  ];

  function buildTransitionSelect(availableSet) {
    const sel = document.getElementById("selTransition");
    const keep = sel.value;
    sel.innerHTML = "";
    const mk = (label, value, disabled) => {
      const o = document.createElement("option");
      o.value = value; o.textContent = label; o.disabled = !!disabled;
      return o;
    };
    const mixes = document.createElement("optgroup");
    mixes.label = "Mixes (rotate several styles)";
    TRANSITION_MIXES.forEach((m) => mixes.appendChild(mk(m[0], m[1])));
    sel.appendChild(mixes);
    const groups = {};
    TRANSITIONS_50.forEach((t) => {
      const ok = !availableSet || availableSet.has(t[1]);
      (groups[t[0]] = groups[t[0]] || document.createElement("optgroup")).label = t[0];
      groups[t[0]].appendChild(mk(`${t[1]} - ${t[2]}${ok ? "" : " (not in this version)"}`, t[1], !ok));
    });
    Object.keys(groups).forEach((k) => sel.appendChild(groups[k]));
    if (keep) sel.value = keep;
    if (!sel.value || sel.selectedOptions[0].disabled) sel.selectedIndex = 0;
  }

  async function refreshTransitionAvailability() {
    const badge = document.getElementById("transAvail");
    try {
      const r = await evalPpro(`MediaLabPPRO.checkTransitions(${JSON.stringify(TRANSITIONS_50.map((t) => t[1]).join("|"))})`);
      if (r.ok && r.data) {
        const set = new Set(r.data.available);
        buildTransitionSelect(set);
        badge.textContent = `${set.size} / ${TRANSITIONS_50.length} available`;
      } else {
        badge.textContent = `${TRANSITIONS_50.length} listed`;
      }
    } catch (e) { badge.textContent = `${TRANSITIONS_50.length} listed`; }
  }

  // -------------------------------------------------------------------------
  // Titles & Lower Thirds (MLGraphics engine -> transparent ProRes 4444 -> Premiere)
  // -------------------------------------------------------------------------
  const GFX = { kind: "lower", selected: null, colors: null, raf: 0, preview: null, rendering: false };
  const gfxLayer = document.createElement("canvas");
  gfxLayer.width = 240; gfxLayer.height = 135;
  const gv = (id) => document.getElementById(id).value;

  // v35: Rock-solid Apple ProRes 4444 alpha MOV encoder (native Adobe ProRes decoder, prevents Premiere 2024 scrub crashes)
  function spawnSafeAlphaMovFfmpeg(bin, W, H, fps, out) {
    const ff = cp.spawn(resolveFfmpegBin(bin), [
      "-y", "-v", "error",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
      "-c:v", "prores_ks", "-profile:v", "4", "-vendor", "apl0",
      "-pix_fmt", "yuva444p10le", "-alpha_bits", "8", "-qscale:v", "9",
      "-r", String(fps), "-movflags", "+faststart", "-an", out
    ], { windowsHide: true });
    if (ff && ff.stdin) ff.stdin.on("error", () => {});
    return ff;
  }

  function writeFfmpegFrame(ff, buf, getErr) {
    return new Promise((resolve, reject) => {
      if (getErr && getErr()) return reject(getErr());
      if (!ff || !ff.stdin || ff.stdin.destroyed || ff.stdin.writableEnded) {
        return reject((getErr && getErr()) || new Error("FFmpeg stream closed unexpectedly."));
      }
      let settled = false;
      const cleanup = () => {
        try { ff.stdin.removeListener("drain", onDrain); } catch (_) {}
        try { ff.stdin.removeListener("error", onErr); } catch (_) {}
        try { ff.stdin.removeListener("close", onClose); } catch (_) {}
        try { ff.removeListener("error", onErr); } catch (_) {}
        try { ff.removeListener("close", onClose); } catch (_) {}
      };
      const done = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err); else resolve();
      };
      const onDrain = () => done();
      const onErr = (e) => done((getErr && getErr()) || e || new Error("FFmpeg stdin error"));
      const onClose = () => done((getErr && getErr()) || new Error("FFmpeg exited while encoding"));
      ff.stdin.once("error", onErr);
      ff.stdin.once("close", onClose);
      ff.once("error", onErr);
      ff.once("close", onClose);
      try {
        const ok = ff.stdin.write(buf);
        if (ok) done();
        else ff.stdin.once("drain", onDrain);
      } catch (e) {
        done((getErr && getErr()) || e);
      }
    });
  }

  function isNoSideTemplatesV35() {
    const cb = document.getElementById("chkGfxNoSide");
    return cb ? !!cb.checked : true;
  }

  function setProofreadProgressV35(pct, label, visible) {
    const wrap = document.getElementById("proofreadProgressWrap");
    const bar = document.getElementById("proofreadProgressBar");
    const pctEl = document.getElementById("proofreadProgressPct");
    const lblEl = document.getElementById("proofreadProgressLabel");
    const btn = document.getElementById("btnProofreadAi");
    const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if (wrap && visible !== undefined) wrap.style.display = visible ? "block" : "none";
    if (bar) bar.style.width = `${p}%`;
    if (pctEl) pctEl.textContent = `${p}%`;
    if (lblEl && label) lblEl.textContent = label;
    if (btn && visible === true && p < 100) btn.textContent = `⚡ جاري التدقيق اللغوي... ${p}%`;
    else if (btn && (p >= 100 || visible === false)) btn.textContent = "⚡ تدقيق لغوي ذكي سريع (Smart Pool)";
  }

  function setHighlightProgressV35(pct, label) {
    const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    const hlBar = document.getElementById("hlProgress");
    const hlPct = document.getElementById("hlProgressPct");
    const hlLbl = document.getElementById("hlProgressLabel");
    const gfxBar = document.getElementById("gfxProgress");
    const gfxPct = document.getElementById("gfxProgressPct");
    if (hlBar) hlBar.style.width = `${p}%`;
    if (hlPct) hlPct.textContent = `${p}%`;
    if (hlLbl && label) hlLbl.textContent = label;
    if (gfxBar) gfxBar.style.width = `${p}%`;
    if (gfxPct) gfxPct.textContent = p > 0 ? `${p}%` : "";
  }

  function gfxRaw() {
    const posEl = document.getElementById("gfxPos");
    const noSide = isNoSideTemplatesV35();
    const raw = { text: gv("gfxText"), sub: noSide ? "" : gv("gfxSub"), noSide: noSide, font: gv("gfxFont") || "Cairo", position: posEl ? posEl.value : "right" };
    if (GFX.colors) { raw.c1 = GFX.colors.c1; raw.c2 = GFX.colors.c2; raw.c3 = GFX.colors.c3; }
    return raw;
  }
  function gfxDur() { return Math.max(1.5, Number(gv("gfxDur")) || 0) || undefined; }

  function paintGfxThumb(style, canvas, t, timing) {
    const ctx = canvas.getContext("2d");
    MLGraphics.drawPreviewBg(ctx, canvas.width, canvas.height);
    MLGraphics.render(gfxLayer, style, gfxRaw(), t, timing);
    ctx.drawImage(gfxLayer, 0, 0, canvas.width, canvas.height);
  }
  function paintGfxHold(card) {
    const style = MLGraphics.byId(card.dataset.id);
    const tm = MLGraphics.defaultTiming(style.kind, gfxDur());
    paintGfxThumb(style, card.querySelector("canvas"), MLGraphics.holdTime(tm), tm);
  }
  function stopGfxPreview() {
    if (GFX.raf) cancelAnimationFrame(GFX.raf);
    GFX.raf = 0;
    if (GFX.preview) { paintGfxHold(GFX.preview); GFX.preview = null; }
  }
  function startGfxPreview(card) {
    stopGfxPreview();
    const style = MLGraphics.byId(card.dataset.id);
    const tm = MLGraphics.defaultTiming(style.kind, gfxDur());
    const canvas = card.querySelector("canvas");
    const t0 = performance.now();
    GFX.preview = card;
    const tick = () => {
      const t = ((performance.now() - t0) / 1000) % (tm.D + 0.5);
      paintGfxThumb(style, canvas, Math.min(t, tm.D), tm);
      GFX.raf = requestAnimationFrame(tick);
    };
    GFX.raf = requestAnimationFrame(tick);
  }

  function normalizeHexColor(val, fallback) {
    const s = String(val || "").trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
    if (/^#[0-9a-fA-F]{3}$/.test(s)) return "#" + s[1]+s[1]+s[2]+s[2]+s[3]+s[3];
    return fallback || "#FFFFFF";
  }
  function syncGfxColorPickersToStyle(st) {
    if (!st || !MLGraphics || !MLGraphics.palettes) return;
    const pal = MLGraphics.palettes[st.pal] || MLGraphics.palettes.gold || { c1: "#F5B700", c2: "#0B1120", c3: "#FFFFFF" };
    const e1 = document.getElementById("gfxC1");
    const e2 = document.getElementById("gfxC2");
    const e3 = document.getElementById("gfxC3");
    if (e1) e1.value = normalizeHexColor(pal.c1, "#F5B700");
    if (e2) e2.value = normalizeHexColor(pal.c2, "#0B1120");
    if (e3) e3.value = normalizeHexColor(pal.c3, "#FFFFFF");
  }
  function selectGfx(id) {
    GFX.selected = id;
    GFX.colors = null;
    document.querySelectorAll("#gfxGrid .gfx-card").forEach((c) => c.classList.toggle("selected", c.dataset.id === id));
    const st = MLGraphics.byId(id);
    if (st) syncGfxColorPickersToStyle(st);
    document.getElementById("gfxSelected").textContent = st ? `${st.kind === "title" ? "Title" : "Lower Third"} #${st.index} - ${st.name}` : "Pick a style";
  }

  let gfxObserver = null;
  function buildGfxGrid() {
    const grid = document.getElementById("gfxGrid");
    grid.innerHTML = "";
    stopGfxPreview();
    if (gfxObserver) { try { gfxObserver.disconnect(); } catch (_) {} }
    const list = MLGraphics.styles.filter((s) => s.kind === GFX.kind);
    document.getElementById("gfxCount").textContent = `${list.length} styles`;
    if (typeof IntersectionObserver !== "undefined") {
      gfxObserver = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting && !en.target.dataset.painted) {
            en.target.dataset.painted = "1";
            paintGfxHold(en.target);
          }
        });
      }, { root: grid, rootMargin: "160px" });
    }
    list.forEach((st, i) => {
      const card = document.createElement("div");
      card.className = "media-item gfx-card";
      card.dataset.id = st.id;
      card.innerHTML = `<span class="card-num-badge">#${st.index}</span><canvas width="240" height="135"></canvas><div class="gfx-name">#${st.index} ${escapeHtml(st.name)}</div>`;
      card.onclick = () => selectGfx(st.id);
      card.onmouseenter = () => startGfxPreview(card);
      card.onmouseleave = () => stopGfxPreview();
      grid.appendChild(card);
      if (i < 14) { card.dataset.painted = "1"; try { paintGfxHold(card); } catch (_) {} }
      if (gfxObserver) gfxObserver.observe(card);
    });
    if (!GFX.selected || MLGraphics.byId(GFX.selected).kind !== GFX.kind) selectGfx(list[0].id);
    else selectGfx(GFX.selected);
  }

  let gfxRepaintTimer = null;
  function repaintGfxSoon() {
    clearTimeout(gfxRepaintTimer);
    gfxRepaintTimer = setTimeout(() => {
      document.querySelectorAll("#gfxGrid .gfx-card").forEach((c, i) => setTimeout(() => paintGfxHold(c), 8 * i));
    }, 250);
  }

  function gfxResolution() {
    const parts = gv("gfxRes").split("x");
    return { W: parseInt(parts[0], 10), H: parseInt(parts[1], 10) };
  }

  async function renderGraphicToTimeline(styleId, o) {
    if (!hasNode) throw new Error("Node.js is required (CEP).");
    if (GFX.rendering) throw new Error("A graphic is already rendering.");
    const style = MLGraphics.byId(styleId);
    if (!style) throw new Error("Unknown graphic style: " + styleId);
    GFX.rendering = true;
    const bar = document.getElementById("gfxProgress");
    try {
      const raw = Object.assign(gfxRaw(), o.raw || {});
      const res = o.res || gfxResolution();
      const fps = o.fps || Number(gv("gfxFps")) || 30;
      const timing = MLGraphics.defaultTiming(style.kind, o.dur || gfxDur());
      const frames = Math.round(timing.D * fps);
      await ensureFreshProjectDir();
      const out = path.join(getAssetsDir("Titles"), `gfx_${style.id}_${Date.now()}.mov`);
      const bin = getSettings().ffmpegPath || "ffmpeg";
      const ff = spawnSafeAlphaMovFfmpeg(bin, res.W, res.H, fps, out);
      let ffErr = "";
      ff.stderr.on("data", (d) => (ffErr += d));
      const done = new Promise((resolve, reject) => {
        ff.on("error", (e) => reject(new Error("FFmpeg غير موجود — افتح برنامج MediaLab AI Studio واضغط (فحص وتحميل الأدوات الناقصة) ثم جرّب مرة أخرى.")));
        ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error("FFmpeg failed: " + ffErr.slice(-300)))));
      });
      const canvas = document.createElement("canvas");
      canvas.width = res.W; canvas.height = res.H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      let failed = null;
      done.catch((e) => { failed = e; });
      let cachedHoldBuf = null;
      const holdStart = (timing.tIn || 0.65) + 0.05;
      const holdEnd = Math.max(holdStart, timing.D - (timing.tOut || 0.55) - 0.05);
      for (let f = 0; f < frames && !failed; f++) {
        const tSec = f / fps;
        let buf;
        if (tSec > holdStart && tSec < holdEnd && cachedHoldBuf) {
          buf = cachedHoldBuf;
        } else {
          MLGraphics.render(canvas, style, raw, tSec, timing);
          const imgData = ctx.getImageData(0, 0, res.W, res.H);
          buf = Buffer.from(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
          if (tSec > holdStart && tSec < holdEnd) cachedHoldBuf = Buffer.from(buf);
        }
        await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
        if (f % 8 === 0) {
          if (bar) bar.style.width = `${Math.round((f / frames) * 100)}%`;
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      try { if (ff && ff.stdin && !ff.stdin.destroyed) ff.stdin.end(); } catch (_) {}
      await done;
      if (bar) bar.style.width = "100%";
      if (o.dragOnly) {
        await evalPpro(`MediaLabPPRO.importMediaToBin(${JSON.stringify(out)})`);
        return { ok: true, data: { file: out, frames, style: style.name, dragOnly: true } };
      }
      if (o.replace) {
        const rep = await evalPpro(`MediaLabPPRO.replaceSelectedWithFile(${JSON.stringify(out)})`);
        if (!rep.ok) throw new Error(rep.error);
        return { ok: true, data: { file: out, frames, style: style.name, replaced: true } };
      }
      const r = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(out)}, ${Number(o.track != null ? o.track : gv("gfxTrack"))}, true, false)`);
      if (!r.ok) throw new Error(r.error);
      return { ok: true, data: { file: out, frames, style: style.name } };
    } finally {
      GFX.rendering = false;
      setTimeout(() => { if (bar) bar.style.width = "0%"; }, 1200);
    }
  }
  // -------------------------------------------------------------------------
  // Event Bindings
  // -------------------------------------------------------------------------
  function initUI() {
    const s = getSettings();
    applyUiPreferences(s);
    drawWaveformPreview(60, []);

    // Tabs
    document.querySelectorAll(".ml-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".ml-tab").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
      });
    });

    // Topbar
    document.getElementById("btnRefreshPpro").onclick = () => refreshProjectInfo().then(() => toast("Refreshed"));
    /* === v26: FilmImpact 16 Favorites Auto-Load & Refresh === */
    document.addEventListener("DOMContentLoaded", () => {
      const srcSel = document.getElementById("selTransSource");
      if (srcSel && srcSel.value === "filmimpact") {
        setTimeout(() => { try { renderFilmImpactTransitionsMenu(); } catch (_) {} }, 120);
      }
      const btnRef = document.getElementById("btnRefreshFilmImpact");
      if (btnRef) {
        btnRef.addEventListener("click", async () => {
          if (srcSel) srcSel.value = "filmimpact";
          await renderFilmImpactTransitionsMenu();
          toast("🔄 تم فحص انتقالات FilmImpact المثبّتة في بريمير");
        });
      }
    });

    // Update check button inside Premiere Pro extension
    const _btnExtUpd = document.getElementById("btnCheckExtUpdate");
    if (_btnExtUpd) {
      _btnExtUpd.onclick = async () => {
        const CUR_VER = "1.0.4";
        toast("⏳ جاري فحص التحديثات...");
        try {
          const resp = await fetch("https://api.github.com/repos/m137418529630mmmm-glitch/MediaLab-Premiere-AI/releases/latest", {
            headers: { "Accept": "application/vnd.github+json" }
          });
          if (!resp.ok) throw new Error("تعذر الاتصال بـ GitHub");
          const rel = await resp.json();
          const latestTag = String(rel.tag_name || "").replace(/^v/i, "").trim();
          const cmpVer = (a, b) => {
            const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
            const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
            for (let i = 0; i < 3; i++) {
              if ((pa[i] || 0) > (pb[i] || 0)) return 1;
              if ((pa[i] || 0) < (pb[i] || 0)) return -1;
            }
            return 0;
          };
          if (latestTag && cmpVer(latestTag, CUR_VER) > 0) {
            toast(`🎉 يتوفر تحديث جديد v${latestTag}! جاري فتح برنامج التحديث...`);
            let launched = false;
            if (hasNode && fs && path && cp) {
              try {
                const exePathFile = path.join(csInterface.getSystemPath(SystemPath.EXTENSION), "app-exe-path.txt");
                if (fs.existsSync(exePathFile)) {
                  const exePath = fs.readFileSync(exePathFile, "utf8").trim();
                  if (exePath && fs.existsSync(exePath)) {
                    cp.spawn(exePath, ["--updates"], { detached: true, stdio: "ignore" }).unref();
                    launched = true;
                  }
                }
              } catch (_) {}
            }
            if (!launched) {
              const url = rel.html_url || "https://github.com/m137418529630mmmm-glitch/MediaLab-Premiere-AI/releases/latest";
              if (typeof csInterface !== "undefined" && csInterface.openURLInDefaultBrowser) {
                csInterface.openURLInDefaultBrowser(url);
              } else {
                window.open(url, "_blank");
              }
            }
          } else {
            toast(`✅ أنت على أحدث إصدار (v${CUR_VER})`);
          }
        } catch (e) {
          toast("⚠️ تعذر فحص التحديثات: " + e.message, true);
        }
      };
    }

    document.getElementById("btnOpenSettings").onclick = () => {
      const cur = getSettings();
      const _rawSaved = (() => { try { return JSON.parse(localStorage.getItem("medialab_ppro_settings") || "{}"); } catch (_) { return {}; } })();
      document.getElementById("selUiLang").value = cur.uiLang || "en";
      document.getElementById("selTheme").value = cur.theme || "light";
      let _cleanedStorage = false;
      const _hideKeyField = (id, keyName, labelAr) => {
        const el = document.getElementById(id);
        if (!el) return;
        const hiddenDef = getHiddenDefaultKey(keyName);
        if (hiddenDef) {
          // Always keep embedded keys strictly hidden and purge any previously leaked copy from localStorage
          if (_rawSaved[keyName]) {
            delete _rawSaved[keyName];
            _cleanedStorage = true;
          }
          el.value = "";
          el.placeholder = `🔒 مفتاح ${labelAr} مفعّل ومخفي تلقائياً`;
        } else {
          el.value = _rawSaved[keyName] || "";
        }
      };
      _hideKeyField("keyGemini", "keyGemini", "Gemini");
      _hideKeyField("keyGroq", "keyGroq", "Groq");
      _hideKeyField("keyPexels", "keyPexels", "Pexels");
      _hideKeyField("keyGiphy", "keyGiphy", "GIPHY");
      _hideKeyField("keyFreesound", "keyFreesound", "Freesound");
      _hideKeyField("keyPixabay", "keyPixabay", "Pixabay");
      if (_cleanedStorage) {
        try { localStorage.setItem("medialab_ppro_settings", JSON.stringify(_rawSaved)); } catch (_) {}
      }
      const _kDsEl = document.getElementById("keyDeepSeek"); if (_kDsEl) _kDsEl.value = _rawSaved.keyDeepSeek || "";
      const _kOaiEl = document.getElementById("keyOpenAI"); if (_kOaiEl) _kOaiEl.value = _rawSaved.keyOpenAI || "";
      const _kOtherEl = document.getElementById("keyOtherAi"); if (_kOtherEl) _kOtherEl.value = _rawSaved.keyOtherAi || "";
      document.getElementById("txtFfmpegPath").value = _rawSaved.ffmpegPath || "ffmpeg";
      document.getElementById("settingsModal").classList.add("open");
    };
    document.getElementById("btnCloseSettings").onclick = () => document.getElementById("settingsModal").classList.remove("open");
    document.getElementById("btnSaveSettings").onclick = () => {
      const _rawSaved = (() => { try { return JSON.parse(localStorage.getItem("medialab_ppro_settings") || "{}"); } catch (_) { return {}; } })();
      saveSettings({
        ..._rawSaved,
        uiLang: document.getElementById("selUiLang").value,
        theme: document.getElementById("selTheme").value,
        keyGemini: document.getElementById("keyGemini").value.trim(),
        keyGroq: (document.getElementById("keyGroq") ? document.getElementById("keyGroq").value.trim() : ""),
        keyDeepSeek: (document.getElementById("keyDeepSeek") ? document.getElementById("keyDeepSeek").value.trim() : ""),
        keyOpenAI: (document.getElementById("keyOpenAI") ? document.getElementById("keyOpenAI").value.trim() : ""),
        keyOtherAi: document.getElementById("keyOtherAi").value.trim(),
        keyPexels: document.getElementById("keyPexels").value.trim(),
        keyGiphy: document.getElementById("keyGiphy").value.trim(),
        keyFreesound: document.getElementById("keyFreesound").value.trim(),
        keyPixabay: document.getElementById("keyPixabay").value.trim(),
        ffmpegPath: document.getElementById("txtFfmpegPath").value.trim() || "ffmpeg"
      });
      document.getElementById("settingsModal").classList.remove("open");
      toast("Settings saved!");
    };

    // Reliable clipboard copy for CEP (file:// origin fallback)
    async function copyTextSafe(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (_) {}
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const okCopy = document.execCommand("copy");
        document.body.removeChild(ta);
        return okCopy;
      } catch (_) {
        return false;
      }
    }

    // MCP copy buttons
    document.getElementById("btnCopyAntigravity").onclick = async () => {
      let serverPath = "C:\\MediaLab-Premiere-AI\\mcp-server\\server.mjs";
      try {
        const pf = path.join(csInterface.getSystemPath(SystemPath.EXTENSION), "mcp-path.txt");
        if (fs.existsSync(pf)) serverPath = fs.readFileSync(pf, "utf8").trim() || serverPath;
      } catch (e) {}
      const snippet = JSON.stringify({
        mcpServers: {
          "medialab-premiere": {
            command: resolveBundledNodeBin(),
            args: [serverPath, "--stdio"]
          }
        }
      }, null, 2);
      const copied = await copyTextSafe(snippet);
      toast(copied ? "✅ تم نسخ إعداد Antigravity MCP!" : "تعذر النسخ التلقائي — افتح antigravity_mcp_config.json", !copied);
    };
    document.getElementById("btnCopySkills").onclick = async () => {
      let skills = "You are controlling Adobe Premiere Pro via MediaLab MCP. Always call get_timeline_info first, duplicate_sequence before major cuts, remove silences cleanly, and add smooth zooms (125-145%) on key moments.";
      try {
        const sfPath = path.join(getMcpServerDir(), "SKILLS.md");
        if (hasNode && fs.existsSync(sfPath)) {
          const loaded = fs.readFileSync(sfPath, "utf8").trim();
          if (loaded) skills = loaded;
        }
      } catch (_) {}
      const copied = await copyTextSafe(skills);
      toast(copied ? "✅ تم نسخ ملف مهارات المونتاج (SKILLS)!" : "تعذر النسخ التلقائي", !copied);
    };

    const btnStartTunnel = document.getElementById("btnStartMcpTunnel");
    if (btnStartTunnel) btnStartTunnel.onclick = () => {
      if (!hasNode || !cp) return toast("التشغيل التلقائي يعمل داخل Premiere Pro فقط", true);
      const mcpDir = getMcpServerDir();
      const batPath = path.join(path.dirname(mcpDir), "2-Start-Mobile-MCP-Tunnel.bat");
      if (!fs.existsSync(batPath)) {
        return toast("ملف 2-Start-Mobile-MCP-Tunnel.bat غير موجود بجانب mcp-server. شغّله من مجلد الإكستنشن.", true);
      }
      try {
        cp.spawn("cmd.exe", ["/c", "start", "", batPath], { detached: true, stdio: "ignore", windowsHide: false }).unref();
        toast("🚀 تم فتح نافذة نفق الموبايل (Cloudflare Tunnel)!");
      } catch (e) {
        toast("تعذر فتح النفق: " + e.message, true);
      }
    };

    const btnTestMcp = document.getElementById("btnTestMcp");
    if (btnTestMcp) btnTestMcp.onclick = async () => {
      const box = document.getElementById("mcpDiagStatus");
      if (box) box.textContent = "⏳ جاري فحص اتصال MCP والجسر المحلي...";
      const lines = [];
      // 1. Check local bridge HTTP /health
      let bridgeOk = false;
      try {
        const hr = await fetch(`http://127.0.0.1:${BRIDGE_PORT}/health`);
        bridgeOk = hr.ok;
      } catch (_) {}
      lines.push(bridgeOk ? `✅ الجسر المحلي يعمل (Port ${BRIDGE_PORT})` : `❌ الجسر المحلي غير متصل (Port ${BRIDGE_PORT})`);

      // 2. Check bridge.token
      const tok = getBridgeToken();
      lines.push(tok && tok.length >= 32 ? "✅ مفتاح الأمان bridge.token جاهز" : "❌ مفتاح الأمان غير موجود");

      // 3. Check mcp-server/server.mjs & SDK
      if (hasNode) {
        const mcpDir = getMcpServerDir();
        const srvExists = fs.existsSync(path.join(mcpDir, "server.mjs"));
        const sdkExists = fs.existsSync(path.join(mcpDir, "node_modules", "@modelcontextprotocol", "sdk"));
        lines.push(srvExists ? "✅ ملف server.mjs موجود" : "❌ ملف server.mjs غير موجود (أعد تشغيل المثبت)");
        lines.push(sdkExists ? "✅ حزمة MCP SDK مثبتة وجاهزة" : "⚠️ حزمة MCP SDK غير مثبتة (شغّل 1-Install-MediaLab-Premiere.bat)");
      }

      // 4. Check Premiere connection
      try {
        const info = await refreshProjectInfo();
        lines.push(info && info.ok ? `✅ اتصال Premiere جاهز (${info.data.sequenceName || "المشروع مفتوح"})` : "⚠️ افتح سيكوينس داخل Premiere Pro");
      } catch (_) {
        lines.push("⚠️ تعذر قراءة التايم لاين");
      }

      if (box) box.innerHTML = lines.join("<br/>");
      toast(bridgeOk ? "✅ اكتمل فحص MCP!" : "راجع نتيجة فحص MCP", !bridgeOk);
    };

    // Chat
    document.getElementById("btnSendChat").onclick = handleChatSend;
    document.getElementById("chatInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleChatSend();
    });

    // Silence sliders
    const syncSlider = (id, labelId, suffix) => {
      const el = document.getElementById(id);
      const lbl = document.getElementById(labelId);
      if (el && lbl) el.oninput = () => (lbl.textContent = el.value + suffix);
    };
    syncSlider("rngThreshold", "valThreshold", " dB");
    syncSlider("rngMinSilence", "valMinSilence", "s");
    syncSlider("rngPadding", "valPadding", "s");
    syncSlider("rngZoomScale", "valZoomScale", "%");

    document.getElementById("btnAnalyzeSilence").onclick = async () => {
      try {
        toast("Analyzing audio with FFmpeg...");
        const clipRes = await evalPpro("MediaLabPPRO.getFirstMediaPathForSilence()");
        if (!clipRes.ok) return toast(clipRes.error, true);
        const th = Number(document.getElementById("rngThreshold").value);
        const minS = Number(document.getElementById("rngMinSilence").value);
        const det = await runFfmpegSilenceDetect(clipRes.data.mediaPath, th, minS);
        analyzedClipDuration = det.duration;
        const off = clipRes.data.startSec - clipRes.data.inPointSec;
        silenceView = det.silences.map((x) => ({ s: x.start, e: x.end, start: x.start + off, end: x.end + off, off: false }));
        waveformPeaks = null;
        try { waveformPeaks = await runFfmpegWaveform(clipRes.data.mediaPath, 190); } catch (e) { /* keep stylized fallback */ }
        refreshSilenceUi();
        toast(`Found ${silenceView.length} silent segments - click a red block to skip it`);
      } catch (e) {
        toast(e.message, true);
      }
    };

    document.getElementById("waveformCanvas").addEventListener("click", (ev) => {
      if (!silenceView.length) return;
      const cv = ev.currentTarget;
      const rect = cv.getBoundingClientRect();
      const t = ((ev.clientX - rect.left) / rect.width) * analyzedClipDuration;
      const hit = silenceView.find((x) => t >= x.s && t <= x.e);
      if (hit) {
        hit.off = !hit.off;
        refreshSilenceUi();
      }
    });

    document.getElementById("btnCutSilence").onclick = async () => {
      const active = silenceView.filter((x) => !x.off);
      if (!active.length) return toast("Click Analyze Clip first", true);
      const pad = Number(document.getElementById("rngPadding").value);
      const trimmed = active
        .map((seg) => ({ start: seg.start + pad, end: seg.end - pad }))
        .filter((seg) => seg.end > seg.start + 0.08);
      const r = await evalPpro(`MediaLabPPRO.cutSilences(${JSON.stringify(JSON.stringify(trimmed))})`);
      toast(r.ok ? `Cut ${r.data.cutsMade} silences!` : r.error, !r.ok);
    };

    // Zoom anchor & apply
    document.querySelectorAll(".anchor-btn").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll(".anchor-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        selectedAnchor = { x: Number(b.dataset.x), y: Number(b.dataset.y) };
      };
    });

    // Paste
    document.getElementById("pasteZone").onclick = () => {
      pasteClipboardToPremiere()
        .then((d) => toast(`Pasted ${d.name} on timeline!`))
        .catch((e) => toast(e.message, true));
    };
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && (document.getElementById("tab-media") && document.getElementById("tab-media").classList.contains("active") && document.getElementById("mediaPastePane") && document.getElementById("mediaPastePane").classList.contains("active"))) {
        pasteClipboardToPremiere()
          .then((d) => toast(`Pasted ${d.name} on timeline!`))
          .catch((err) => toast(err.message, true));
      }
    });

    // Stock & MOGRT
    document.getElementById("btnSearchStock").onclick = () => searchStock(false);
    const stockInpEl = document.getElementById("stockQuery");
    if (stockInpEl) {
      stockInpEl.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); searchStock(false); }
      });
    }
    document.getElementById("btnScanMogrt").onclick = scanMogrtFolder;


    // Transitions
    function toSafeMlTransitions(pipeStr) {
      const map = {
        "Cross Dissolve": "ML:Soft Blur Cut",
        "Film Dissolve": "ML:Smooth Blur Fade",
        "Additive Dissolve": "ML:Light Burn",
        "Non-Additive Dissolve": "ML:Soft Blur Cut",
        "Dip to Black": "ML:Black Flash",
        "Dip to White": "ML:White Flash",
        "Morph Cut": "ML:Micro Zoom Pulse",
        "Cross Zoom": "ML:Zoom Blur In",
        "Push": "ML:Whip Pan Left",
        "Slide": "ML:Whip Pan Right"
      };
      const parts = String(pipeStr || "").split("|").map((p) => p.trim()).filter(Boolean);
      const safe = parts.map((p) => p.startsWith("ML:") ? p : (map[p] || "ML:Soft Blur Cut"));
      return Array.from(new Set(safe)).join("|");
    }

    document.getElementById("btnAutoTransitions").onclick = async () => {
      const names = document.getElementById("selTransition").value;
      const safeChk = document.getElementById("chkSafeNoHandles");
      const dur = Number(document.getElementById("numTransDur").value || 0.5);
      const track = Number(document.getElementById("selTransTrack").value);
      const audio = document.getElementById("chkAudioFade").checked;
      const covEl = document.getElementById("selTransCoverage");
      const cov = covEl ? Number(covEl.value || 1) : 1;

      // ROOT FIX: Safe No-Handles Mode uses ultra-fast transparent Overlay clips on track above (100% visible, 0 handles!)
      const trSource = document.getElementById("selTransSource")?.value || "premiere";
      if (trSource === "premiere" && safeChk && safeChk.checked && typeof MLTransitions !== "undefined") {
        try {
          const baseTrack = track >= 0 ? track : 0;
          const overlayTrack = baseTrack + 1;
          const low = String(names || "").toLowerCase();
          let pickIds = [];
          if (low.indexOf("black") !== -1) pickIds = ["Soft Black Dip"];
          else if (low.indexOf("white") !== -1 || low.indexOf("flash") !== -1) pickIds = ["Soft White Flash"];
          else if (low.indexOf("film") !== -1 || low.indexOf("burn") !== -1 || low.indexOf("leak") !== -1) pickIds = ["Warm Film Leak"];
          else if (low.indexOf("push") !== -1 || low.indexOf("slide") !== -1 || low.indexOf("wipe") !== -1 || low.indexOf("whip") !== -1) pickIds = ["Smooth Clean Wipe"];
          else if (low.indexOf("|") !== -1) pickIds = ["Soft Black Dip", "Warm Film Leak", "Smooth Clean Wipe"];
          else pickIds = ["Soft Black Dip"];

          const styles = pickIds.map((nm) => MLTransitions.styles.find((s) => s.name === nm) || MLTransitions.styles[0]);
          toast("جاري تجهيز انتقالات شفافة بدون Handles...");
          const files = [];
          for (let i = 0; i < styles.length; i++) {
            files.push(await renderFastTransitionOverlay(styles[i], { dur, res: { W: 1280, H: 720 }, fps: 30 }));
          }
          const r = await evalPpro(`MediaLabPPRO.placeOverlaysAtCuts(${JSON.stringify(files.join("|"))}, ${overlayTrack}, ${baseTrack}, ${dur}, ${cov})`);
          if (!r.ok) toast(r.error, true);
          else toast(`✅ تم إضافة ${r.data.placed} انتقال شفاف على V${overlayTrack + 1} (بدون إظهار الأجزاء المقصوصة)!`);
        } catch (e) {
          toast(e.message, true);
        }
        return;
      }

      toast("Adding transitions...");
      const r = await executeBridgeAction("add_transitions", { transitions: names, durationSec: dur, trackIndex: track, audioCrossfade: audio, coverageRatio: cov }, true);
      toast(r.ok ? `Added ${r.data.added} transitions${r.data.failed ? ` (${r.data.failed} skipped)` : ""}` : r.error, !r.ok);
    };

    const btnRemAllTr = document.getElementById("btnRemoveAllTransitions");
    if (btnRemAllTr) {
      btnRemAllTr.onclick = async () => {
        const track = Number(document.getElementById("selTransTrack").value);
        toast("جاري مسح كل الانتقالات...");
        let r = await evalPpro(`MediaLabPPRO.removeAllTransitions(${track})`);
        if (r.ok && r.data && r.data.removed === 0 && track >= 0) {
          r = await evalPpro("MediaLabPPRO.removeAllTransitions(-1)");
        }
        toast(r.ok ? `✅ تم مسح ${r.data.removed} انتقالة بنجاح` : r.error, !r.ok);
      };
    }

    // Auto random zoom on images (+ remove all zoom)
    document.getElementById("btnAutoZoomImages").onclick = async () => {
      const zoom = Number(document.getElementById("numImgZoom").value || 116);
      const drift = Number(document.getElementById("numImgDrift").value || 3);
      const track = Number(document.getElementById("numImgTrack").value);
      const randomEl = document.getElementById("chkImgZoomRandom");
      const randomMode = randomEl ? randomEl.checked : true;
      const r = await executeBridgeAction("auto_zoom_images", { zoomPct: zoom, driftPct: drift, trackIndex: track, randomMode }, true);
      toast(r.ok ? `✅ تم تطبيق زووم ${randomMode ? "عشوائي " : ""}على ${r.data.animated} صورة` : r.error, !r.ok);
    };
    const btnRmAutoZoom = document.getElementById("btnRemoveAllAutoZoom");
    if (btnRmAutoZoom) btnRmAutoZoom.onclick = async () => {
      const track = Number(document.getElementById("numImgTrack").value);
      const r = await executeBridgeAction("remove_all_auto_zoom", { trackIndex: track }, true);
      toast(r.ok ? `✅ تم إزالة الزوم من ${r.data.cleared} كليب/صورة` : r.error, !r.ok);
    };

    // Effects + looks
    document.getElementById("btnApplyEffect").onclick = async () => {
      const r = await executeBridgeAction("apply_effect", { effectName: document.getElementById("selEffect").value }, true);
      toast(r.ok ? `${r.data.effect} applied to ${r.data.applied} clip(s)` : r.error, !r.ok);
    };
    const LOOKS = {
      cinematic: { exposure: -0.2, contrast: 25, saturation: 90, temperature: -12 },
      warm: { contrast: 10, saturation: 105, temperature: 25 },
      cool: { contrast: 10, saturation: 100, temperature: -25 },
      vivid: { contrast: 15, saturation: 135 },
      bw: { contrast: 20, saturation: 0 }
    };
    document.querySelectorAll(".look-btn").forEach((b) => {
      b.onclick = async () => {
        const r = await executeBridgeAction("apply_color_grade", LOOKS[b.dataset.look], true);
        toast(r.ok ? `Look applied to ${r.data.appliedCount} clip(s)` : r.error, !r.ok);
      };
    });

    // SRT
    document.getElementById("txtSrtContent").addEventListener("input", updateSrtInfo);
    document.getElementById("btnBrowseSrt").onclick = () => {
      browseForFile("Choose SRT file", ["srt"], (p) => { document.getElementById("txtSrtPath").value = p; loadSrtPath(p); });
    };
    document.getElementById("btnLoadSrt").onclick = () => loadSrtPath(document.getElementById("txtSrtPath").value.trim());
    function loadSrtPath(p) {
      try {
        if (!p || !fs.existsSync(p)) return toast("SRT file not found", true);
        document.getElementById("txtSrtContent").value = fs.readFileSync(p, "utf8");
        updateSrtInfo();
      } catch (e) { toast(e.message, true); }
    }
    document.getElementById("btnImportSrt").onclick = () => importSrtFromUi().catch((e) => toast(e.message, true));

    // MOGRT
    document.getElementById("txtMogrtSearch").addEventListener("input", renderMogrtGrid);
    const savedMogrt = getSettings().mogrtFolder;
    if (savedMogrt) {
      document.getElementById("txtMogrtFolder").value = savedMogrt;
      try { scanMogrtFolder(); } catch (e) {}
    }

    // Interactive Smart Zoom Focus Point Picker + Apply & Remove buttons
    let zoomFocusX = 0.5;
    let zoomFocusY = 0.5;
    const updateZoomFocusUi = (x, y) => {
      zoomFocusX = Math.max(0.05, Math.min(0.95, x));
      zoomFocusY = Math.max(0.05, Math.min(0.95, y));
      const dot = document.getElementById("zoomFocusDot");
      const lbl = document.getElementById("valZoomFocus");
      if (dot) { dot.style.left = `${Math.round(zoomFocusX * 100)}%`; dot.style.top = `${Math.round(zoomFocusY * 100)}%`; }
      if (lbl) lbl.textContent = `${Math.round(zoomFocusX * 100)}% × ${Math.round(zoomFocusY * 100)}%`;
    };
    const focusPad = document.getElementById("zoomFocusPad");
    if (focusPad) {
      focusPad.addEventListener("click", (ev) => {
        const rect = focusPad.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          updateZoomFocusUi((ev.clientX - rect.left) / rect.width, (ev.clientY - rect.top) / rect.height);
        }
      });
    }
    const btnResetFocus = document.getElementById("btnResetZoomFocus");
    if (btnResetFocus) btnResetFocus.onclick = () => updateZoomFocusUi(0.5, 0.5);

    const addZoomBtn = document.getElementById("btnAddZoom");
    if (addZoomBtn) addZoomBtn.onclick = async () => {
      const scale = Number(document.getElementById("rngZoomScale").value || 135);
      const dur = Number(document.getElementById("numZoomDuration").value || 2.5);
      const ease = document.getElementById("selZoomEase").value || "smooth";
      const track = Number(document.getElementById("numZoomTrack").value);
      const useAdj = document.getElementById("chkZoomAdjustment").checked;
      const r = await executeBridgeAction("add_smart_zoom", {
        scale, durationSec: dur, easeType: ease, trackIndex: track,
        posX: zoomFocusX, posY: zoomFocusY, useAdjustmentLayer: useAdj
      }, true);
      toast(r.ok ? `✅ تم تطبيق الزووم (${scale}% عند ${Math.round(zoomFocusX*100)}%×${Math.round(zoomFocusY*100)}%)` : r.error, !r.ok);
    };
    const btnRemoveSmartZoom = document.getElementById("btnRemoveSmartZoom");
    if (btnRemoveSmartZoom) btnRemoveSmartZoom.onclick = async () => {
      const track = Number(document.getElementById("numZoomTrack").value);
      const r = await executeBridgeAction("remove_smart_zoom", { trackIndex: track }, true);
      toast(r.ok ? `✅ تم إزالة الزووم من ${r.data.cleared} كليب` : r.error, !r.ok);
    };

    // Transitions catalogue (50) + live availability check
    buildTransitionSelect(null);
    setTimeout(refreshTransitionAvailability, 1500);
    document.querySelector('[data-tab="fx"]').addEventListener("click", () => setTimeout(refreshTransitionAvailability, 50));

    // Titles & lower thirds
    const fl = document.getElementById("gfxFonts");
    MLGraphics.fonts.forEach((f) => { const o = document.createElement("option"); o.value = f; fl.appendChild(o); });
    const setKind = (k) => {
      GFX.kind = k;
      document.getElementById("gfxKindTitle").classList.toggle("btn-primary", k === "title");
      document.getElementById("gfxKindLower").classList.toggle("btn-primary", k === "lower");
      buildGfxGrid();
    };
    document.getElementById("gfxKindTitle").onclick = () => setKind("title");
    document.getElementById("gfxKindLower").onclick = () => setKind("lower");
    ["gfxText", "gfxSub", "gfxFont", "gfxDur"].forEach((id) => document.getElementById(id).addEventListener("input", repaintGfxSoon));
    const gfxPosEl = document.getElementById("gfxPos");
    if (gfxPosEl) gfxPosEl.addEventListener("change", repaintGfxSoon);
    const chkNoSideEl = document.getElementById("chkGfxNoSide");
    if (chkNoSideEl) chkNoSideEl.addEventListener("change", repaintGfxSoon);
    const readColors = () => { GFX.colors = { c1: gv("gfxC1"), c2: gv("gfxC2"), c3: gv("gfxC3") }; repaintGfxSoon(); };
    ["gfxC1", "gfxC2", "gfxC3"].forEach((id) => document.getElementById(id).addEventListener("input", readColors));
    document.getElementById("btnGfxResetColors").onclick = () => {
      GFX.colors = null;
      const st = GFX.selected ? MLGraphics.byId(GFX.selected) : null;
      if (st) syncGfxColorPickersToStyle(st);
      repaintGfxSoon();
      toast("تمت استعادة ألوان القالب الأصلية");
    };
    document.querySelector('[data-tab="gfx"]').addEventListener("click", () => {
      if (!document.getElementById("gfxGrid").children.length) setKind("lower");
    });
    let lastRenderedGfxFile = "";
    const btnRenderDrag = document.getElementById("btnRenderDragGraphic");
    const gfxDragBox = document.getElementById("gfxDragBox");
    const gfxDragLabel = document.getElementById("gfxDragLabel");
    const btnOpenGfxFolder = document.getElementById("btnOpenGfxFolder");
    if (btnRenderDrag) {
      btnRenderDrag.onclick = async () => {
        if (!GFX.selected) return toast("Pick a style first", true);
        try {
          toast("Rendering for drag...");
          const r = await renderGraphic(GFX.selected, { dragOnly: true });
          if (r && r.ok && r.data && r.data.file) {
            lastRenderedGfxFile = r.data.file;
            await evalPpro(`MediaLabPPRO.importMediaToBin(${JSON.stringify(lastRenderedGfxFile)})`);
            if (gfxDragBox) gfxDragBox.style.display = "block";
            if (gfxDragLabel) gfxDragLabel.textContent = "📥 جاهز في مجلد MediaLab Assets بالبروجيكت: " + path.basename(lastRenderedGfxFile);
            toast("تم الريندر وإضافته لمجلد MediaLab Assets داخل Project بريمير — اسحبه لأي تراك!");
          }
        } catch (e) { toast(e.message, true); }
      };
    }
    if (gfxDragBox) {
      gfxDragBox.ondragstart = (ev) => {
        if (!lastRenderedGfxFile) return;
        const fileUri = "file:///" + lastRenderedGfxFile.replace(/\\/g, "/");
        try {
          ev.dataTransfer.effectAllowed = "copy";
          ev.dataTransfer.setData("text/uri-list", fileUri);
          ev.dataTransfer.setData("text/plain", lastRenderedGfxFile);
          ev.dataTransfer.setData("DownloadURL", `video/quicktime:${path.basename(lastRenderedGfxFile)}:${fileUri}`);
        } catch (_) {}
      };
    }
    if (btnOpenGfxFolder) {
      btnOpenGfxFolder.onclick = () => {
        if (!lastRenderedGfxFile || !hasNode) return;
        try { cp.execFile("explorer.exe", ["/select," + lastRenderedGfxFile]); } catch (_) {}
      };
    }

    document.getElementById("btnAddGraphic").onclick = async () => {
      if (!GFX.selected) return toast("Pick a style first", true);
      const btn = document.getElementById("btnAddGraphic");
      btn.disabled = true;
      toast("Rendering graphic...");
      try {
        const r = await renderGraphicToTimeline(GFX.selected, {});
        toast(`${r.data.style} added (${r.data.frames} frames)`);
      } catch (e) { toast(e.message, true); }
      btn.disabled = false;
    };

    startLocalBridgeServer();
    refreshProjectInfo();
  }

  window.addEventListener("DOMContentLoaded", initUI);

  // v6: Wire Lower-Third position live preview & external API key links
  window.addEventListener("DOMContentLoaded", () => {
    const posEl = document.getElementById("gfxPos");
    if (posEl) posEl.addEventListener("change", () => {
      document.querySelectorAll("#gfxGrid .gfx-card").forEach((card) => { if (card.dataset.painted) { try { paintGfxHold(card); } catch (_) {} } });
    });
    document.querySelectorAll(".api-key-link").forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        const url = a.getAttribute("data-url");
        if (!url) return;
        try {
          if (typeof csInterface !== "undefined" && csInterface.openURLInDefaultBrowser) {
            csInterface.openURLInDefaultBrowser(url);
          } else {
            window.open(url, "_blank", "noopener,noreferrer");
          }
        } catch (_) {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      });
    });
  });


  // -------------------------------------------------------------------------
  // v9: Voice-to-SRT + Special Highlight Captions (MediaLab SRT Engine)
  // -------------------------------------------------------------------------
  let ML_HIGHLIGHTS = [];

  function parseSrtCuesLocal(srtText) {
    const blocks = String(srtText || "").replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
    const cues = [];
    const toSec = (tc) => {
      const m = /(\d{2}):(\d{2}):(\d{2})[,.](\d{3})/.exec(tc);
      if (!m) return 0;
      return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
    };
    blocks.forEach((b, idx) => {
      const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) return;
      const timeLineIdx = lines[0].includes("-->") ? 0 : 1;
      const tLine = lines[timeLineIdx] || "";
      if (!tLine.includes("-->")) return;
      const parts = tLine.split("-->");
      const start = toSec(parts[0]);
      const end = toSec(parts[1] || parts[0]);
      const text = lines.slice(timeLineIdx + 1).join(" ").trim();
      if (text) cues.push({ id: idx + 1, start, end: Math.max(end, start + 1.0), text });
    });
    return cues;
  }

  function extractLocalHighlightsFromCues(cues, displayDur) {
    const dur = displayDur || 4.0;
    const out = [];
    const catMeta = {
      numbers:      { label: "أرقام وتواريخ", c1: "#F5B700" },
      prices:       { label: "أسعار",        c1: "#10B981" },
      measurements: { label: "مقاسات",       c1: "#22D3EE" },
      people:       { label: "شخصيات",       c1: "#8B5CF6" },
      places_brands:{ label: "أماكن/براند",  c1: "#DE3831" }
    };
    const rePrice = /(?:(?:\$|€|£)\s*\d+[\d,.]*|\b\d+[\d,.]*\s*(?:مليار|مليون|ألف|آلاف)?\s*(?:دولار|جنيه|ريال|درهم|يورو|دينار))/gi;
    const reMeas = /\b\d+[\d,.]*\s*(?:كيلومتر|كم\/س|كم|متر|سم|كيلو|جرام|طن|لتر|ساعة|يوم|سنة|عام|%|بالمئة|بالمائة|km\/h|km|kg|gb|tb)/gi;
    const reYear = /\b(?:1\d{3}|20\d{2})\b/g;
    const rePeople = /(?:الرئيس|الملك|الأمير|السلطان|الدكتور|العالم|القائد|المؤسس)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)?/g;
    const rePlace = /(?:مدينة|دولة|مملكة|جمهورية|شركة|منظمة|جامعة|متحف|قصر|برج)\s+[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)?/g;

    const pushMatch = (cue, text, type) => {
      const clean = String(text || "").trim();
      if (clean.length < 2) return;
      if (out.some((x) => Math.abs(x.start - cue.start) < 2.2 && x.text === clean)) return;
      out.push({
        id: "hl_" + out.length + "_" + cue.id,
        text: clean,
        sub: (catMeta[type] ? catMeta[type].label : "معلومة"),
        type,
        start: Number(cue.start.toFixed(2)),
        end: Number((cue.start + dur).toFixed(2)),
        enabled: true
      });
    };

    cues.forEach((cue) => {
      let m;
      rePrice.lastIndex = 0; while ((m = rePrice.exec(cue.text)) !== null) pushMatch(cue, m[0], "prices");
      reMeas.lastIndex = 0;  while ((m = reMeas.exec(cue.text)) !== null)  pushMatch(cue, m[0], "measurements");
      rePeople.lastIndex = 0;while ((m = rePeople.exec(cue.text)) !== null)pushMatch(cue, m[0], "people");
      rePlace.lastIndex = 0; while ((m = rePlace.exec(cue.text)) !== null) pushMatch(cue, m[0], "places_brands");
      reYear.lastIndex = 0;  while ((m = reYear.exec(cue.text)) !== null)  pushMatch(cue, "عام " + m[0], "numbers");
    });

    // Fallback: if no specific entity matched, pick impactful short phrases evenly across the SRT
    if (out.length === 0 && cues.length > 0) {
      const step = Math.max(1, Math.floor(cues.length / Math.min(8, cues.length)));
      for (let i = 0; i < cues.length; i += step) {
        const words = cues[i].text.split(/\s+/).filter(Boolean);
        if (words.length >= 2) {
          pushMatch(cues[i], words.slice(0, Math.min(4, words.length)).join(" "), "places_brands");
        }
      }
    }
    return out;
  }

  function formatSecBrief(sec) {
    const m = Math.floor(sec / 60);
    const s = (sec % 60).toFixed(1).padStart(4, "0");
    return `${String(m).padStart(2, "0")}:${s}`;
  }

  function renderHighlightList() {
    const box = document.getElementById("hlList");
    const badge = document.getElementById("hlCountBadge");
    if (!box) return;
    if (badge) badge.textContent = `${ML_HIGHLIGHTS.filter((h) => h.enabled).length} / ${ML_HIGHLIGHTS.length}`;
    if (!ML_HIGHLIGHTS.length) {
      box.innerHTML = '<div class="ml-muted">لم يتم استخراج جمل مميزة بعد.</div>';
      return;
    }
    const CAT_COLORS = {
      numbers: "#38BDF8", measurements: "#A855F7", prices: "#10B981",
      people: "#F59E0B", places_brands: "#EC4899", key_concept: "#06B6D4", section_heading: "#DE3831"
    };
    box.innerHTML = "";
    ML_HIGHLIGHTS.forEach((item, idx) => {
      const col = CAT_COLORS[item.type] || "#38BDF8";
      const dur = Math.max(0.5, Number(((item.end || (item.start + 4)) - item.start).toFixed(1)));
      const row = document.createElement("div");
      row.style.cssText = `display:flex;align-items:center;gap:5px;padding:6px;border:1px solid var(--border-color);border-left:3px solid ${col};border-radius:8px;background:var(--bg-toolbar);`;
      row.innerHTML = `
        <input type="checkbox" ${item.enabled ? "checked" : ""} style="width:auto;" />
        <span style="font-family:monospace;font-size:10px;color:${col};font-weight:700;white-space:nowrap;">${formatSecBrief(item.start)} (${dur}s)</span>
        <input type="text" value="${escapeHtml(item.text)}" style="flex:1;padding:3px 6px;font-size:11px;" />
        <button type="button" class="btn btn-soft hl-del-btn" style="padding:2px 6px;font-size:10px;" title="حذف">✕</button>
      `;
      const chk = row.querySelector('input[type="checkbox"]');
      const txt = row.querySelector('input[type="text"]');
      const del = row.querySelector('.hl-del-btn');
      chk.onchange = () => {
        item.enabled = chk.checked;
        if (badge) badge.textContent = `${ML_HIGHLIGHTS.filter((h) => h.enabled).length} / ${ML_HIGHLIGHTS.length}`;
      };
      txt.oninput = () => { item.text = txt.value; };
      del.onclick = () => {
        ML_HIGHLIGHTS.splice(idx, 1);
        renderHighlightList();
      };
      box.appendChild(row);
    });
  }

  function populateHighlightStyleSelect() {
    const hlStyles = MLGraphics.styles.filter((s) => s.kind !== "title");
    const titleStyles = MLGraphics.styles.filter((s) => s.kind === "title");
    const allHl = hlStyles.length ? hlStyles : MLGraphics.styles;
    const allTitles = titleStyles.length ? titleStyles : MLGraphics.styles;

    const fillSelect = (id, list, preferredId) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = "";
      list.forEach((st, idx) => {
        const opt = document.createElement("option");
        opt.value = st.id;
        opt.textContent = `#${idx + 1} ${st.name}`;
        sel.appendChild(opt);
      });
      if (prev && list.some((x) => x.id === prev)) sel.value = prev;
      else if (preferredId && list.some((x) => x.id === preferredId)) sel.value = preferredId;
    };

    fillSelect("selHighlightStyle", allHl, "lower-1");
    fillSelect("selHeadingStyle", allTitles, allTitles[0] ? allTitles[0].id : "");
    fillSelect("selGfxSyncHighlight", allHl, "lower-1");
    fillSelect("selGfxSyncHeading", allTitles, allTitles[0] ? allTitles[0].id : "");
  }

  function syncGfxSrtBadge() {
    const badge = document.getElementById("gfxSrtSyncBadge");
    if (!badge) return;
    const active = ML_HIGHLIGHTS.filter((h) => h.enabled && h.text && h.text.trim());
    const headings = active.filter((h) => h.type === "section_heading").length;
    const highlights = active.length - headings;
    badge.textContent = `📌 ${headings} عناوين • ✨ ${highlights} مميز`;
  }

  function getMcpServerDir() {
    try {
      const pf = path.join(csInterface.getSystemPath(SystemPath.EXTENSION), "mcp-path.txt");
      if (fs.existsSync(pf)) {
        const sp = fs.readFileSync(pf, "utf8").trim();
        if (sp) return path.dirname(sp);
      }
    } catch (_) {}
    return "C:\\MediaLab-Premiere-AI\\mcp-server";
  }

  async function transcribeVoiceWithWhisperTiny(file, onStatus) {
    if (!hasNode) throw new Error("Whisper Tiny يعمل داخل Premiere Pro فقط.");
    const mcpDir = getMcpServerDir();
    const scriptPath = path.join(mcpDir, "whisper-transcribe.mjs");
    if (!fs.existsSync(scriptPath)) {
      throw new Error("ملف whisper-transcribe.mjs غير موجود. شغّل 1-Install-MediaLab-Premiere.bat أولاً.");
    }
    let inputPath = (file && file.path && fs.existsSync(file.path)) ? file.path : "";
    let tempFile = "";
    if (!inputPath) {
      const ext = path.extname(file.name || "") || ".mp3";
      tempFile = path.join(getAssetsDir("Temp"), `whisper_in_${Date.now()}${ext}`);
      const buf = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(tempFile, buf);
      inputPath = tempFile;
    }
    const langSel = document.getElementById("selVoiceLang") ? document.getElementById("selVoiceLang").value : "ar";
    const ffBin = getSettings().ffmpegPath || "ffmpeg";

    return await new Promise((resolve, reject) => {
      const proc = cp.spawn(resolveBundledNodeBin(), [scriptPath, inputPath, langSel, ffBin], { cwd: mcpDir });
      let stdout = "";
      let stderr = "";
      proc.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
      proc.stderr.on("data", (d) => {
        const chunk = d.toString("utf8");
        stderr += chunk;
        chunk.split(/\r?\n/).forEach((line) => {
          if (line.startsWith("PROGRESS:") && onStatus) {
            onStatus(line.replace("PROGRESS:", "").trim());
          }
        });
      });
      proc.on("error", (e) => {
        if (tempFile) try { fs.unlinkSync(tempFile); } catch (_) {}
        reject(new Error("تعذر تشغيل Node.js لـ Whisper Tiny: " + e.message));
      });
      proc.on("close", (code) => {
        if (code === 2) {
          // Auto-install @xenova/transformers automatically so user never gets stuck!
          if (onStatus) onStatus("تثبيت Whisper Tiny تلقائياً...");
          toast("⏳ جاري تثبيت حزمة Whisper Tiny تلقائياً لأول مرة (دقيقة واحدة)...");
          const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
          cp.execFile(npmCmd, ["install", "@xenova/transformers", "--no-audit", "--no-fund"], { cwd: mcpDir, maxBuffer: 10 * 1024 * 1024 }, (iErr, _so, iSe) => {
            if (iErr) {
              if (tempFile) try { fs.unlinkSync(tempFile); } catch (_) {}
              return reject(new Error("تعذر تثبيت Whisper Tiny تلقائياً. تأكد من اتصال الإنترنت وتثبيت Node.js: " + (iSe || iErr.message).slice(-180)));
            }
            // Retry transcription automatically right after install!
            if (onStatus) onStatus("جاري التفريغ...");
            const retry = cp.spawn(resolveBundledNodeBin(), [scriptPath, inputPath, langSel, ffBin], { cwd: mcpDir });
            let rOut = "", rErr = "";
            retry.stdout.on("data", (d) => { rOut += d.toString("utf8"); });
            retry.stderr.on("data", (d) => {
              const ch = d.toString("utf8"); rErr += ch;
              ch.split(/\r?\n/).forEach((ln) => { if (ln.startsWith("PROGRESS:") && onStatus) onStatus(ln.replace("PROGRESS:", "").trim()); });
            });
            retry.on("close", (rc) => {
              if (tempFile) try { fs.unlinkSync(tempFile); } catch (_) {}
              if (rc !== 0) {
                const el = rErr.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:")) || rErr.slice(-240);
                return reject(new Error(el.replace(/^ERROR:\s*/, "").trim() || "فشل تفريغ الصوت بـ Whisper Tiny."));
              }
              const cl = rOut.trim();
              if (!cl) return reject(new Error("لم يرجع Whisper Tiny أي نص."));
              resolve(cl);
            });
          });
          return;
        }
        if (tempFile) try { fs.unlinkSync(tempFile); } catch (_) {}
        if (code !== 0) {
          const errLine = stderr.split(/\r?\n/).reverse().find((l) => l.startsWith("ERROR:")) || stderr.slice(-240);
          return reject(new Error(errLine.replace(/^ERROR:\s*/, "").trim() || "فشل تفريغ الصوت بـ Whisper Tiny."));
        }
        const clean = stdout.trim();
        if (!clean) return reject(new Error("لم يرجع Whisper Tiny أي نص."));
        resolve(clean);
      });
    });
  }

  async function transcribeVoiceToSrt(file) {
    const s = getSettings();
    if (!s.keyGemini) throw new Error("أضف مفتاح Google Gemini API في الإعدادات (⚙) أولاً.");
    const buf = await file.arrayBuffer();
    const b64 = Buffer.from(buf).toString("base64");
    const mime = file.type || "audio/mp3";
    const langSel = document.getElementById("selVoiceLang") ? document.getElementById("selVoiceLang").value : "ar";
    const langHint = langSel === "ar" ? "Arabic" : (langSel === "en" ? "English" : "the spoken language");
    const prompt = `Transcribe this audio in ${langHint} and output ONLY valid SRT subtitle format (numbered cues with HH:MM:SS,mmm --> HH:MM:SS,mmm timestamps and concise readable phrases). Do not include markdown fences or extra commentary.`;

    const gRes = await callGeminiWithFailover(
      [{ text: prompt }, { inline_data: { mime_type: mime, data: b64 } }],
      s.keyGemini
    );
    let outText = gRes.text || "";
    outText = outText.replace(/```srt\s*/gi, "").replace(/```/g, "").trim();
    if (!outText) throw new Error("Empty SRT returned from Gemini.");
    return outText;
  }

  function cleanHighlightTextV47(rawText) {
    if (!rawText) return "";
    let text = String(rawText).trim();
    for (let pass = 0; pass < 3; pass++) {
      text = text.replace(/^[★*•#\-–—~`]+\s*/, "").replace(/\s*[★*•#\-–—~`]+$/, "");
      text = text.replace(/^[\[(【〔]\s*(?:شخص|شخصية|أشخاص|person|people|name|اسم|رقم|أرقام|number|numbers|سعر|أسعار|price|prices|قياس|measurement|مكان|علامة|place|brand|برسون|نمبر|مميز|عنوان)\s*[\])】〕]\s*[:：\-–—]?\s*/gi, "");
      text = text.replace(/^(?:person|people|name|برسون|بيرسون|شخص|شخصية|الاسم|اسم|number|numbers|نمبر|رقم|أرقام|price|prices|سعر|مبلغ|measurement|قياس|place|brand|مكان|علامة|key_concept|section_heading)[\s:：\-–—|]+/gi, "");
      text = text.replace(/^["'«“‘]+|["'»”’]+$/g, "").trim();
    }
    return text;
  }

  function getSelectedHighlightCategoriesV47() {
    const pills = document.querySelectorAll("#hlCatFilters .lib-pill.active");
    if (!pills.length) return ["numbers", "measurements", "prices", "people", "places_brands", "key_concept", "section_heading"];
    return Array.from(pills).map((p) => p.dataset.cat).filter(Boolean);
  }

  async function extractHighlightsWithGeminiAI(cues) {
    const s = getSettings();
    if (!s.keyGemini) throw new Error("أضف مفتاح Google Gemini API في الإعدادات (⚙) أولاً.");
    const allowedCats = getSelectedHighlightCategoriesV47();
    const hlDur = Math.max(1.5, Number(gv("numHlDuration")) || 4.0);
    const compact = cues.map((c) => `[${c.start.toFixed(2)}s] ${c.text}`).join("\n");
    const prompt = `You are MediaLab SRT Highlight Extractor. From these timestamped transcript cues, extract up to 16 impactful short phrases for on-screen documentary highlight callouts.
ONLY extract items belonging to these allowed categories: ${allowedCats.join(", ")}.
Return ONLY a valid JSON array (no markdown): [{"text":"bare clean phrase (NO category prefix like person: or رقم:)","start":12.5,"type":"${allowedCats.join("|")}"}].
Keep each "text" <= 5 words in the original language and set "start" to the exact second the phrase is spoken.\n\n${compact}`;
    setHighlightProgressV35(15, "جاري استخراج الكابشن المميز بالذكاء الاصطناعي...");
    let _hlTickPct = 15;
    const _hlTicker = setInterval(() => {
      _hlTickPct = Math.min(88, _hlTickPct + 7);
      setHighlightProgressV35(_hlTickPct, "جاري تحليل النص واستخراج الكابشن المميز...");
    }, 650);
    let _gRes;
    try {
      _gRes = await callGeminiWithFailover(prompt, s.keyGemini);
    } finally {
      clearInterval(_hlTicker);
    }
    setHighlightProgressV35(95, "جاري تجهيز قائمة الكابشن المميز...");
    const raw = _gRes.text.replace(/```json\s*|```/gi, "").trim();
    const arr = JSON.parse(raw);
    const _hlOut = (Array.isArray(arr) ? arr : []).map((x, i) => ({
      id: "hl_ai_" + Date.now() + "_" + i,
      text: cleanHighlightTextV47(x.text || ""),
      sub: "",
      type: allowedCats.includes(x.type) ? x.type : allowedCats[0],
      start: Math.max(0, Number(x.start) || 0),
      end: Math.max(0, Number(x.start) || 0) + hlDur,
      enabled: true
    })).filter((x) => x.text);
    return resolveSequentialHighlightsV47(_hlOut, hlDur);
  }

  async function applyHighlightsWithTemplate(styleId, trackIndex, opts) {
    await ensureFreshProjectDir();
    const o = opts || {};
    const hlDur = Math.max(1.5, Number(gv("numHlDuration")) || 4.0);
    const activeRaw = ML_HIGHLIGHTS.filter((h) => h.enabled && h.text && h.text.trim());
    if (!activeRaw.length) throw new Error("استخرج الكابشن المميز وحدد جملة واحدة على الأقل في تبويب SRT.");
    const active = resolveSequentialHighlightsV47(activeRaw, hlDur);

    const hlMode = o.hlMode || (document.getElementById("selHlMixMode") ? document.getElementById("selHlMixMode").value : "single");
    const headMode = o.headMode || (document.getElementById("selHeadingMixMode") ? document.getElementById("selHeadingMixMode").value : "single");
    const autoMixHl = o.autoMixHl !== undefined ? !!o.autoMixHl : (hlMode === "automix" || hlMode === "custom");
    const autoMixHead = o.autoMixHead !== undefined ? !!o.autoMixHead : (headMode === "automix" || headMode === "custom");

    const selHlEl = document.getElementById("selHighlightStyle");
    const uiHlIds = selHlEl ? Array.from(selHlEl.options).map((op) => op.value).filter(Boolean) : [];
    const customHlIds = Array.isArray(o.customHlIds) ? o.customHlIds : Array.from(document.querySelectorAll("#hlCustomPoolBox input:checked")).map((i) => i.value);
    const chosenHlPoolIds = (hlMode === "custom" && customHlIds.length) ? customHlIds : uiHlIds;
    const hlMixPool = chosenHlPoolIds.map((id) => MLGraphics.byId(id)).filter(Boolean);

    const selHeadEl = document.getElementById("selHeadingStyle");
    const uiHeadIds = selHeadEl ? Array.from(selHeadEl.options).map((op) => op.value).filter(Boolean) : [];
    const customHeadIds = Array.isArray(o.customHeadIds) ? o.customHeadIds : Array.from(document.querySelectorAll("#headCustomPoolBox input:checked")).map((i) => i.value);
    const chosenHeadPoolIds = (headMode === "custom" && customHeadIds.length) ? customHeadIds : uiHeadIds;
    const titlePool = chosenHeadPoolIds.length
      ? chosenHeadPoolIds.map((id) => MLGraphics.byId(id)).filter(Boolean)
      : MLGraphics.styles.filter((s) => s.kind === "title");

    const chosenHlSt = MLGraphics.byId(styleId) || MLGraphics.styles[0];
    const headSelEl = document.getElementById("selHeadingStyle");
    const chosenHeadId = o.headingStyleId || (headSelEl ? headSelEl.value : "");
    const chosenHeadSt = MLGraphics.byId(chosenHeadId) || (titlePool[0] || chosenHlSt);

    const bar = document.getElementById("hlProgress") || document.getElementById("gfxProgress");
    const res = gfxResolution();
    const fps = Number(gv("gfxFps")) || 30;
    const bin = getSettings().ffmpegPath || "ffmpeg";
    const posEl = document.getElementById("selHlPos") || document.getElementById("gfxPos");
    const posVal = posEl ? posEl.value : "right";
    const fontVal = gv("gfxFont") || "Cairo";

    const ML_SRT_COLORS = {
      numbers: "#38BDF8",
      measurements: "#A855F7",
      prices: "#10B981",
      people: "#F59E0B",
      places_brands: "#EC4899",
      key_concept: "#06B6D4",
      section_heading: "#DE3831"
    };

    let headIdx = 0;
    let hlIdx = 0;

    for (let i = 0; i < active.length; i++) {
      const h = active[i];
      const isHeading = h.type === "section_heading";
      let st;
      if (isHeading) {
        st = (autoMixHead && titlePool.length) ? titlePool[headIdx % titlePool.length] : chosenHeadSt;
        headIdx++;
      } else {
        st = (autoMixHl && hlMixPool.length) ? hlMixPool[hlIdx % hlMixPool.length] : chosenHlSt;
        hlIdx++;
      }

      const itemDur = Math.max(0.6, Number(((h.end || (h.start + hlDur)) - h.start).toFixed(3)));
      const timing = MLGraphics.defaultTiming(st.kind, itemDur);
      timing.D = itemDur;
      timing.I = Math.min(timing.I || 0.55, itemDur * 0.28);
      timing.O = Math.min(timing.O || 0.45, itemDur * 0.25);
      const frames = Math.max(10, Math.round(itemDur * fps));

      const _clipBasePct = Math.round((i / active.length) * 100);
      setHighlightProgressV35(_clipBasePct, `جاري تجهيز الكابشن ${i + 1} من ${active.length}: ${cleanHighlightTextV47(h.text).slice(0, 24)}`);
      const _btnApplyLive = document.getElementById("btnApplyHighlights");
      if (_btnApplyLive) _btnApplyLive.textContent = `🚀 جاري التنفيذ... ${_clipBasePct}% (${i + 1}/${active.length})`;
      const outFolder = isHeading ? "Titles" : "Highlights";
      const out = path.join(getAssetsDir(outFolder), `${isHeading ? "title" : "hl"}_${st.id}_${Date.now()}_${i}.mov`);
      const ff = spawnSafeAlphaMovFfmpeg(bin, res.W, res.H, fps, out);
      let ffErr = "";
      ff.stderr.on("data", (d) => (ffErr += d));
      const done = new Promise((resolve, reject) => {
        ff.on("error", (e) => reject(new Error("FFmpeg not found: " + e.message)));
        ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error("FFmpeg failed: " + ffErr.slice(-200)))));
      });
      const cv = document.createElement("canvas"); cv.width = res.W; cv.height = res.H;
      const c2 = cv.getContext("2d", { willReadFrequently: true });
      const catColor = ML_SRT_COLORS[h.type] || "#38BDF8";
      const _noSideHl = isNoSideTemplatesV35();
      const raw = { text: cleanHighlightTextV47(h.text), sub: _noSideHl ? "" : (h.sub || ""), noSide: _noSideHl, font: fontVal, position: posVal, c1: catColor };
      if (GFX.colors) { raw.c1 = GFX.colors.c1; raw.c2 = GFX.colors.c2; raw.c3 = GFX.colors.c3; }
      let holdBuf = null;
      const hS = timing.I + 0.05, hE = Math.max(hS, itemDur - timing.O - 0.05);
      for (let f = 0; f < frames; f++) {
        const ts = f / fps;
        let buf;
        if (ts > hS && ts < hE && holdBuf) {
          buf = holdBuf;
        } else {
          MLGraphics.render(cv, st, raw, ts, timing);
          const id = c2.getImageData(0, 0, res.W, res.H);
          buf = Buffer.from(id.data.buffer, id.data.byteOffset, id.data.byteLength);
          if (ts > hS && ts < hE) holdBuf = Buffer.from(buf);
        }
        await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
      }
      try { if (ff && ff.stdin && !ff.stdin.destroyed) ff.stdin.end(); } catch (_) {}
      await done;
      const ins = await evalPpro(`MediaLabPPRO.insertMediaAtTime(${JSON.stringify(out)}, ${trackIndex}, ${h.start}, false)`);
      if (!ins.ok) throw new Error(ins.error);
      const _doneClipPct = Math.round(((i + 1) / active.length) * 100);
      setHighlightProgressV35(_doneClipPct, `تم إدراج ${i + 1} من ${active.length} كابشن مميز`);
      const _btnApplyStep = document.getElementById("btnApplyHighlights");
      if (_btnApplyStep) _btnApplyStep.textContent = `🚀 جاري التنفيذ... ${_doneClipPct}% (${i + 1}/${active.length})`;
    }
    setHighlightProgressV35(100, `✅ تم إضافة ${active.length} كابشن مميز على التايم لاين`);
    const _btnApplyDone = document.getElementById("btnApplyHighlights");
    if (_btnApplyDone) _btnApplyDone.textContent = "🚀 تطبيق الكابشن المميز في قوالب الإضافة على التايم لاين (4 ثواني)";
    return { total: active.length, headings: headIdx, highlights: hlIdx };
  }

  window.addEventListener("DOMContentLoaded", () => {
    populateHighlightStyleSelect();
    const selHl = document.getElementById("selHighlightStyle");
    const btnGfxSync = document.getElementById("btnGfxApplySrtAll");
    if (btnGfxSync) {
      btnGfxSync.addEventListener("click", async () => {
        const hlId = document.getElementById("selGfxSyncHighlight")?.value || (selHl ? selHl.value : "");
        const headId = document.getElementById("selGfxSyncHeading")?.value || "";
        const mixHead = !!document.getElementById("chkGfxSyncMixHeadings")?.checked;
        const mixHl = !!document.getElementById("chkGfxSyncMixHl")?.checked;
        const tr = Number(document.getElementById("gfxTrack")?.value || 1);
        try {
          btnGfxSync.disabled = true;
          toast("🎬 جاري تطبيق العناوين والكابشن المميز على التايم لاين...");
          const gHeadMode = document.getElementById("selGfxHeadMixMode") ? document.getElementById("selGfxHeadMixMode").value : "single";
          const gHlMode = document.getElementById("selGfxHlMixMode") ? document.getElementById("selGfxHlMixMode").value : "single";
          const gCustomHead = Array.from(document.querySelectorAll("#gfxHeadCustomPoolBox input:checked")).map((i) => i.value);
          const gCustomHl = Array.from(document.querySelectorAll("#gfxHlCustomPoolBox input:checked")).map((i) => i.value);
          const res = await applyHighlightsWithTemplate(hlId, tr, {
            headingStyleId: headId,
            headMode: gHeadMode,
            hlMode: gHlMode,
            customHeadIds: gCustomHead,
            customHlIds: gCustomHl,
            autoMixHead: gHeadMode === "automix" || gHeadMode === "custom",
            autoMixHl: gHlMode === "automix" || gHlMode === "custom"
          });
          toast(`✅ تم إدراج ${res.headings} عنوان و ${res.highlights} كابشن مميز بنجاح!`);
        } catch (e) {
          toast(e.message, true);
        } finally {
          btnGfxSync.disabled = false;
        }
      });
    }

    const selEngine = document.getElementById("selVoiceEngine");
    const updateVoiceEngineUi = () => {
      const eng = selEngine ? selEngine.value : "whisper-tiny";
      const stBadge = document.getElementById("voiceSrtStatus");
      const hint = document.getElementById("voiceEngineHint");
      if (stBadge) stBadge.textContent = eng === "whisper-tiny" ? "Whisper Tiny" : "Gemini AI";
      if (hint) {
        hint.textContent = eng === "whisper-tiny"
          ? "Whisper Tiny يعمل محلياً على جهازك (يحمّل النموذج ~41MB أول مرة فقط)."
          : "يرفع الفويس ويستخرج ملف SRT بالتوقيتات الدقيقة باستخدام مفتاح Gemini API.";
      }
    };
    if (selEngine) selEngine.addEventListener("change", updateVoiceEngineUi);

    async function extractTextFromDocxFile(file) {
      const name = String(file.name || "").toLowerCase();
      if (!name.endsWith(".docx")) return await file.text();
      if (!hasNode) throw new Error("قراءة ملفات Word (.docx) تعمل داخل Premiere Pro فقط.");
      let fp = (file.path && fs.existsSync(file.path)) ? file.path : "";
      let tmp = "";
      if (!fp) {
        tmp = path.join(getAssetsDir("Temp"), `script_${Date.now()}.docx`);
        fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
        fp = tmp;
      }
      const psScript = `
        [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $z = [System.IO.Compression.ZipFile]::OpenRead($env:ML_DOCX_PATH)
        $entry = $z.GetEntry("word/document.xml")
        $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
        $xmlText = $sr.ReadToEnd()
        $sr.Close(); $z.Dispose()
        [xml]$doc = $xmlText
        $ns = New-Object System.Xml.XmlNamespaceManager($doc.NameTable)
        $ns.AddNamespace("w", "http://schemas.openxmlformats.org/wordprocessingml/2006/main")
        $paras = $doc.SelectNodes("//w:p", $ns)
        $lines = @()
        foreach ($p in $paras) {
          $t = ($p.SelectNodes(".//w:t", $ns) | ForEach-Object { $_.InnerText }) -join ""
          if ($t.Trim().Length -gt 0) { $lines += $t.Trim() }
        }
        $lines -join [Environment]::NewLine
      `;
      return await new Promise((resolve, reject) => {
        cp.execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psScript], {
          env: Object.assign({}, process.env, { ML_DOCX_PATH: fp }),
          maxBuffer: 10 * 1024 * 1024
        }, (err, stdout, stderr) => {
          if (tmp) try { fs.unlinkSync(tmp); } catch (_) {}
          if (err) return reject(new Error("تعذر قراءة ملف Word (.docx): " + (stderr || err.message)));
          resolve(String(stdout || "").trim());
        });
      });
    }

    const inpScriptFile = document.getElementById("inpScriptFile");
    if (inpScriptFile) {
      inpScriptFile.onchange = async () => {
        if (!inpScriptFile.files || !inpScriptFile.files[0]) return;
        try {
          toast("📘 جاري قراءة ملف Word...");
          const txt = await extractTextFromDocxFile(inpScriptFile.files[0]);
          if (!txt) return toast("ملف Word فاضي أو لا يحتوي على نص.", true);
          const box = document.getElementById("txtVoiceScript");
          if (box) box.value = txt;
          toast(`✅ تم تحميل الاسكريبت من ${inpScriptFile.files[0].name} بنجاح!`);
        } catch (e) {
          toast(e.message, true);
        }
      };
    }

    function normArWord(w) {
      return String(w || "")
        .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
        .replace(/[أإآٱ]/g, "ا")
        .replace(/ة/g, "ه")
        .replace(/ى/g, "ي")
        .replace(/ؤ/g, "و")
        .replace(/ئ/g, "ي")
        .replace(/[^\u0621-\u064Aa-zA-Z0-9]/g, "")
        .toLowerCase();
    }

    function wordSim(a, b) {
      if (!a || !b) return 0;
      if (a === b) return 1.0;
      if (a.length >= 3 && b.length >= 3 && (a.indexOf(b) !== -1 || b.indexOf(a) !== -1)) {
        return Math.min(a.length, b.length) / Math.max(a.length, b.length);
      }
      const m = a.length, n = b.length;
      if (Math.abs(m - n) > Math.max(m, n) * 0.5) return 0;
      let prev = new Array(n + 1);
      for (let j = 0; j <= n; j++) prev[j] = j;
      for (let i = 1; i <= m; i++) {
        const cur = [i];
        for (let j = 1; j <= n; j++) {
          const cost = a[i - 1] === b[j - 1] ? 0 : 1;
          cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        }
        prev = cur;
      }
      return 1 - prev[n] / Math.max(m, n);
    }

    function alignCuesToScriptMonotonic(cues, cleanedScript) {
      const sWords = cleanedScript.split(/\s+/).filter(Boolean);
      const sNorm = sWords.map(normArWord);
      if (!cues.length || !sWords.length) return cues;

      let cursor = 0;
      const out = [];
      for (let ci = 0; ci < cues.length; ci++) {
        const c = cues[ci];
        const wRaw = String(c.text || "").trim().split(/\s+/).filter(Boolean);
        const wNorm = wRaw.map(normArWord).filter(Boolean);
        if (!wNorm.length) continue;

        const winStart = Math.max(0, cursor - 2);
        const winEnd = Math.min(sWords.length, cursor + Math.max(28, wNorm.length * 4));

        let bestScore = 0;
        let bestStart = -1;
        let bestEnd = -1;

        for (let st = winStart; st < winEnd; st++) {
          let hits = 0;
          let scoreSum = 0;
          let sp = st;
          let lastMatchedSp = st;
          for (let wi = 0; wi < wNorm.length && sp < winEnd; wi++) {
            let localBest = 0;
            let localIdx = -1;
            const lookMax = Math.min(winEnd, sp + 4);
            for (let k = sp; k < lookMax; k++) {
              const sim = wordSim(wNorm[wi], sNorm[k]);
              if (sim > localBest) { localBest = sim; localIdx = k; }
            }
            if (localBest >= 0.66 && localIdx !== -1) {
              hits++;
              scoreSum += localBest;
              lastMatchedSp = localIdx;
              sp = localIdx + 1;
            }
          }
          const coverage = hits / wNorm.length;
          const spanLen = lastMatchedSp - st + 1;
          const lengthPenalty = spanLen > wNorm.length * 2.2 ? 0.7 : 1.0;
          const distPenalty = Math.max(0.75, 1 - Math.abs(st - cursor) * 0.012);
          const totalScore = (scoreSum / wNorm.length) * (0.5 + 0.5 * coverage) * lengthPenalty * distPenalty;
          if (hits >= Math.min(2, wNorm.length) && totalScore > bestScore) {
            bestScore = totalScore;
            bestStart = st;
            bestEnd = lastMatchedSp + 1;
          }
        }

        if (bestStart !== -1 && bestScore >= 0.42) {
          const sliceStart = (bestStart > cursor && bestStart - cursor <= 3) ? cursor : bestStart;
          const matchedText = sWords.slice(sliceStart, bestEnd).join(" ");
          cursor = bestEnd;
          out.push({ start: c.start, end: c.end, text: matchedText });
        } else {
          out.push({ start: c.start, end: c.end, text: cleanScriptForProofreadingV47(c.text) || c.text });
        }
      }
      return out;
    }

    // Give every script word the real time of the recognised word it matches (global alignment).
    function timeScriptWords(heard, script) {
      const S = script.split(/\s+/).filter((w) => normArWord(w));
      const n = S.length, m = heard.length;
      if (!n) return heard;
      const sN = S.map(normArWord), hN = heard.map((w) => normArWord(w.word));
      const D = [], B = [];
      for (let i = 0; i <= n; i++) { D.push(new Float32Array(m + 1)); B.push(new Uint8Array(m + 1)); if (i) { D[i][0] = -0.5 * i; B[i][0] = 1; } }
      for (let j = 1; j <= m; j++) { D[0][j] = -0.5 * j; B[0][j] = 2; }
      for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
        const sim = wordSim(sN[i - 1], hN[j - 1]);
        let best = D[i - 1][j - 1] + (sim >= 0.5 ? sim * 2 : -0.6), how = 0;
        if (D[i - 1][j] - 0.5 > best) { best = D[i - 1][j] - 0.5; how = 1; }
        if (D[i][j - 1] - 0.5 > best) { best = D[i][j - 1] - 0.5; how = 2; }
        D[i][j] = best; B[i][j] = how;
      }
      const hit = new Array(n).fill(null);
      for (let i = n, j = m; i > 0 || j > 0;) {
        if (B[i][j] === 0 && i && j) { hit[i - 1] = heard[j - 1]; i--; j--; }
        else if (B[i][j] === 1) i--; else j--;
      }
      const out = [];
      for (let i = 0; i < n;) {
        if (hit[i]) { out.push({ word: S[i], start: hit[i].start, end: Math.max(hit[i].end, hit[i].start + 0.08) }); i++; continue; }
        let k = i; while (k < n && !hit[k]) k++;
        const from = out.length ? out[out.length - 1].end : (heard[0] ? heard[0].start : 0);
        const to = k < n ? hit[k].start : (heard[m - 1] ? heard[m - 1].end : from);
        const step = (to - from) / (k - i);
        // script text with no time in the audio was not spoken: skip it
        if (step >= 0.08) for (let x = i; x < k; x++) out.push({ word: S[x], start: from + step * (x - i), end: from + step * (x - i + 1) });
        i = k;
      }
      return out;
    }

    // Each word appears the moment it is said; the line builds up, then a new line starts.
    function progressiveCues(words, perLine) {
      const out = [];
      let line = [];
      words.forEach((w, i) => {
        const prev = words[i - 1];
        if (line.length >= perLine || (prev && w.start - prev.end > 0.85)) line = [];
        line.push(w.word);
        const next = words[i + 1];
        const end = next ? (next.start - w.end > 0.85 ? w.end + 0.2 : next.start) : w.end + 0.2;
        out.push({ start: w.start, end: Math.max(w.start + 0.05, end), text: line.join(" ") });
      });
      return out;
    }

    async function alignSrtWithOriginalScript(rawSrt, scriptText) {
      const cues = parseSrtCuesLocal(rawSrt);
      const cleanedScript = cleanScriptForProofreadingV47(scriptText);
      if (!cues.length) return rawSrt;

      let alignedCues = cleanedScript ? alignCuesToScriptMonotonic(cues, cleanedScript) : cues;

      const wplEl = document.getElementById("numSrtWordsPerLine");
      const wpl = Math.max(1, Math.min(12, Number(wplEl ? wplEl.value : 5) || 5));
      const exact = window.__mlExactWords;
      const prog = !!(document.getElementById("chkSrtProgressive") || {}).checked;
      if (typeof extractWordTimeline === "function" && typeof regroupTimeline === "function") {
        const tl = (exact && exact.length) ? timeScriptWords(exact, cleanedScript) : extractWordTimeline(alignedCues);
        if (tl.length && prog) alignedCues = progressiveCues(tl, wpl);
        else
        if (tl.length) {
          alignedCues = regroupTimeline(tl, wpl, 0.85);
        }
      }

      return alignedCues.map((c, idx) =>
        `${idx + 1}\n${fmtSrtTimeV47(c.start)} --> ${fmtSrtTimeV47(c.end)}\n${c.text}`
      ).join("\n\n");
    }

    const btnVoice = document.getElementById("btnTranscribeVoice");
    // preferGroq: Groq is the only engine with real word timestamps
    const engSel = document.getElementById("selVoiceEngine");
    if (engSel && getSettings().keyGroq) engSel.value = "groq-whisper";

    if (btnVoice) btnVoice.onclick = async () => {
      const inp = document.getElementById("inpVoiceFile");
      const scriptBox = document.getElementById("txtVoiceScript");
      const scriptText = scriptBox ? scriptBox.value.trim() : "";
      if (!scriptText) {
        toast("⛔ يجب رفع أو لصق اسكريبت الفويس الأصلي أولاً قبل التفريغ!", true);
        if (scriptBox) scriptBox.focus();
        return;
      }
      if (!inp || !inp.files || !inp.files[0]) return toast("اختر ملف صوت أو فيديو أولاً", true);
      const stBadge = document.getElementById("voiceSrtStatus");
      try {
        btnVoice.disabled = true;
        const vEngine = document.getElementById("selVoiceEngine")?.value || "whisper-tiny";
        let rawSrt = "";
        window.__mlExactWords = null;
        if (vEngine === "groq-whisper") {
          if (stBadge) stBadge.textContent = "Groq Whisper...";
          toast("⚡ جاري تفريغ الصوت بسرعة فائقة عبر Groq Whisper Large v3 Turbo...");
          rawSrt = await transcribeVoiceWithGroqV34(inp.files[0], (msg) => { if (stBadge) stBadge.textContent = msg; });
        } else {
          if (stBadge) stBadge.textContent = "Whisper Tiny...";
          toast("🎙 جاري تفريغ الصوت محلياً بـ Whisper Tiny (مفتوح المصدر)...");
          rawSrt = await transcribeVoiceWithWhisperTiny(inp.files[0], (msg) => { if (stBadge) stBadge.textContent = msg; });
        }
        if (stBadge) stBadge.textContent = "جاري التصحيح بالاسكريبت...";
        toast("📝 جاري تصحيح النص المستخرج تلقائياً بالاسكريبت الأصلي...");
        const correctedSrt = await alignSrtWithOriginalScript(rawSrt, scriptText);
        document.getElementById("txtSrtContent").value = correctedSrt;
        document.getElementById("txtSrtContent").dispatchEvent(new Event("input"));
        const cues = parseSrtCuesLocal(correctedSrt);
        const autoProof = document.getElementById("chkAutoProofreadAfterSrt");
        if (autoProof && autoProof.checked && !(document.getElementById("chkSrtProgressive") || {}).checked && typeof window.__mlRunFastAiProofread === "function") {
          if (stBadge) stBadge.textContent = "جاري التدقيق اللغوي السريع...";
          await window.__mlRunFastAiProofread(true);
        }
        if (stBadge) stBadge.textContent = "تم التفريغ والتدقيق ✓";
        toast(`✅ تم استخراج وتدقيق ${cues.length} سطر SRT بنجاح!`);
      } catch (e) {
        if (stBadge) stBadge.textContent = "خطأ";
        toast(e.message, true);
      } finally {
        btnVoice.disabled = false;
      }
    };

    const btnSaveSrt = document.getElementById("btnSaveSrtFile");
    if (btnSaveSrt) btnSaveSrt.onclick = () => {
      const txt = document.getElementById("txtSrtContent").value.trim();
      if (!txt) return toast("مربع الـ SRT فاضي", true);
      if (!hasNode) return toast("متاح داخل بريمير فقط", true);
      const out = path.join(getAssetsDir("SRT"), `subtitles_${Date.now()}.srt`);
      fs.writeFileSync(out, txt, "utf8");
      toast("تم حفظ ملف SRT في: " + path.basename(out));
      try { cp.execFile("explorer.exe", ["/select," + out]); } catch (_) {}
    };

    const btnExt = document.getElementById("btnExtractHighlights");
    if (btnExt) btnExt.onclick = () => {
      const cues = parseSrtCuesLocal(document.getElementById("txtSrtContent").value);
      if (!cues.length) return toast("أضف نص SRT أو فرّغ ملف صوت أولاً", true);
      ML_HIGHLIGHTS = extractLocalHighlightsFromCues(cues, Number(gv("gfxDur")) || 4.0);
      renderHighlightList();
      toast(`تم استخراج ${ML_HIGHLIGHTS.length} كابشن مميز!`);
    };

    const btnExtAi = document.getElementById("btnExtractHighlightsAi");
    if (btnExtAi) btnExtAi.onclick = async () => {
      const cues = parseSrtCuesLocal(document.getElementById("txtSrtContent").value);
      if (!cues.length) return toast("أضف نص SRT أو فرّغ ملف صوت أولاً", true);
      try {
        btnExtAi.disabled = true;
        toast("جاري استخراج الكابشن المميز بـ Gemini...");
        ML_HIGHLIGHTS = await extractHighlightsWithGeminiAI(cues);
        renderHighlightList();
        setHighlightProgressV35(100, `✅ تم استخراج ${ML_HIGHLIGHTS.length} كابشن مميز`);
        toast(`تم استخراج ${ML_HIGHLIGHTS.length} كابشن مميز بالذكاء الاصطناعي!`);
      } catch (e) {
        toast(e.message, true);
      } finally {
        btnExtAi.disabled = false;
      }
    };

    const btnApplyHl = document.getElementById("btnApplyHighlights");
    if (btnApplyHl) btnApplyHl.onclick = async () => {
      try {
        btnApplyHl.disabled = true;
        const styleId = selHl ? selHl.value : (GFX.selected || "lower-49");
        const trk = Number(document.getElementById("numHlTrack").value || 1);
        toast("جاري ريندر وإدراج الكابشن المميز على التايم لاين...");
        const count = await applyHighlightsWithTemplate(styleId, trk);
        toast(`تم إدراج ${count} كابشن مميز في توقيتاتهم على التايم لاين!`);
      } catch (e) {
        toast(e.message, true);
      } finally {
        btnApplyHl.disabled = false;
      }
    };

    const btnApplyFromGfx = document.getElementById("btnApplySelectedToHighlights");
    if (btnApplyFromGfx) btnApplyFromGfx.onclick = async () => {
      if (!GFX.selected) return toast("اختر قالباً أولاً", true);
      if (!ML_HIGHLIGHTS.length) {
        const cues = parseSrtCuesLocal(document.getElementById("txtSrtContent").value);
        if (cues.length) {
          ML_HIGHLIGHTS = extractLocalHighlightsFromCues(cues, Number(gv("gfxDur")) || 4.0);
          renderHighlightList();
        }
      }
      if (!ML_HIGHLIGHTS.length) {
        toast("افتح تبويب SRT لرفع فويس أو استخراج الكابشن المميز أولاً", true);
        const srtTabBtn = document.querySelector('.ml-tab[data-tab="srt"]');
        if (srtTabBtn) srtTabBtn.click();
        return;
      }
      if (selHl) selHl.value = GFX.selected;
      try {
        btnApplyFromGfx.disabled = true;
        const trk = Number(gv("gfxTrack") || 1);
        toast(`جاري تطبيق ${GFX.selected} على ${ML_HIGHLIGHTS.filter((h) => h.enabled).length} كابشن مميز...`);
        const count = await applyHighlightsWithTemplate(GFX.selected, trk);
        toast(`تم تطبيق القالب على ${count} كابشن مميز بالتايم لاين!`);
      } catch (e) {
        toast(e.message, true);
      } finally {
        btnApplyFromGfx.disabled = false;
      }
    };
  });


  // =========================================================================
  // v16: FAST OVERLAY TRANSITIONS (SAFE MODE + 34 CREATIVE) + UPDATE CLIP + REMOVE ZOOM
  // =========================================================================
  const CT_STATE = { selected: null, rendering: false };
  const CT_MIX_IDX = [1, 7, 13, 19, 25, 31];

  async function renderFastTransitionOverlay(style, o) {
    if (!hasNode) throw new Error("Node.js required (CEP).");
    const dur = Math.min(2.0, Math.max(0.3, Number(o.dur) || 0.6));
    const res = o.res || { W: 1280, H: 720 };
    const fps = Number(o.fps) || 30;
    const frames = Math.max(6, Math.round(dur * fps));
    const safeName = String(style.id || style.name || "tr").replace(/[^a-z0-9_-]/gi, "_");
    const out = path.join(getAssetsDir("Transitions"), `ML_TR_${safeName}_${Math.round(dur * 100)}_${res.W}.mov`);
    if (fs.existsSync(out) && fs.statSync(out).size > 2000) {
      if (o.progress) o.progress(1);
      return out; // Instant reuse if already rendered!
    }
    const bin = getSettings().ffmpegPath || "ffmpeg";
    const ff = spawnSafeAlphaMovFfmpeg(bin, res.W, res.H, fps, out);
    let ffErr = "";
    ff.stderr.on("data", (d) => (ffErr += d));
    const done = new Promise((resolve, reject) => {
      ff.on("error", (e) => reject(new Error("FFmpeg not found: " + e.message)));
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error("FFmpeg failed: " + ffErr.slice(-240)))));
    });
    const cv = document.createElement("canvas");
    cv.width = res.W; cv.height = res.H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    let failed = null;
    done.catch((e) => { failed = e; });
    for (let f = 0; f < frames && !failed; f++) {
      const p = frames > 1 ? f / (frames - 1) : 0.5;
      MLTransitions.render(cv, style, p, o.colors || null);
      const id = ctx.getImageData(0, 0, res.W, res.H);
      const buf = Buffer.from(id.data.buffer, id.data.byteOffset, id.data.byteLength);
      await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
      if (o.progress && f % 4 === 0) {
        o.progress((f + 1) / frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    ff.stdin.end();
    await done;
    if (o.progress) o.progress(1);
    return out;
  }

  function initCreativeTransitionsTab() {
    if (typeof MLTransitions === "undefined") return;
    const grid = document.getElementById("ctGrid");
    if (!grid) return;
    CT_STATE.selected = MLTransitions.styles[0] ? MLTransitions.styles[0].id : null;
    grid.innerHTML = "";

    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const cv = en.target;
        const st = MLTransitions.byId(cv.dataset.stid);
        if (st && !cv.dataset.drawn) {
          cv.dataset.drawn = "1";
          drawCreativePreview(cv, st, 0.5);
        }
        io.unobserve(cv);
      });
    }, { rootMargin: "100px" }) : null;

    function drawCreativePreview(cv, st, p) {
      const c = cv.getContext("2d");
      const W = cv.width, H = cv.height;
      c.fillStyle = p < 0.5 ? "#1E293B" : "#334155";
      c.fillRect(0, 0, W, H);
      c.fillStyle = "rgba(255,255,255,0.22)";
      c.font = "bold 26px sans-serif";
      c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(p < 0.5 ? "A" : "B", W / 2, H / 2);
      const ov = document.createElement("canvas"); ov.width = W; ov.height = H;
      MLTransitions.render(ov, st, p, null);
      c.drawImage(ov, 0, 0);
    }

    MLTransitions.styles.forEach((st, idx) => {
      const card = document.createElement("div");
      card.className = "gfx-card" + (idx === 0 ? " selected" : "");
      card.innerHTML = `<span class="card-num-badge">#${idx + 1}</span><canvas width="200" height="112" data-stid="${st.id}"></canvas><div class="gfx-card-name">#${idx + 1} ${escapeHtml(st.name)}</div>`;
      const cv = card.querySelector("canvas");
      if (io) io.observe(cv); else drawCreativePreview(cv, st, 0.5);
      let raf = 0;
      card.onmouseenter = () => {
        const t0 = performance.now();
        const step = (now) => {
          const p = ((now - t0) % 900) / 900;
          drawCreativePreview(cv, st, p);
          raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      };
      card.onmouseleave = () => { cancelAnimationFrame(raf); drawCreativePreview(cv, st, 0.5); };
      card.onclick = () => {
        grid.querySelectorAll(".gfx-card").forEach((x) => x.classList.remove("selected"));
        card.classList.add("selected");
        CT_STATE.selected = st.id;
      };
      grid.appendChild(card);
    });

    const bar = document.getElementById("ctProgress");
    const setBar = (p) => { if (bar) bar.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`; };
    const getCtRes = () => {
      const v = (document.getElementById("ctRes")?.value || "1280x720").split("x");
      return { W: parseInt(v[0], 10) || 1280, H: parseInt(v[1], 10) || 720 };
    };

    const btnApply = document.getElementById("btnCtApplyCuts");
    if (btnApply) btnApply.onclick = async () => {
      if (CT_STATE.rendering) return toast("جاري تجهيز انتقال حالياً...", true);
      CT_STATE.rendering = true;
      try {
        btnApply.disabled = true;
        const mode = document.getElementById("ctMode").value;
        const dur = Number(document.getElementById("ctDur").value || 0.6);
        const baseTrack = Number(document.getElementById("ctBase").value || 0);
        const overlayTrack = Number(document.getElementById("ctOverlay").value || 1);
        const cov = Number(document.getElementById("ctCoverage").value || 1);
        const res = getCtRes();
        const all = MLTransitions.styles;
        let list;
        if (mode === "mix") list = CT_MIX_IDX.map((i) => all[i - 1]).filter(Boolean);
        else if (mode === "all") list = all.slice(0, 12);
        else list = [MLTransitions.byId(CT_STATE.selected) || all[0]];

        const files = [];
        for (let i = 0; i < list.length; i++) {
          toast(`جاري تجهيز الانتقال ${i + 1} / ${list.length}...`);
          files.push(await renderFastTransitionOverlay(list[i], { dur, res, fps: 30, progress: (p) => setBar((i + p) / list.length) }));
        }
        const r = await evalPpro(`MediaLabPPRO.placeOverlaysAtCuts(${JSON.stringify(files.join("|"))}, ${overlayTrack}, ${baseTrack}, ${dur}, ${cov})`);
        toast(r.ok ? `✅ تم وضع ${r.data.placed} انتقال إبداعي على V${overlayTrack + 1}!` : r.error, !r.ok);
      } catch (e) {
        toast(e.message, true);
      } finally {
        CT_STATE.rendering = false;
        btnApply.disabled = false;
        setTimeout(() => setBar(0), 1200);
      }
    };

    const btnPh = document.getElementById("btnCtAtPlayhead");
    if (btnPh) btnPh.onclick = async () => {
      if (CT_STATE.rendering) return;
      CT_STATE.rendering = true;
      try {
        btnPh.disabled = true;
        const dur = Number(document.getElementById("ctDur").value || 0.6);
        const overlayTrack = Number(document.getElementById("ctOverlay").value || 1);
        const st = MLTransitions.byId(CT_STATE.selected) || MLTransitions.styles[0];
        const f = await renderFastTransitionOverlay(st, { dur, res: getCtRes(), fps: 30, progress: setBar });
        const info = await evalPpro("MediaLabPPRO.getProjectInfo()");
        const ph = info.ok && info.data ? info.data.playheadSec : 0;
        const r = await evalPpro(`MediaLabPPRO.placeOverlay(${JSON.stringify(f)}, ${overlayTrack}, ${Math.max(0, ph - dur / 2)})`);
        toast(r.ok ? `✅ تم إضافة ${st.name} عند المؤشر على V${overlayTrack + 1}!` : r.error, !r.ok);
      } catch (e) {
        toast(e.message, true);
      } finally {
        CT_STATE.rendering = false;
        btnPh.disabled = false;
        setTimeout(() => setBar(0), 1200);
      }
    };

    const btnRemCt = document.getElementById("btnCtRemoveAll");
    if (btnRemCt) btnRemCt.onclick = async () => {
      const r = await evalPpro("MediaLabPPRO.removeAllTransitions(-1)");
      toast(r.ok ? `🗑 تم مسح ${r.data.removed} انتقال بضغطة واحدة!` : r.error, !r.ok);
    };
  }

  window.addEventListener("DOMContentLoaded", () => {
    initCreativeTransitionsTab();

    // Remove All Auto Zoom button
    const btnRemZoom = document.getElementById("btnRemoveAllAutoZoom");
    if (btnRemZoom) btnRemZoom.onclick = async () => {
      const track = Number(document.getElementById("numImgTrack")?.value ?? -1);
      const r = await evalPpro(`MediaLabPPRO.removeAllAutoZoom(${track})`);
      toast(r.ok ? `🗑 تم إزالة الزووم من ${r.data.cleared} صورة!` : r.error, !r.ok);
    };

    // Update Selected Clip button in Titles tab
    const btnUpdGfx = document.getElementById("btnUpdateGraphic");
    if (btnUpdGfx) btnUpdGfx.onclick = async () => {
      if (!GFX.selected) return toast("اختر قالباً أولاً", true);
      try {
        btnUpdGfx.disabled = true;
        toast("جاري تحديث الكليب المحدد على التايم لاين...");
        const r = await renderGraphicToTimeline(GFX.selected, { replace: true });
        toast(r.ok ? "✅ تم تحديث الكليب المحدد في نفس مكانه!" : r.error, !r.ok);
      } catch (e) {
        toast(e.message, true);
      } finally {
        btnUpdGfx.disabled = false;
      }
    };

    // Instant add on clicking any template card when chkGfxInstantAdd is checked
    const gfxGridEl = document.getElementById("gfxGrid");
    if (gfxGridEl) {
      gfxGridEl.addEventListener("click", async (ev) => {
        const card = ev.target.closest(".gfx-card");
        const instant = document.getElementById("chkGfxInstantAdd");
        if (!card || !instant || !instant.checked || GFX.rendering) return;
        setTimeout(async () => {
          if (!GFX.selected || GFX.rendering) return;
          try {
            toast("⚡ جاري الإضافة السريعة للتايم لاين...");
            const r = await renderGraphicToTimeline(GFX.selected, {});
            toast(r.ok ? "✅ تمت الإضافة للتايم لاين!" : r.error, !r.ok);
          } catch (e) {
            toast(e.message, true);
          }
        }, 60);
      });
    }
  });


  // =========================================================================
  // v17: FILMIMPACT TRANSITION PACKS (CURATED CLEAN CULTURAL & DOCUMENTARY)
  // =========================================================================
  const FILMIMPACT_DOCU_GROUPS = [
    {
      group: "🔥 خلطات من اختياراتك الـ 16 (FilmImpact Mixes)",
      items: [
        {
          val: "Impact Blur To Color|Impact Chroma Leaks|Impact Directional Blur|Impact Flare|Impact Glitch|Impact Glow|Impact Grunge|Impact Lens Blur|Impact Light Leaks|Impact Plateau Wipe|Impact Radial Blur|Impact Roll|Impact VHS Damage|Impact Warp|Impact Wipe|Impact Zoom Blur",
          label: "🔥 خلطة اختياراتك الـ 16 الكاملة (All 16 Mix)"
        },
        {
          val: "Impact Blur To Color|Impact Lens Blur|Impact Light Leaks|Impact Glow|Impact Plateau Wipe|Impact Wipe",
          label: "✨ خلطة ناعمة ووثائقية (Smooth & Docu)"
        },
        {
          val: "Impact Directional Blur|Impact Radial Blur|Impact Roll|Impact Zoom Blur|Impact Warp|Impact Flare",
          label: "⚡ خلطة حركية وسريعة (Dynamic Motion)"
        },
        {
          val: "Impact Glitch|Impact Grunge|Impact VHS Damage|Impact Chroma Leaks",
          label: "📼 خلطة جلتش وأرشيف (Glitch & Retro)"
        }
      ]
    },
    {
      group: "⭐ انتقالاتك الـ 16 المختارة (FilmImpact الحقيقية)",
      items: [
        { val: "Impact Blur To Color", label: "#1 Impact Blur To Color" },
        { val: "Impact Chroma Leaks", label: "#2 Impact Chroma Leaks" },
        { val: "Impact Directional Blur", label: "#3 Impact Directional Blur" },
        { val: "Impact Flare", label: "#4 Impact Flare" },
        { val: "Impact Glitch", label: "#5 Impact Glitch" },
        { val: "Impact Glow", label: "#6 Impact Glow" },
        { val: "Impact Grunge", label: "#7 Impact Grunge" },
        { val: "Impact Lens Blur", label: "#8 Impact Lens Blur" },
        { val: "Impact Light Leaks", label: "#9 Impact Light Leaks" },
        { val: "Impact Plateau Wipe", label: "#10 Impact Plateau Wipe" },
        { val: "Impact Radial Blur", label: "#11 Impact Radial Blur" },
        { val: "Impact Roll", label: "#12 Impact Roll" },
        { val: "Impact VHS Damage", label: "#13 Impact VHS Damage" },
        { val: "Impact Warp", label: "#14 Impact Warp" },
        { val: "Impact Wipe", label: "#15 Impact Wipe" },
        { val: "Impact Zoom Blur", label: "#16 Impact Zoom Blur" }
      ]
    }
  ];

  let PREMIERE_TRANS_HTML_CACHE = "";

  async function renderFilmImpactTransitionsMenu() {
    const sel = document.getElementById("selTransition");
    const badge = document.getElementById("transAvail");
    if (!sel) return;
    if (!PREMIERE_TRANS_HTML_CACHE) PREMIERE_TRANS_HTML_CACHE = sel.innerHTML;

    // Collect all individual FilmImpact names to probe Premiere
    const allNames = [];
    FILMIMPACT_DOCU_GROUPS.forEach((g) => {
      g.items.forEach((it) => {
        it.val.split("|").forEach((n) => {
          if (allNames.indexOf(n) === -1) allNames.push(n);
        });
      });
    });

    let availMap = null;
    try {
      const r = await evalPpro(`MediaLabPPRO.checkTransitions(${JSON.stringify(allNames.join("|"))})`);
      if (r && r.ok && r.data && r.data.map) availMap = r.data.map;
    } catch (_) {}

    sel.innerHTML = "";
    let foundCount = 0;
    if (availMap) {
      allNames.forEach((n) => { if (availMap[n]) foundCount++; });
    }

    FILMIMPACT_DOCU_GROUPS.forEach((g) => {
      const og = document.createElement("optgroup");
      og.label = g.group;
      g.items.forEach((it) => {
        const o = document.createElement("option");
        o.value = it.val;
        const parts = it.val.split("|");
        const isOk = !availMap || parts.some((p) => availMap[p]);
        o.textContent = isOk ? it.label : `${it.label} (غير مثبت في بريمير)`;
        og.appendChild(o);
      });
      sel.appendChild(og);
    });

    if (badge) {
      badge.textContent = availMap
        ? `FilmImpact: ${foundCount} / ${allNames.length} متاح`
        : `FilmImpact (${allNames.length} مختار)`;
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    const selSrc = document.getElementById("selTransSource");
    const selTr = document.getElementById("selTransition");
    const safeWrap = document.getElementById("chkSafeNoHandles")?.closest("label");
    if (selTr && !PREMIERE_TRANS_HTML_CACHE) {
      setTimeout(() => { if (selTr.innerHTML && !PREMIERE_TRANS_HTML_CACHE) PREMIERE_TRANS_HTML_CACHE = selTr.innerHTML; }, 600);
    }
    if (selSrc) {
      selSrc.addEventListener("change", async () => {
        if (selSrc.value === "filmimpact") {
          if (selTr && !PREMIERE_TRANS_HTML_CACHE) PREMIERE_TRANS_HTML_CACHE = selTr.innerHTML;
          await renderFilmImpactTransitionsMenu();
          if (safeWrap) safeWrap.style.opacity = "0.45";
          toast("تم التحويل لانتقالات FilmImpact (المختارة للثقافي والوثائقي)");
        } else {
          if (selTr && PREMIERE_TRANS_HTML_CACHE) selTr.innerHTML = PREMIERE_TRANS_HTML_CACHE;
          if (safeWrap) safeWrap.style.opacity = "1";
          const badge = document.getElementById("transAvail");
          if (badge) badge.textContent = "Premiere Pro";
        }
      });
    }
  });


  // =========================================================================
  // v21: PORTED FROM medialab-studio-final-v47 (GEMINI FAILOVER, PROOFREADING,
  //      SCRIPT CLEANER, SEQUENTIAL HIGHLIGHTS)
  // =========================================================================
  let _cachedWorkingGeminiModel = "";
  let _cachedLiveGeminiModels = null;

  function normalizeGeminiModelV47(model) {
    const clean = String(model || "").trim().replace(/^models\//i, "");
    const map = {
      "gemini-2.0-flash": "gemini-2.5-flash",
      "gemini-2.0-flash-exp": "gemini-2.5-flash",
      "gemini-2.0-flash-lite": "gemini-2.5-flash-lite",
      "gemini-2.0-flash-thinking": "gemini-2.5-flash",
      "gemini-1.5-flash": "gemini-2.5-flash",
      "gemini-1.5-pro": "gemini-2.5-pro",
      "gemini-pro": "gemini-2.5-flash"
    };
    return map[clean] || clean || "gemini-2.5-flash";
  }

  async function discoverLiveGeminiModels(apiKey) {
    if (_cachedLiveGeminiModels && _cachedLiveGeminiModels.length) return _cachedLiveGeminiModels;
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      if (!r.ok) return [];
      const data = await r.json();
      const list = (data && Array.isArray(data.models) ? data.models : [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//i, ""))
        .filter((name) => /^gemini-/i.test(name) && !/embedding|aqa|vision-only|imagen|veo|tts/i.test(name) && !/^gemini-(1\.|2\.0)/i.test(name));

      const score = (n) => {
        let sc = 0;
        const ver = /gemini-(\d+)(?:\.(\d+))?/i.exec(n);
        if (ver) sc += Number(ver[1]) * 100 + Number(ver[2] || 0) * 10;
        if (/flash/i.test(n)) sc += 50;
        if (/lite/i.test(n)) sc -= 5;
        if (/latest/i.test(n)) sc += 30;
        if (/exp|preview/i.test(n)) sc -= 8;
        return sc;
      };
      list.sort((a, b) => score(b) - score(a));
      _cachedLiveGeminiModels = list.slice(0, 8);
      return _cachedLiveGeminiModels;
    } catch (_) {
      return [];
    }
  }

  const _aiRespCache = new Map();
  let _gemKeyCursor = 0;
  let _groqKeyCursor = 0;

  function parseKeyPoolV33(raw) {
    return String(raw || "")
      .split(/[\r\n,;\s]+/)
      .map((k) => k.trim())
      .filter((k, i, a) => k.length > 8 && a.indexOf(k) === i);
  }

  async function callOpenAiCompatibleProviderV34(provider, rawKeys, systemPrompt, userPrompt) {
    const keys = parseKeyPoolV33(rawKeys);
    if (!keys.length) return { ok: false, error: `No API key configured for ${provider}` };
    const cfg = {
      groq: {
        url: "https://api.groq.com/openai/v1/chat/completions",
        models: ["llama-3.3-70b-versatile", "qwen/qwen3-32b", "llama-3.1-8b-instant"]
      },
      deepseek: {
        url: "https://api.deepseek.com/chat/completions",
        models: ["deepseek-chat", "deepseek-reasoner"]
      },
      openai: {
        url: "https://api.openai.com/v1/chat/completions",
        models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"]
      },
      openrouter: {
        url: "https://openrouter.ai/api/v1/chat/completions",
        models: ["google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct:free", "deepseek/deepseek-chat"],
        extraHeaders: { "HTTP-Referer": "https://medialab.studio", "X-Title": "MediaLab AI Studio" }
      }
    }[provider];
    if (!cfg) return { ok: false, error: `Unknown provider: ${provider}` };

    const messages = systemPrompt
      ? [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }]
      : [{ role: "user", content: userPrompt }];

    let lastErr = `${provider} failed`;
    const deadKeys = new Set();

    // Model-tier downgrade ladder across all keys: try strongest model on all keys, then downgrade to lighter model!
    for (let mi = 0; mi < cfg.models.length; mi++) {
      const model = cfg.models[mi];
      const startK = provider === "groq" ? (_groqKeyCursor % keys.length) : 0;
      for (let kOff = 0; kOff < keys.length; kOff++) {
        const kIdx = (startK + kOff) % keys.length;
        if (deadKeys.has(kIdx)) continue;
        const k = keys[kIdx];
        try {
          const headers = Object.assign({ "Content-Type": "application/json", "Authorization": `Bearer ${k}` }, cfg.extraHeaders || {});
          const resp = await fetch(cfg.url, {
            method: "POST",
            headers,
            body: JSON.stringify({ model, temperature: 0.2, messages })
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok) {
            let txt = data?.choices?.[0]?.message?.content || "";
            txt = txt.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
            if (txt) {
              if (provider === "groq") _groqKeyCursor = (kIdx + 1) % keys.length;
              return { ok: true, text: txt, model: `${provider}:${model}` + (keys.length > 1 ? ` (Key #${kIdx + 1})` : "") };
            }
          }
          const errMsg = data?.error?.message || `HTTP ${resp.status} (${provider}:${model})`;
          lastErr = errMsg;
          if (resp.status === 401 || resp.status === 403) deadKeys.add(kIdx);
        } catch (e) {
          lastErr = e.message;
        }
      }
    }
    return { ok: false, error: lastErr };
  }

  async function callGroqOrOpenAiFallbackV33(promptText, s) {
    const chain = [
      ["groq", s.keyGroq],
      ["deepseek", s.keyDeepSeek],
      ["openai", s.keyOpenAI],
      ["openrouter", s.keyOtherAi]
    ];
    // Backwards compatibility: if user put OpenAI or DeepSeek key inside keyOtherAi
    if (!s.keyOpenAI && s.keyOtherAi && /^sk-(?!or-)/i.test(String(s.keyOtherAi).trim())) {
      chain.push(["openai", s.keyOtherAi]);
      chain.push(["deepseek", s.keyOtherAi]);
    }
    let lastErr = "";
    for (let i = 0; i < chain.length; i++) {
      const [prov, k] = chain[i];
      if (!parseKeyPoolV33(k).length) continue;
      const r = await callOpenAiCompatibleProviderV34(prov, k, "", promptText);
      if (r.ok) return r;
      lastErr = r.error || lastErr;
    }
    return { ok: false, error: lastErr };
  }

  async function callGeminiWithFailover(promptOrParts, apiKey, primaryModel, generationConfig) {
    const s = getSettings();
    const geminiKeys = parseKeyPoolV33(apiKey || s.keyGemini);
    const parts = Array.isArray(promptOrParts) ? promptOrParts : [{ text: String(promptOrParts || "") }];
    const isTextOnly = parts.every((p) => p && typeof p.text === "string" && !p.inline_data && !p.inlineData);
    const plainPrompt = isTextOnly ? parts.map((p) => p.text).join("\n") : "";

    const cacheKey = (isTextOnly && plainPrompt)
      ? `${primaryModel || ""}|${plainPrompt.length}|${plainPrompt.slice(0, 120)}|${plainPrompt.slice(-120)}`
      : "";
    if (cacheKey && _aiRespCache.has(cacheKey)) return _aiRespCache.get(cacheKey);

    const bodyObj = { contents: [{ parts }] };
    if (generationConfig && typeof generationConfig === "object") bodyObj.generationConfig = generationConfig;

    // Model downgrade ladder (strongest -> flash -> flash-lite -> latest)
    const modelLadder = [
      primaryModel ? normalizeGeminiModelV47(primaryModel) : "",
      _cachedWorkingGeminiModel,
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-flash-latest",
      "gemini-2.0-flash-lite"
    ].filter((v, i, a) => v && a.indexOf(v) === i);

    let lastErr = "أضف مفتاح Gemini أو Groq أو DeepSeek أو ChatGPT في الإعدادات (⚙) أولاً.";

    if (geminiKeys.length) {
      const deadKeys = new Set();
      // Model-first across all keys: if Tier 1 hits 429 on Key #1 -> tries Key #2/#3 -> if all keys hit 429 on Tier 1 -> downgrades to Tier 2 (flash-lite) across all keys!
      for (let mi = 0; mi < modelLadder.length; mi++) {
        const m = modelLadder[mi];
        const startIdx = _gemKeyCursor % geminiKeys.length;
        for (let kOff = 0; kOff < geminiKeys.length; kOff++) {
          const kIdx = (startIdx + kOff) % geminiKeys.length;
          if (deadKeys.has(kIdx)) continue;
          const curKey = geminiKeys[kIdx];
          try {
            const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(curKey)}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(bodyObj)
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok) {
              const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
              if (text) {
                _cachedWorkingGeminiModel = m;
                _gemKeyCursor = (kIdx + 1) % geminiKeys.length;
                const out = { text, model: geminiKeys.length > 1 ? `${m} (Key #${kIdx + 1})` : m };
                if (cacheKey) {
                  if (_aiRespCache.size >= 60) _aiRespCache.delete(_aiRespCache.keys().next().value);
                  _aiRespCache.set(cacheKey, out);
                }
                return out;
              }
            }
            const errMsg = data?.error?.message || `HTTP ${resp.status} (${m})`;
            lastErr = errMsg;
            if (resp.status === 401 || resp.status === 403 || /API_KEY_INVALID|API key not valid/i.test(errMsg)) {
              deadKeys.add(kIdx);
            }
          } catch (e) {
            lastErr = e.message;
          }
        }
      }
      // Live discovery fallback on first non-dead key
      const aliveKey = geminiKeys.find((_, idx) => !deadKeys.has(idx));
      if (aliveKey) {
        const liveModels = (await discoverLiveGeminiModels(aliveKey)).filter((m) => !modelLadder.includes(m)).slice(0, 3);
        for (let li = 0; li < liveModels.length; li++) {
          try {
            const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(liveModels[li])}:generateContent?key=${encodeURIComponent(aliveKey)}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(bodyObj)
            });
            const data = await resp.json().catch(() => ({}));
            if (resp.ok) {
              const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
              if (text) {
                _cachedWorkingGeminiModel = liveModels[li];
                const out = { text, model: liveModels[li] };
                if (cacheKey) _aiRespCache.set(cacheKey, out);
                return out;
              }
            }
          } catch (_) {}
        }
      }
    }

    // Cascade to Groq -> DeepSeek -> OpenAI -> OpenRouter
    if (isTextOnly && plainPrompt) {
      const fb = await callGroqOrOpenAiFallbackV33(plainPrompt, s);
      if (fb.ok) {
        const out = { text: fb.text, model: fb.model };
        if (cacheKey) {
          if (_aiRespCache.size >= 60) _aiRespCache.delete(_aiRespCache.keys().next().value);
          _aiRespCache.set(cacheKey, out);
        }
        return out;
      }
      if (fb.error) lastErr = `${lastErr} | ${fb.error}`;
    }

    throw new Error(lastErr);
  }

  function cleanScriptForProofreadingV47(raw) {
    return String(raw || "")
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/\|{2,}/g, "\n")
      .replace(/[\[\(]\s*\d{1,2}:\d{2}(?::\d{2})?\s*[\]\)]/g, " ")
      .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/gm, "")
      .replace(/(^|\s)\d{1,2}:\d{2}(?::\d{2})?(?=\s|$|[،.؛:!؟\-–—])/g, " ")
      .replace(/[\r\t]+/g, " ")
      .replace(/ {2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function clientCorrectArabicOrthographyV47(raw) {
    if (!raw || !raw.trim()) return raw;
    let s = String(raw);
    s = s.replace(/(^|\s)و\s+([أ-ي])/g, "$1و$2");
    const pairs = [
      ["ان", "أن"], ["الى", "إلى"], ["او", "أو"], ["اذا", "إذا"], ["اذ", "إذ"], ["الا", "إلا"],
      ["ايضا", "أيضاً"], ["أيضا", "أيضاً"], ["دائما", "دائماً"], ["جدا", "جداً"], ["شكرا", "شكراً"],
      ["مرحبا", "مرحباً"], ["تماما", "تماماً"], ["حتما", "حتماً"], ["فعلا", "فعلاً"], ["حقا", "حقاً"],
      ["اصلا", "أصلاً"], ["عموما", "عموماً"], ["مسبقا", "مسبقاً"], ["تقريبا", "تقريباً"], ["حتي", "حتى"],
      ["هذة", "هذه"], ["هاؤلاء", "هؤلاء"], ["لاكن", "لكن"], ["ذالك", "ذلك"], ["اللذين", "الذين"],
      ["شئ", "شيء"], ["مسؤل", "مسؤول"], ["مسؤلية", "مسؤولية"], ["قرائة", "قراءة"],
      ["اكثر", "أكثر"], ["اكبر", "أكبر"], ["اصغر", "أصغر"], ["افضل", "أفضل"], ["احسن", "أحسن"],
      ["اجمل", "أجمل"], ["اقل", "أقل"], ["اسرع", "أسرع"], ["اعلى", "أعلى"], ["اقوى", "أقوى"],
      ["اهم", "أهم"], ["اخر", "آخر"], ["اخري", "أخرى"], ["اول", "أول"], ["اصبح", "أصبح"],
      ["اعلن", "أعلن"], ["اراد", "أراد"], ["اكد", "أكد"], ["اشار", "أشار"], ["اوضح", "أوضح"], ["اضاف", "أضاف"]
    ];
    for (let i = 0; i < pairs.length; i++) {
      const re = new RegExp(`(^|[^\\u0621-\\u064A])${pairs[i][0]}(?=[^\\u0621-\\u064A]|$)`, "g");
      s = s.replace(re, `$1${pairs[i][1]}`);
    }
    return s
      .replace(/\s+([،.؟!:؛])/g, "$1")
      .replace(/([،.؟!:؛])(?=[^\s\d،.؟!:؛])/g, "$1 ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function resolveSequentialHighlightsV47(items, defaultDur) {
    const dur = Number(defaultDur) || 4.0;
    const sorted = (Array.isArray(items) ? items : []).slice().sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
    for (let i = 0; i < sorted.length; i++) {
      const st = Math.max(0, Number(sorted[i].start) || 0);
      const next = sorted[i + 1];
      if (next && Number(next.start) < st + dur) {
        sorted[i].end = Math.max(st + 0.5, Number((Number(next.start) - 0.04).toFixed(3)));
      } else {
        sorted[i].end = Number((st + dur).toFixed(3));
      }
    }
    return sorted;
  }

  function fmtSrtTimeV47(sec) {
    const sc = Math.max(0, Number(sec) || 0);
    const h = Math.floor(sc / 3600), m = Math.floor((sc % 3600) / 60), r = Math.floor(sc % 60), ms = Math.round((sc - Math.floor(sc)) * 1000);
    const pad = (n, w = 2) => String(n).padStart(w, "0");
    return `${pad(h)}:${pad(m)}:${pad(r)},${pad(ms, 3)}`;
  }

  window.addEventListener("DOMContentLoaded", () => {
    const btnProofLocal = document.getElementById("btnProofreadOffline");
    if (btnProofLocal) btnProofLocal.onclick = () => {
      const box = document.getElementById("txtSrtContent");
      const raw = box ? box.value.trim() : "";
      if (!raw) return toast("أضف نص SRT أو فرّغ الصوت أولاً", true);
      const cues = parseSrtCuesLocal(raw);
      if (!cues.length) {
        box.value = clientCorrectArabicOrthographyV47(raw);
        return toast("✅ تم التدقيق اللغوي الفوري!");
      }
      const fixed = cues.map((c, i) => `${i + 1}\n${fmtSrtTimeV47(c.start)} --> ${fmtSrtTimeV47(c.end)}\n${clientCorrectArabicOrthographyV47(c.text)}`).join("\n\n");
      box.value = fixed;
      box.dispatchEvent(new Event("input"));
      toast(`✅ تم التدقيق اللغوي الفوري لـ ${cues.length} سطر!`);
    };

    async function runFastAiProofreadV33(silentIfNoKey) {
      const box = document.getElementById("txtSrtContent");
      const raw = box ? box.value.trim() : "";
      if (!raw) { if (!silentIfNoKey) toast("أضف نص SRT أو فرّغ الصوت أولاً", true); return; }
      const s = getSettings();
      if (!s.keyGemini && !s.keyGroq && !s.keyOtherAi) {
        if (!silentIfNoKey) toast("أضف مفتاح Gemini أو Groq في الإعدادات (⚙) أولاً.", true);
        return;
      }
      const btnProofAi = document.getElementById("btnProofreadAi");
      const scriptRaw = document.getElementById("txtVoiceScript")?.value || "";
      const cleanedScript = cleanScriptForProofreadingV47(scriptRaw);
      try {
        if (btnProofAi) btnProofAi.disabled = true;
        toast("⚡ جاري التدقيق اللغوي الذكي السريع (توازي)...");
        const cues = parseSrtCuesLocal(raw);
        if (!cues.length) {
          setProofreadProgressV35(25, "جاري تدقيق النص...", true);
          const res = await callGeminiWithFailover(`Fix Arabic/English spelling, hamzas, and punctuation. Return ONLY the corrected text:\n\n${raw}`, s.keyGemini);
          box.value = res.text.trim();
          setProofreadProgressV35(100, `✅ اكتمل التدقيق (${res.model})`, true);
          toast(`✅ تم التدقيق اللغوي الذكي (${res.model})!`);
        } else {
          const BATCH = 45;
          const chunks = [];
          for (let i = 0; i < cues.length; i += BATCH) {
            chunks.push({ startIdx: i, slice: cues.slice(i, i + BATCH) });
          }
          const results = new Array(chunks.length);
          let usedModel = "";
          let nextIdx = 0;
          let completedChunks = 0;
          setProofreadProgressV35(5, `جاري التدقيق اللغوي (0 من ${chunks.length} دفعة)...`, true);
          const CONCURRENCY = Math.min(3, chunks.length);
          async function worker() {
            while (nextIdx < chunks.length) {
              const ci = nextIdx++;
              const { startIdx, slice } = chunks[ci];
              const batchSrt = slice.map((c, k) => `${startIdx + k + 1}\n${fmtSrtTimeV47(c.start)} --> ${fmtSrtTimeV47(c.end)}\n${c.text}`).join("\n\n");
              const prompt = cleanedScript
                ? `Fix Arabic/English spelling, hamzas, and STT typos in this SRT chunk using the ORIGINAL SCRIPT. Remove stray timestamps like 1:01. Keep EXACT cue numbers and timestamps. Return ONLY valid SRT.\n\nSCRIPT:\n${cleanedScript.slice(0, 10000)}\n\nSRT:\n${batchSrt}`
                : `Fix Arabic/English spelling, hamzas, and punctuation in this SRT chunk. Keep EXACT cue numbers and timestamps. Return ONLY valid SRT.\n\nSRT:\n${batchSrt}`;
              const res = await callGeminiWithFailover(prompt, s.keyGemini);
              usedModel = res.model;
              const outChunk = res.text.replace(/```srt\s*|```/gi, "").trim();
              const parsedChunk = parseSrtCuesLocal(outChunk);
              if (parsedChunk.length === slice.length) {
                results[ci] = slice.map((sc, k) => ({ start: sc.start, end: sc.end, text: parsedChunk[k].text }));
              } else if (parsedChunk.length > 0) {
                results[ci] = parsedChunk;
              } else {
                results[ci] = slice;
              }
              completedChunks++;
              const pct = Math.max(8, Math.round((completedChunks / chunks.length) * 100));
              setProofreadProgressV35(pct, `جاري التدقيق اللغوي (${completedChunks} من ${chunks.length} دفعة)...`, true);
            }
          }
          await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
          const fixedAll = results.flat();
          const finalSrt = fixedAll.map((c, idx) => `${idx + 1}\n${fmtSrtTimeV47(c.start)} --> ${fmtSrtTimeV47(c.end)}\n${c.text}`).join("\n\n");
          box.value = finalSrt;
          box.dispatchEvent(new Event("input"));
          setProofreadProgressV35(100, `✅ اكتمل التدقيق اللغوي لـ ${fixedAll.length} سطر (${usedModel})`, true);
          toast(`⚡ تم التدقيق اللغوي السريع لـ ${fixedAll.length} سطر (${usedModel})!`);
        }
      } catch (e) {
        setProofreadProgressV35(0, "❌ توقف التدقيق", false);
        toast(e.message, true);
      } finally {
        if (btnProofAi) btnProofAi.disabled = false;
      }
    }
    window.__mlRunFastAiProofread = runFastAiProofreadV33;

    const btnProofAi = document.getElementById("btnProofreadAi");
    if (btnProofAi) btnProofAi.onclick = () => runFastAiProofreadV33(false);
  });


  /* === Numbered Search Filters + Dynamic Template Counts === */
  function wireSearchFiltersV25() {
    const gfxSearch = document.getElementById("gfxSearch");
    if (gfxSearch && !gfxSearch.dataset.v25) {
      gfxSearch.dataset.v25 = "1";
      gfxSearch.addEventListener("input", () => {
        const q = gfxSearch.value.trim().toLowerCase().replace(/^#/, "");
        document.querySelectorAll("#gfxGrid .gfx-card").forEach((card) => {
          const txt = (card.textContent || "").toLowerCase();
          card.style.display = (!q || txt.includes(q)) ? "" : "none";
        });
      });
    }
    const ctSearch = document.getElementById("ctSearch");
    if (ctSearch && !ctSearch.dataset.v25) {
      ctSearch.dataset.v25 = "1";
      ctSearch.addEventListener("input", () => {
        const q = ctSearch.value.trim().toLowerCase().replace(/^#/, "");
        document.querySelectorAll("#ctGrid .gfx-card").forEach((card) => {
          const txt = (card.textContent || "").toLowerCase();
          card.style.display = (!q || txt.includes(q)) ? "" : "none";
        });
      });
    }
    if (typeof MLGraphics !== "undefined" && Array.isArray(MLGraphics.styles)) {
      const lowerN = MLGraphics.styles.filter((s) => s.kind === "lower").length;
      const titleN = MLGraphics.styles.filter((s) => s.kind === "title").length;
      const btnT = document.getElementById("gfxKindTitle");
      const btnL = document.getElementById("gfxKindLower");
      const badge = document.getElementById("gfxCount");
      if (btnT) btnT.textContent = `Titles (${titleN})`;
      if (btnL) btnL.textContent = `Lower Thirds (${lowerN})`;
      if (badge) badge.textContent = `${MLGraphics.styles.length} styles`;
    }
  }
  document.addEventListener("DOMContentLoaded", () => {
    wireSearchFiltersV25();
    document.querySelectorAll(".ml-tab").forEach((t) => {
      t.addEventListener("click", () => setTimeout(wireSearchFiltersV25, 60));
    });
  });


/* === v23: Full MediaLab SRT Studio Feature Pack === */
(function initMediaLabSrtFullV23() {
  const HL_CAT_META = {
    numbers: { label: "رقم", color: "#38BDF8" },
    measurements: { label: "قياس", color: "#A855F7" },
    prices: { label: "سعر", color: "#10B981" },
    people: { label: "شخص", color: "#F59E0B" },
    places_brands: { label: "مكان/علامة", color: "#EC4899" },
    key_concept: { label: "مميز", color: "#06B6D4" },
    section_heading: { label: "عنوان فقرة", color: "#DE3831" }
  };

  function pad2(n) { return String(Math.floor(n)).padStart(2, "0"); }
  function fmtSrt(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60), ms = Math.round((s % 1) * 1000);
    return `${pad2(h)}:${pad2(m)}:${pad2(r)},${String(ms).padStart(3, "0")}`;
  }
  function fmtVtt(sec) { return fmtSrt(sec).replace(",", "."); }
  function fmtAss(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const cs = Math.round(s * 100);
    const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), r = Math.floor((cs % 6000) / 100), c = cs % 100;
    return `${h}:${pad2(m)}:${pad2(r)}.${pad2(c)}`;
  }
  function hexToAssColor(hex) {
    const m = String(hex || "#FFFFFF").replace("#", "");
    if (m.length !== 6) return "&H00FFFFFF";
    const rr = m.slice(0, 2), gg = m.slice(2, 4), bb = m.slice(4, 6);
    return `&H00${bb}${gg}${rr}`;
  }

  function cuesToSrtStr(cues) {
    return cues.map((c, i) => `${i + 1}\n${fmtSrt(c.start)} --> ${fmtSrt(c.end)}\n${c.text}`).join("\n\n");
  }

  function saveTextFileLocal(filename, content) {
    try {
      if (typeof hasNode !== "undefined" && hasNode && typeof getAssetsDir === "function") {
        const outPath = path.join(getAssetsDir("SRT"), filename);
        fs.writeFileSync(outPath, "\uFEFF" + content, "utf8");
        if (typeof toast === "function") toast(`⬇ تم الحفظ: ${filename} داخل MediaLab AI Studio`);
        return outPath;
      }
    } catch (e) {
      if (typeof toast === "function") toast("تعذر الحفظ: " + e.message, true);
    }
    const blob = new Blob(["\uFEFF" + content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (typeof toast === "function") toast(`⬇ تم تنزيل ${filename}`);
    return filename;
  }

  function buildPremiereXml(items, titleName, fps) {
    const f = Number(fps) || 30;
    const totalSec = items.reduce((mx, it) => Math.max(mx, Number(it.end) || 0), 10);
    const totalFrames = Math.max(f * 5, Math.round(totalSec * f));
    const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const clipsXml = items.map((it, idx) => {
      const sf = Math.max(0, Math.round((Number(it.start) || 0) * f));
      const ef = Math.max(sf + Math.round(f * 0.5), Math.round((Number(it.end) || (it.start + 4)) * f));
      const dur = ef - sf;
      return `        <generatoritem id="ml-clip-${idx + 1}">
          <name>${esc(it.text)}</name>
          <duration>${dur}</duration>
          <rate><timebase>${f}</timebase><ntsc>FALSE</ntsc></rate>
          <in>0</in><out>${dur}</out>
          <start>${sf}</start><end>${ef}</end>
          <effect>
            <name>Text</name>
            <effectid>Text</effectid>
            <effectcategory>Text</effectcategory>
            <effecttype>generator</effecttype>
            <mediatype>video</mediatype>
            <parameter><parameterid>str</parameterid><name>Text</name><value>${esc(it.text)}</value></parameter>
          </effect>
        </generatoritem>`;
    }).join("\n");

    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="ml-srt-seq">
    <name>${esc(titleName || "MediaLab_SRT_Sequence")}</name>
    <duration>${totalFrames}</duration>
    <rate><timebase>${f}</timebase><ntsc>FALSE</ntsc></rate>
    <media>
      <video>
        <format><samplecharacteristics><width>1920</width><height>1080</height></samplecharacteristics></format>
        <track>
${clipsXml}
        </track>
      </video>
    </media>
  </sequence>
</xmeml>`;
  }

  function extractWordTimeline(cues) {
    const words = [];
    for (const seg of cues) {
      const wArr = String(seg.text || "").trim().split(/\s+/).filter(Boolean);
      if (!wArr.length) continue;
      const st = Math.max(0, Number(seg.start) || 0);
      const en = Math.max(st + 0.08, Number(seg.end) || st + 0.5);
      const totalW = wArr.reduce((acc, w) => acc + Math.max(1, w.length), 0);
      const dur = en - st;
      let cur = st;
      wArr.forEach((w, i) => {
        const wd = (Math.max(1, w.length) / totalW) * dur;
        const wEnd = i === wArr.length - 1 ? en : Math.min(en, cur + wd);
        words.push({ word: w, start: cur, end: Math.max(cur + 0.04, wEnd) });
        cur = wEnd;
      });
    }
    return words;
  }

  function regroupTimeline(words, maxWords, maxPauseSec) {
    const n = Math.max(1, Math.min(12, Math.round(maxWords || 5)));
    const gap = Number(maxPauseSec) || 0.85;
    const out = [];
    let buf = [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (buf.length && (buf.length >= n || (w.start - buf[buf.length - 1].end) > gap)) {
        out.push({ start: buf[0].start, end: buf[buf.length - 1].end, text: buf.map((x) => x.word).join(" ") });
        buf = [];
      }
      buf.push(w);
    }
    if (buf.length) out.push({ start: buf[0].start, end: buf[buf.length - 1].end, text: buf.map((x) => x.word).join(" ") });
    return out;
  }

  function isHallucinationLine(txt) {
    const s = String(txt || "").trim();
    if (!s) return true;
    const patterns = [
      /اشتركوا في القناة/i, /لا تنسوا الاشتراك/i, /ترجمة نانسي/i, /شكراً للمشاهدة/i,
      /thank you for watching/i, /subscribe to/i, /^\.+$/, /^[\s\-_•|]+$/
    ];
    return patterns.some((re) => re.test(s));
  }

  document.addEventListener("DOMContentLoaded", () => {
    const srtBox = document.getElementById("txtSrtContent");
    const srtInfo = document.getElementById("srtInfo");
    const updateSrtInfo = (cues) => { if (srtInfo) srtInfo.textContent = `${cues.length} cues`; };

    // Category filter toggles
    document.querySelectorAll("#hlCatFilters .lib-pill").forEach((pill) => {
      pill.addEventListener("click", () => pill.classList.toggle("active"));
    });

    // 1. Regroup words per line (MediaLab SRT subtitleRegrouper)
    const btnRegroup = document.getElementById("btnSrtRegroup");
    if (btnRegroup) btnRegroup.addEventListener("click", () => {
      if (!srtBox || !srtBox.value.trim()) return toast("أضف نص SRT أولاً", true);
      const cues = parseSrtCuesLocal(srtBox.value);
      if (!cues.length) return toast("لم يتم العثور على سطور SRT صالحة", true);
      const wpl = Math.max(1, Math.min(12, Number(document.getElementById("numSrtWordsPerLine").value) || 5));
      const regrouped = regroupTimeline(extractWordTimeline(cues), wpl, 0.85);
      srtBox.value = cuesToSrtStr(regrouped);
      updateSrtInfo(regrouped);
      toast(`✂️ تمت إعادة التقسيم إلى ${regrouped.length} سطر (${wpl} كلمات/سطر)`);
    });

    // 2. Fix Overlaps (Cue Organizer)
    const btnFixOv = document.getElementById("btnSrtFixOverlaps");
    if (btnFixOv) btnFixOv.addEventListener("click", () => {
      if (!srtBox || !srtBox.value.trim()) return toast("أضف نص SRT أولاً", true);
      const cues = parseSrtCuesLocal(srtBox.value).sort((a, b) => a.start - b.start);
      let fixed = 0;
      for (let i = 0; i < cues.length; i++) {
        if (cues[i].end <= cues[i].start + 0.15) { cues[i].end = cues[i].start + 0.5; fixed++; }
        if (i + 1 < cues.length && cues[i].end > cues[i + 1].start - 0.04) {
          cues[i].end = Math.max(cues[i].start + 0.2, cues[i + 1].start - 0.04);
          fixed++;
        }
      }
      srtBox.value = cuesToSrtStr(cues);
      updateSrtInfo(cues);
      toast(`🔧 تم فحص التوقيتات وإصلاح ${fixed} تداخل`);
    });

    // 3. Clean Whisper Hallucinations & Timestamps
    const btnCleanHal = document.getElementById("btnSrtCleanHallucinations");
    if (btnCleanHal) btnCleanHal.addEventListener("click", () => {
      if (!srtBox || !srtBox.value.trim()) return toast("أضف نص SRT أولاً", true);
      const cues = parseSrtCuesLocal(srtBox.value);
      const cleaned = cues.map((c) => ({
        start: c.start,
        end: c.end,
        text: c.text.replace(/\|{2,}/g, " ").replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, "").replace(/\s{2,}/g, " ").trim()
      })).filter((c) => !isHallucinationLine(c.text));
      const removed = cues.length - cleaned.length;
      srtBox.value = cuesToSrtStr(cleaned);
      updateSrtInfo(cleaned);
      toast(`🧹 تم تنظيف السطور وحذف ${removed} سطر هلوسة/فارغ`);
    });

    // 4. Shift Timing ±sec
    const btnShift = document.getElementById("btnSrtApplyShift");
    if (btnShift) btnShift.addEventListener("click", () => {
      if (!srtBox || !srtBox.value.trim()) return toast("أضف نص SRT أولاً", true);
      const delta = Number(document.getElementById("numSrtShiftSec").value) || 0;
      if (!delta) return toast("أدخل قيمة إزاحة غير صفرية (مثلاً 0.5 أو -0.5)", true);
      const cues = parseSrtCuesLocal(srtBox.value).map((c) => ({
        start: Math.max(0, c.start + delta),
        end: Math.max(0.2, c.end + delta),
        text: c.text
      }));
      srtBox.value = cuesToSrtStr(cues);
      toast(`⏱ تمت إزاحة ${cues.length} سطر بمقدار ${delta > 0 ? "+" : ""}${delta} ثانية`);
    });

    // 5. Find & Replace
    const btnRep = document.getElementById("btnSrtReplaceAll");
    if (btnRep) btnRep.addEventListener("click", () => {
      if (!srtBox) return;
      const findStr = document.getElementById("txtSrtFind").value;
      const repStr = document.getElementById("txtSrtReplace").value;
      if (!findStr) return toast("اكتب الكلمة المراد البحث عنها", true);
      const count = srtBox.value.split(findStr).length - 1;
      if (!count) return toast("لم يتم العثور على الكلمة في النص", true);
      srtBox.value = srtBox.value.split(findStr).join(repStr);
      toast(`✅ تم استبدال ${count} موضع بنجاح`);
    });

    // 6. Multi-Format SRT Exports (VTT, TXT, Premiere XML)
    const btnVtt = document.getElementById("btnExportVtt");
    if (btnVtt) btnVtt.addEventListener("click", () => {
      const cues = parseSrtCuesLocal(srtBox ? srtBox.value : "");
      if (!cues.length) return toast("أضف SRT أولاً", true);
      const vtt = "WEBVTT\n\n" + cues.map((c, i) => `${i + 1}\n${fmtVtt(c.start)} --> ${fmtVtt(c.end)}\n${c.text}`).join("\n\n");
      saveTextFileLocal(`medialab_subtitles_${Date.now()}.vtt`, vtt);
    });
    const btnTxt = document.getElementById("btnExportTxt");
    if (btnTxt) btnTxt.addEventListener("click", () => {
      const cues = parseSrtCuesLocal(srtBox ? srtBox.value : "");
      if (!cues.length) return toast("أضف SRT أولاً", true);
      saveTextFileLocal(`medialab_script_${Date.now()}.txt`, cues.map((c) => c.text).join("\n"));
    });
    const btnSrtXml = document.getElementById("btnExportSrtXml");
    if (btnSrtXml) btnSrtXml.addEventListener("click", () => {
      const cues = parseSrtCuesLocal(srtBox ? srtBox.value : "");
      if (!cues.length) return toast("أضف SRT أولاً", true);
      const xml = buildPremiereXml(cues, "MediaLab_Subtitles", Number(gv("gfxFps")) || 30);
      saveTextFileLocal(`medialab_subtitles_${Date.now()}.xml`, xml);
    });

    // 7. Manual Highlight Add
    const btnAddHl = document.getElementById("btnAddManualHighlight");
    if (btnAddHl) btnAddHl.addEventListener("click", () => {
      const hlDur = Math.max(1.5, Number(gv("numHlDuration")) || 4.0);
      const lastEnd = ML_HIGHLIGHTS.length ? (ML_HIGHLIGHTS[ML_HIGHLIGHTS.length - 1].start + hlDur) : 1.0;
      ML_HIGHLIGHTS.push({
        id: "hl_manual_" + Date.now(),
        text: "جملة مميزة جديدة",
        sub: "معلومة مهمة",
        type: "key_concept",
        start: Number(lastEnd.toFixed(2)),
        end: Number((lastEnd + hlDur).toFixed(2)),
        enabled: true
      });
      ML_HIGHLIGHTS = resolveSequentialHighlightsV47(ML_HIGHLIGHTS, hlDur);
      if (typeof renderHighlightList === "function") renderHighlightList();
      toast("➕ تمت إضافة جملة مميزة جديدة (4 ثواني)");
    });

    // 8. Export Highlights (SRT / ASS / Premiere XML) with exact 4.0s non-overlap timing
    const getActiveHl = () => {
      const hlDur = Math.max(1.5, Number(gv("numHlDuration")) || 4.0);
      const act = ML_HIGHLIGHTS.filter((h) => h.enabled && h.text && h.text.trim());
      return resolveSequentialHighlightsV47(act, hlDur);
    };
    const btnHlSrt = document.getElementById("btnExportHlSrt");
    if (btnHlSrt) btnHlSrt.addEventListener("click", () => {
      const act = getActiveHl();
      if (!act.length) return toast("استخرج الكابشن المميز أولاً", true);
      saveTextFileLocal(`medialab_highlights_${Date.now()}.srt`, cuesToSrtStr(act));
    });
    const btnHlAss = document.getElementById("btnExportHlAss");
    if (btnHlAss) btnHlAss.addEventListener("click", () => {
      const act = getActiveHl();
      if (!act.length) return toast("استخرج الكابشن المميز أولاً", true);
      const header = `[Script Info]\nTitle: MediaLab Highlights\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Cairo,54,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,40,40,80,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
      const evs = act.map((h) => {
        const meta = HL_CAT_META[h.type] || HL_CAT_META.key_concept;
        const c = hexToAssColor(meta.color);
        return `Dialogue: 0,${fmtAss(h.start)},${fmtAss(h.end)},Default,,0,0,0,,{\\c${c}}${h.text}`;
      }).join("\n");
      saveTextFileLocal(`medialab_highlights_${Date.now()}.ass`, header + evs);
    });
    const btnHlXml = document.getElementById("btnExportHlXml");
    if (btnHlXml) btnHlXml.addEventListener("click", () => {
      const act = getActiveHl();
      if (!act.length) return toast("استخرج الكابشن المميز أولاً", true);
      const xml = buildPremiereXml(act, "MediaLab_Highlights_4s", Number(gv("gfxFps")) || 30);
      saveTextFileLocal(`medialab_highlights_${Date.now()}.xml`, xml);
    });
  });

  /* === v26: FilmImpact 16 Favorites Auto-Load & Refresh === */
  document.addEventListener("DOMContentLoaded", () => {
    const srcSel = document.getElementById("selTransSource");
    if (srcSel && srcSel.value === "filmimpact") {
      setTimeout(() => { try { renderFilmImpactTransitionsMenu(); } catch (_) {} }, 120);
    }
    const btnRef = document.getElementById("btnRefreshFilmImpact");
    if (btnRef) {
      btnRef.addEventListener("click", async () => {
        if (srcSel) srcSel.value = "filmimpact";
        await renderFilmImpactTransitionsMenu();
        toast("🔄 تم فحص انتقالات FilmImpact المثبّتة في بريمير");
      });
    }
  });

})();

/* === v24: Visual Preview My Library (Transitions + Backgrounds + Colors + MOGRT + Unlimited Custom Sections) === */

  // Shared file/image helpers (accessible across Library, Photo Templates, Like/Sub, and Stock studios)
  const _libThumbCache = {};
  function toFileUrl(p) {
    const clean = String(p || "").replace(/\\/g, "/");
    if (/^(file|https?):\/\//i.test(clean)) return clean;
    if (/^[A-Za-z]:\//.test(clean)) return "file:///" + encodeURI(clean);
    return clean;
  }

  function getImageDataUrlLocal(filePath) {
    if (!hasNode || !filePath) return "";
    if (_libThumbCache[filePath]) return _libThumbCache[filePath];
    try {
      if (!fs.existsSync(filePath)) return "";
      const stat = fs.statSync(filePath);
      if (stat.size > 12 * 1024 * 1024) return toFileUrl(filePath);
      const ext = (path.extname(filePath) || ".png").toLowerCase().replace(".", "");
      const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : (ext === "webp" ? "image/webp" : (ext === "gif" ? "image/gif" : "image/png"));
      const b64 = fs.readFileSync(filePath).toString("base64");
      const url = `data:${mime};base64,${b64}`;
      _libThumbCache[filePath] = url;
      return url;
    } catch (_) {
      return toFileUrl(filePath);
    }
  }
  window.toFileUrl = toFileUrl;
  window.getImageDataUrlLocal = getImageDataUrlLocal;

(function initMediaLabLibraryV24() {
  const ITEMS_KEY = "ml_my_library_v1";
  const SECS_KEY = "ml_my_library_sections_v24";

  const DEFAULT_SECTIONS = [
    { id: "transition", name: "الانتقالات", icon: "✨", builtin: true },
    { id: "background", name: "خلفيات", icon: "🖼", builtin: true },
    { id: "photos", name: "قوالب الصور", icon: "🖼", builtin: true },
    { id: "likesub", name: "لايك وسبسكرايب", icon: "🔔", builtin: true },
    { id: "mogrt", name: "موجرت", icon: "📦", builtin: true }
  ];

  // 8 Built-in Animated Documentary & MediaLab Backgrounds (live canvas preview + FFmpeg render to timeline!)
  const BUILTIN_BGS = [
    {
      id: "bg_editorial_grid", name: "شبكة وثائقية داكنة", draw(c, W, H, t) {
        const g = c.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#0F172A"); g.addColorStop(1, "#1E293B");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        c.strokeStyle = "rgba(148,163,184,0.14)"; c.lineWidth = 1;
        const step = Math.max(24, W / 24), ox = (t * 18) % step;
        for (let x = -step; x < W + step; x += step) { c.beginPath(); c.moveTo(x + ox, 0); c.lineTo(x + ox, H); c.stroke(); }
        for (let y = 0; y < H; y += step) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
      }
    },
    {
      id: "bg_medialab_red", name: "نبض ميديا لاب الأحمر", draw(c, W, H, t) {
        c.fillStyle = "#11131A"; c.fillRect(0, 0, W, H);
        const r = Math.min(W, H) * (0.45 + 0.08 * Math.sin(t * 1.8));
        const g = c.createRadialGradient(W * 0.5, H * 0.5, 10, W * 0.5, H * 0.5, r);
        g.addColorStop(0, "rgba(222,56,49,0.55)"); g.addColorStop(1, "rgba(17,19,26,0)");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }
    },
    {
      id: "bg_warm_paper", name: "ورق أرشيف دافئ", draw(c, W, H, t) {
        const g = c.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#F5EFE6"); g.addColorStop(1, "#E4D7C3");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        c.fillStyle = "rgba(120,85,50,0.08)";
        for (let i = 0; i < 12; i++) {
          const y = ((i * 80 + t * 12) % (H + 40)) - 20;
          c.fillRect(0, y, W, 2);
        }
      }
    },
    {
      id: "bg_navy_bokeh", name: "بوكيه كحلي سينمائي", draw(c, W, H, t) {
        const g = c.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#091224"); g.addColorStop(1, "#162C52");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        for (let i = 0; i < 9; i++) {
          const x = ((i * 173 + t * (16 + i * 3)) % (W + 120)) - 60;
          const y = (H * ((i * 37) % 100)) / 100;
          const rad = (W * 0.04) + (i % 3) * (W * 0.025);
          const rg = c.createRadialGradient(x, y, 2, x, y, rad);
          rg.addColorStop(0, "rgba(56,189,248,0.38)"); rg.addColorStop(1, "rgba(56,189,248,0)");
          c.fillStyle = rg; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill();
        }
      }
    },
    {
      id: "bg_gold_dust", name: "ذرات ذهب وثائقية", draw(c, W, H, t) {
        c.fillStyle = "#14100C"; c.fillRect(0, 0, W, H);
        for (let i = 0; i < 28; i++) {
          const x = ((i * 97 + Math.sin(t + i) * 35) % W + W) % W;
          const y = ((H - ((i * 53 + t * 24) % (H + 20))) + H) % H;
          c.fillStyle = `rgba(245,183,0,${0.25 + 0.45 * Math.abs(Math.sin(t * 2 + i))})`;
          c.beginPath(); c.arc(x, y, Math.max(1.5, W * 0.003 * ((i % 3) + 1)), 0, Math.PI * 2); c.fill();
        }
      }
    },
    {
      id: "bg_blueprint", name: "مخطط هندسي أزرق", draw(c, W, H, t) {
        c.fillStyle = "#0B2A5B"; c.fillRect(0, 0, W, H);
        c.strokeStyle = "rgba(147,197,253,0.22)"; c.lineWidth = 1;
        const step = Math.max(20, W / 26);
        for (let x = 0; x < W; x += step) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
        for (let y = 0; y < H; y += step) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
        c.strokeStyle = "rgba(255,255,255,0.45)"; c.lineWidth = 2;
        const cx = W * 0.5, cy = H * 0.5, r = Math.min(W, H) * (0.28 + 0.03 * Math.sin(t * 2));
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      }
    },
    {
      id: "bg_vintage_film", name: "فيلم سينمائي قديم", draw(c, W, H, t) {
        const g = c.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, W * 0.7);
        g.addColorStop(0, "#3D3124"); g.addColorStop(1, "#16110C");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        c.strokeStyle = "rgba(255,235,205,0.16)"; c.lineWidth = 1.5;
        const sx = ((t * 140) % W);
        c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx, H); c.stroke();
      }
    },
    {
      id: "bg_studio_light", name: "استوديو أبيض ناعم", draw(c, W, H, t) {
        const x1 = W * (0.3 + 0.15 * Math.sin(t));
        const g = c.createLinearGradient(x1, 0, W, H);
        g.addColorStop(0, "#FFFFFF"); g.addColorStop(0.55, "#F1F5F9"); g.addColorStop(1, "#E2E8F0");
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }
    }
  ];

  function loadItems() {
    try { return JSON.parse(localStorage.getItem(ITEMS_KEY) || "[]"); } catch (_) { return []; }
  }
  function saveItems(arr) {
    try { localStorage.setItem(ITEMS_KEY, JSON.stringify(arr)); } catch (_) {}
  }
  function loadSections() {
    try {
      const saved = JSON.parse(localStorage.getItem(SECS_KEY) || "[]");
      return DEFAULT_SECTIONS.concat(Array.isArray(saved) ? saved : []);
    } catch (_) { return DEFAULT_SECTIONS.slice(); }
  }
  function saveCustomSections(all) {
    const custom = all.filter((s) => !s.builtin);
    try { localStorage.setItem(SECS_KEY, JSON.stringify(custom)); } catch (_) {}
  }



  async function renderBuiltinBgToTimeline(bg) {
    await ensureFreshProjectDir();
    if (typeof hasNode === "undefined" || !hasNode) {
      if (typeof toast === "function") toast("إدراج الخلفية يعمل داخل Premiere Pro");
      return;
    }
    const dur = Math.max(2, Math.min(60, Number(document.getElementById("numBgDur").value) || 6));
    const track = Number(document.getElementById("selBgTrack").value) || 0;
    const fps = 24;
    const W = 1920, H = 1080;
    const frames = Math.round(dur * fps);
    const bar = document.getElementById("bgProgress");
    const bin = (typeof getSettings === "function" && getSettings().ffmpegPath) ? getSettings().ffmpegPath : "ffmpeg";
    const out = path.join(getAssetsDir("Backgrounds"), `bg_${bg.id}_${Date.now()}.mp4`);
    if (typeof toast === "function") toast(`⏳ جاري تجهيز الخلفية "${bg.name}" (${dur}ث)...`);

    const ff = cp.spawn(resolveFfmpegBin(bin), [
      "-y", "-v", "error",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-crf", "20", "-an", out
    ], { windowsHide: true });
    if (ff && ff.stdin) ff.stdin.on("error", () => {});
    let ffErr = "";
    ff.stderr.on("data", (d) => (ffErr += d));
    const done = new Promise((resolve, reject) => {
      ff.on("error", (e) => reject(e));
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(ffErr.slice(-180)))));
    });
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const c2 = cv.getContext("2d", { willReadFrequently: true });
    for (let f = 0; f < frames; f++) {
      bg.draw(c2, W, H, f / fps);
      const img = c2.getImageData(0, 0, W, H);
      const buf = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
      await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
      if (bar && f % 6 === 0) bar.style.width = `${Math.round(((f + 1) / frames) * 100)}%`;
    }
    ff.stdin.end();
    await done;
    if (bar) bar.style.width = "100%";
    const res = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(out)}, ${track}, true, false)`);
    setTimeout(() => { if (bar) bar.style.width = "0%"; }, 1000);
    if (res && res.ok) toast(`✅ تمت إضافة الخلفية "${bg.name}" على V${(res.trackIndex !== undefined ? res.trackIndex : track) + 1}`);
    else toast((res && res.error) || "فشل إدراج الخلفية", true);
  }

  async function insertUserLibItem(it) {
    const tr = Number(it.track) || 1;
    const isMogrt = it.category === "mogrt" || /\.mogrt$/i.test(it.path);
    const isAudio = /\.(wav|mp3|m4a|aac)$/i.test(it.path);
    try {
      if (typeof evalPpro !== "function") {
        if (typeof toast === "function") toast("افتح الإضافة داخل بريمير لإدراج الملف");
        return;
      }
      if (isMogrt) {
        const res = await evalPpro(`MediaLabPPRO.insertMogrt(${JSON.stringify(it.path)}, ${tr})`);
        if (res && res.ok) toast(`✅ تم إدراج ${it.name} على V${tr + 1}`);
        else toast((res && res.error) || "فشل إدراج الـ MOGRT", true);
      } else {
        const res = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(it.path)}, ${tr}, true, ${isAudio})`);
        if (res && res.ok) toast(`✅ تم إدراج ${it.name} على V${(res.trackIndex !== undefined ? res.trackIndex : tr) + 1}`);
        else toast((res && res.error) || "فشل إدراج الملف — تأكد من المسار", true);
      }
    } catch (err) {
      if (typeof toast === "function") toast("خطأ: " + err.message, true);
    }
  }




  function getVideoThumbDataUrlAsync(filePath) {
    return new Promise((resolve) => {
      if (!hasNode || !filePath) return resolve("");
      if (_libThumbCache[filePath]) return resolve(_libThumbCache[filePath]);
      try {
        if (!fs.existsSync(filePath)) return resolve("");
        const cryptoMod = require("crypto");
        const hash = cryptoMod.createHash("md5").update(filePath).digest("hex").slice(0, 14);
        const thumbsDir = getAssetsDir(".thumbs");
        // v29 cache key replaces old black frames with bright peak frames!
        const thumbFile = path.join(thumbsDir, `th29_${hash}.jpg`);
        const readAndCache = () => {
          try {
            if (fs.existsSync(thumbFile) && fs.statSync(thumbFile).size > 200) {
              const url = "data:image/jpeg;base64," + fs.readFileSync(thumbFile).toString("base64");
              _libThumbCache[filePath] = url;
              return resolve(url);
            }
          } catch (_) {}
          resolve("");
        };
        if (fs.existsSync(thumbFile) && fs.statSync(thumbFile).size > 200) return readAndCache();
        const bin = (typeof getSettings === "function" && getSettings().ffmpegPath) ? getSettings().ffmpegPath : "ffmpeg";
        // FFmpeg thumbnail=n=60 analyzes frames and automatically picks the brightest, non-black peak frame!
        cp.execFile(bin, [
          "-y", "-v", "error", "-i", filePath,
          "-vf", "thumbnail=n=60,scale=320:-2", "-frames:v", "1", "-q:v", "5", thumbFile
        ], { timeout: 10000 }, (err) => {
          if (!err && fs.existsSync(thumbFile) && fs.statSync(thumbFile).size > 200) return readAndCache();
          cp.execFile(bin, [
            "-y", "-v", "error", "-ss", "0.35", "-i", filePath,
            "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", thumbFile
          ], { timeout: 8000 }, () => readAndCache());
        });
      } catch (_) {
        resolve("");
      }
    });
  }

  function makeVisualCard(it, idx, onDelete) {
    const card = document.createElement("div");
    card.className = "lib-vcard";
    const isVid = /\.(mp4|mov|webm|avi|mkv)$/i.test(it.path || "");
    const isImg = /\.(png|jpg|jpeg|webp|gif|bmp)$/i.test(it.path || "");
    const ext = ((it.path || "").split(".").pop() || "FILE").toUpperCase().slice(0, 5);
    const safeName = String(it.name || "عنصر").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    let mediaHtml = `<div class="lib-vcard-fallback"><span style="font-size:20px;">${isVid ? "🎬" : isImg ? "🖼" : /\.mogrt$/i.test(it.path) ? "📦" : "📁"}</span><span>${ext}</span></div>`;
    if (isImg) {
      const dataUrl = getImageDataUrlLocal(it.path) || toFileUrl(it.path);
      mediaHtml = `<img src="${dataUrl}" alt="${safeName}" style="width:100%;height:100%;object-fit:cover;" />`;
    }

    card.innerHTML = `
      <span class="card-num-badge">#${idx + 1}</span>
      <button type="button" class="lib-vcard-del" title="حذف">✕</button>
      <div class="lib-vcard-thumb">${mediaHtml}<span class="lib-vcard-badge">V${(Number(it.track) || 0) + 1}</span></div>
      <div class="lib-vcard-footer"><div class="lib-vcard-title">${safeName}</div></div>`;

    if (isVid) {
      const thumbBox = card.querySelector(".lib-vcard-thumb");
      getVideoThumbDataUrlAsync(it.path).then((thumbUrl) => {
        if (thumbUrl && thumbBox) {
          const fb = thumbBox.querySelector(".lib-vcard-fallback");
          const img = document.createElement("img");
          img.src = thumbUrl;
          img.alt = safeName;
          img.style.cssText = "width:100%;height:100%;object-fit:cover;display:block;";
          if (fb) fb.replaceWith(img);
        }
      });
      // Live hover video simulation for MP4/WebM
      if (/\.(mp4|webm)$/i.test(it.path || "")) {
        let hvVid = null;
        card.addEventListener("mouseenter", () => {
          if (!thumbBox) return;
          if (!hvVid) {
            hvVid = document.createElement("video");
            hvVid.src = toFileUrl(it.path);
            hvVid.muted = true; hvVid.loop = true; hvVid.playsInline = true;
            hvVid.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:2;display:none;";
            thumbBox.appendChild(hvVid);
          }
          hvVid.style.display = "block";
          try { hvVid.currentTime = 0; hvVid.play().catch(() => { hvVid.style.display = "none"; }); } catch (_) {}
        });
        card.addEventListener("mouseleave", () => {
          if (hvVid) { try { hvVid.pause(); } catch (_) {} hvVid.style.display = "none"; }
        });
      }
    }

    card.querySelector(".lib-vcard-del").addEventListener("click", (e) => {
      e.stopPropagation();
      onDelete(it.id);
    });
    card.addEventListener("click", () => insertUserLibItem(it));
    return card;
  }

  document.addEventListener("DOMContentLoaded", () => {
    // 1. Media Sub-tabs (Paste / Stock)
    document.querySelectorAll("#mediaSubTabs .sub-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#mediaSubTabs .sub-tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        ["mediaPastePane", "mediaStockPane"].forEach((pid) => {
          const el = document.getElementById(pid);
          if (el) el.classList.toggle("active", pid === btn.dataset.sub);
        });
      });
    });

    // 2. Render 8 Built-in Animated Backgrounds Grid
    const bgGrid = document.getElementById("bgBuiltinGrid");
    if (bgGrid) {
      bgGrid.innerHTML = "";
      BUILTIN_BGS.forEach((bg, idx) => {
        const card = document.createElement("div");
        card.className = "lib-vcard";
        card.innerHTML = `
          <span class="card-num-badge">#${idx + 1}</span>
          <div class="lib-vcard-thumb"><canvas width="240" height="135"></canvas></div>
          <div class="lib-vcard-footer"><div class="lib-vcard-title">#${idx + 1} ${bg.name}</div></div>`;
        const cv = card.querySelector("canvas");
        const c2 = cv.getContext("2d");
        bg.draw(c2, 240, 135, 1.2);
        let raf = 0;
        card.addEventListener("mouseenter", () => {
          const t0 = performance.now();
          const step = (now) => { bg.draw(c2, 240, 135, (now - t0) / 1000); raf = requestAnimationFrame(step); };
          raf = requestAnimationFrame(step);
        });
        card.addEventListener("mouseleave", () => { cancelAnimationFrame(raf); bg.draw(c2, 240, 135, 1.2); });
        card.addEventListener("click", () => renderBuiltinBgToTimeline(bg).catch((e) => toast(e.message, true)));
        bgGrid.appendChild(card);
      });
    }

    // 3. My Library Section Management + Visual Grids
    const secBar = document.getElementById("libSectionBar");
    const newSecBox = document.getElementById("libNewSecBox");
    const addDrawer = document.getElementById("libAddDrawer");
    const delSecBtn = document.getElementById("btnDeleteCustomSec");
    if (!secBar) return;

    let activeSecId = "transition";

    function deleteItem(id) {
      saveItems(loadItems().filter((x) => String(x.id) !== String(id)));
      renderActiveSection();
      if (typeof toast === "function") toast("تم حذف العنصر من مكتبتك");
    }

    function renderGridInto(gridEl, countEl, items, emptyMsg) {
      if (countEl) countEl.textContent = String(items.length);
      if (!gridEl) return;
      gridEl.innerHTML = "";
      if (!items.length) {
        gridEl.innerHTML = `<div class="lib-empty" style="grid-column:1 / -1;">${emptyMsg}</div>`;
        return;
      }
      items.forEach((it, i) => gridEl.appendChild(makeVisualCard(it, i, deleteItem)));
    }

    function renderActiveSection() {
      const sections = loadSections();
      const allItems = loadItems();
      const curSec = sections.find((s) => s.id === activeSecId) || sections[0];
      activeSecId = curSec.id;

      // Render section pills
      secBar.innerHTML = "";
      sections.forEach((s) => {
        const cnt = allItems.filter((x) => x.category === s.id).length;
        const extra = s.id === "transition" ? 34 + cnt : (s.id === "background" ? BUILTIN_BGS.length + cnt : (s.id === "photos" ? 20 : cnt));
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "lib-sec-pill" + (s.id === activeSecId ? " active" : "");
        const _isEn = (typeof getSettings === "function" && getSettings().uiLang === "en");
        const _enNames = { transition: "Transitions", background: "Backgrounds", photos: "Photo Templates", mogrt: "MOGRT" };
        const _dispName = (_isEn && _enNames[s.id]) ? _enNames[s.id] : s.name;
        btn.textContent = `${s.icon || "📁"} ${_dispName} (${extra})`;
        btn.addEventListener("click", () => { activeSecId = s.id; renderActiveSection(); });
        secBar.appendChild(btn);
      });
      const addSecBtn = document.createElement("button");
      addSecBtn.type = "button";
      addSecBtn.className = "lib-sec-pill add-sec-btn";
      addSecBtn.textContent = "➕ قسم جديد";
      addSecBtn.addEventListener("click", () => {
        if (newSecBox) newSecBox.style.display = newSecBox.style.display === "none" ? "flex" : "none";
      });
      secBar.appendChild(addSecBtn);

      if (delSecBtn) delSecBtn.style.display = curSec.builtin ? "none" : "inline-flex";
      const badge = document.getElementById("libCountBadge");
      if (badge) badge.textContent = `${curSec.icon || ""} ${curSec.name}`;

      // Toggle panes
      const panes = ["libPaneTransitions", "libPaneBackgrounds", "libPanePhotos", "libPaneLikeSub", "libPaneMogrt", "libPaneCustom"];
      panes.forEach((p) => { const el = document.getElementById(p); if (el) el.classList.remove("active"); });
      const addToggleBtn = document.getElementById("btnToggleLibAdd");
      if (addToggleBtn) addToggleBtn.style.display = activeSecId === "photos" ? "none" : "";
      if (activeSecId === "photos" && addDrawer) addDrawer.style.display = "none";

      const secItems = allItems.filter((x) => x.category === activeSecId);
      if (activeSecId === "transition") {
        document.getElementById("libPaneTransitions").classList.add("active");
        const wrap = document.getElementById("libCustomTransWrap");
        if (wrap) wrap.style.display = secItems.length ? "flex" : "none";
        renderGridInto(document.getElementById("libCustomTransGrid"), document.getElementById("libCustomTransCount"), secItems, "لا توجد انتقالات مضافة بعد");
      } else if (activeSecId === "background") {
        document.getElementById("libPaneBackgrounds").classList.add("active");
        renderGridInto(document.getElementById("libBgCustomGrid"), document.getElementById("libBgCustomCount"), secItems, "اضغط '➕ إضافة ملف' بالأعلى لإضافة خلفياتك الخاصة (MP4/MOV/PNG/JPG) بمعاينة حية.");
      } else if (activeSecId === "photos") {
        const phPane = document.getElementById("libPanePhotos");
        if (phPane) phPane.classList.add("active");
      } else if (activeSecId === "likesub") {
        const lsPane = document.getElementById("libPaneLikeSub");
        if (lsPane) lsPane.classList.add("active");
        renderGridInto(document.getElementById("libLikeSubCustomGrid"), document.getElementById("libLikeSubCustomCount"), secItems, "اضغط '➕ إضافة ملف / عنصر جديد داخل هذا القسم' بالأعلى لإضافة ملفات لايك وسبسكرايب الخاصة بك (MOV/MP4/GIF/PNG).");
      } else if (activeSecId === "mogrt") {
        document.getElementById("libPaneMogrt").classList.add("active");
        renderGridInto(document.getElementById("libMogrtCustomGrid"), document.getElementById("libMogrtCustomCount"), secItems, "اضغط '➕ إضافة ملف' لإضافة ملفات MOGRT مفضلة هنا أو استخدم مسح المجلد بالأعلى.");
      } else {
        document.getElementById("libPaneCustom").classList.add("active");
        const titleEl = document.getElementById("libCustomPaneTitle");
        if (titleEl) titleEl.textContent = `${curSec.icon || "📁"} ${curSec.name}`;
        const q = (document.getElementById("libSearch") ? document.getElementById("libSearch").value : "").trim().toLowerCase();
        const filtered = q ? secItems.filter((x) => (x.name + " " + x.path).toLowerCase().includes(q)) : secItems;
        renderGridInto(document.getElementById("libCustomPaneGrid"), document.getElementById("libCustomPaneCount"), filtered, `القسم "${curSec.name}" فاضي حالياً — اضغط '➕ إضافة ملف' لإضافة عناصر بمعاينة حية.`);
      }
    }

    // Drawer toggle
    const toggleAdd = document.getElementById("btnToggleLibAdd");
    if (toggleAdd && addDrawer) {
      toggleAdd.addEventListener("click", () => {
        addDrawer.style.display = addDrawer.style.display === "none" ? "flex" : "none";
      });
    }

    // Create custom section
    const btnCreateSec = document.getElementById("btnCreateNewSec");
    const btnCancelSec = document.getElementById("btnCancelNewSec");
    if (btnCancelSec) btnCancelSec.addEventListener("click", () => { if (newSecBox) newSecBox.style.display = "none"; });
    if (btnCreateSec) btnCreateSec.addEventListener("click", () => {
      const name = (document.getElementById("inpNewSecName").value || "").trim();
      const icon = (document.getElementById("inpNewSecIcon").value || "⭐").trim();
      if (!name) return toast("اكتب اسم القسم الجديد أولاً", true);
      const secs = loadSections();
      const id = "custom_" + Date.now();
      secs.push({ id, name, icon, builtin: false });
      saveCustomSections(secs);
      activeSecId = id;
      document.getElementById("inpNewSecName").value = "";
      if (newSecBox) newSecBox.style.display = "none";
      renderActiveSection();
      toast(`✅ تم إنشاء قسم "${name}" في مكتبتك!`);
    });

    if (delSecBtn) delSecBtn.addEventListener("click", () => {
      const secs = loadSections().filter((s) => s.id !== activeSecId);
      saveCustomSections(secs);
      saveItems(loadItems().filter((x) => x.category !== activeSecId));
      activeSecId = "transition";
      renderActiveSection();
      toast("🗑 تم حذف القسم المخصص");
    });

    // Multi-file picker & Whole-Folder import into ACTIVE section
    const fileInp = document.getElementById("libFileInput");
    const pathInp = document.getElementById("libFilePath");
    const nameInp = document.getElementById("libName");
    const trSel = document.getElementById("libTrack");
    const multiInfo = document.getElementById("libMultiInfo");
    let pendingMultiFiles = [];

    if (fileInp) {
      fileInp.addEventListener("change", () => {
        const files = Array.from(fileInp.files || []);
        if (!files.length) return;
        if (files.length === 1) {
          pendingMultiFiles = [];
          const f = files[0];
          if (pathInp) pathInp.value = f.path || f.name || "";
          if (nameInp && !nameInp.value.trim()) nameInp.value = (f.name || "").replace(/\.[^.]+$/, "");
          if (multiInfo) { multiInfo.style.display = "none"; multiInfo.textContent = ""; }
        } else {
          pendingMultiFiles = files.map((f) => ({
            name: (f.name || "").replace(/\.[^.]+$/, ""),
            path: f.path || f.name || ""
          })).filter((x) => x.path);
          if (pathInp) pathInp.value = `تم تحديد ${pendingMultiFiles.length} ملفات`;
          if (multiInfo) {
            multiInfo.style.display = "block";
            multiInfo.textContent = `✅ جاهز لإضافة ${pendingMultiFiles.length} ملفات دفعة واحدة — اضغط "حفظ وإضافة".`;
          }
        }
      });
    }

    const btnImportFolder = document.getElementById("btnLibImportFolder");
    if (btnImportFolder) {
      btnImportFolder.addEventListener("click", async () => {
        if (!hasNode) return toast("استيراد المجلد متاح داخل Premiere Pro", true);
        try {
          toast("📁 اختر المجلد المراد استيراد ملفاته...");
          const ps = [
            "Add-Type -AssemblyName System.Windows.Forms;",
            "$d = New-Object System.Windows.Forms.FolderBrowserDialog;",
            "$d.Description = 'Select Media Folder for MediaLab Library';",
            "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-MlOut $d.SelectedPath }"
          ].join("\n");
          const dir = await runPowerShellUtf8(ps);
          if (!dir || !fs.existsSync(dir)) return;
          const allowed = /\.(mp4|mov|avi|webm|mkv|png|jpg|jpeg|webp|gif|bmp|mogrt|wav|mp3)$/i;
          const entries = fs.readdirSync(dir).filter((fn) => allowed.test(fn));
          if (!entries.length) return toast("المجلد لا يحتوي على ملفات ميديا مدعومة.", true);
          const items = loadItems();
          const trVal = trSel ? Number(trSel.value) : 1;
          let added = 0;
          entries.forEach((fn, idx) => {
            const full = path.join(dir, fn);
            if (!items.some((x) => x.path === full && x.category === activeSecId)) {
              items.unshift({
                id: Date.now() + idx * 7 + Math.floor(Math.random() * 999),
                name: fn.replace(/\.[^.]+$/, ""),
                path: full,
                category: activeSecId,
                track: trVal
              });
              added++;
            }
          });
          saveItems(items);
          renderActiveSection();
          toast(`✅ تم استيراد ${added} ملف من المجلد بمعاينة حية!`);
        } catch (e) {
          toast("تعذر فتح المجلد: " + e.message, true);
        }
      });
    }

    const btnAdd = document.getElementById("btnLibAdd");
    if (btnAdd) {
      btnAdd.onclick = () => {
        const items = loadItems();
        const trVal = trSel ? Number(trSel.value) : 1;
        if (pendingMultiFiles.length > 0) {
          pendingMultiFiles.forEach((mf, idx) => {
            items.unshift({
              id: Date.now() + idx * 7 + Math.floor(Math.random() * 999),
              name: mf.name || mf.path.split(/[\\/]/).pop(),
              path: mf.path,
              category: activeSecId,
              track: trVal
            });
          });
          const cnt = pendingMultiFiles.length;
          pendingMultiFiles = [];
          saveItems(items);
          if (nameInp) nameInp.value = "";
          if (pathInp) pathInp.value = "";
          if (multiInfo) { multiInfo.style.display = "none"; multiInfo.textContent = ""; }
          if (fileInp) fileInp.value = "";
          renderActiveSection();
          return toast(`✅ تمت إضافة ${cnt} ملفات دفعة واحدة!`);
        }
        const p = (pathInp ? pathInp.value : "").trim();
        const n = (nameInp ? nameInp.value : "").trim() || p.split(/[\\/]/).pop();
        if (!p) return toast("اختر ملفات أو مجلد أولاً", true);
        items.unshift({
          id: Date.now() + Math.floor(Math.random() * 999),
          name: n,
          path: p,
          category: activeSecId,
          track: trVal
        });
        saveItems(items);
        if (nameInp) nameInp.value = "";
        if (pathInp) pathInp.value = "";
        if (fileInp) fileInp.value = "";
        renderActiveSection();
        toast(`✅ تمت إضافة "${n}" بنجاح!`);
      };
    }
    const libSearch = document.getElementById("libSearch");
    if (libSearch) libSearch.addEventListener("input", renderActiveSection);

    window.__mlRefreshLibLang = renderActiveSection;
    renderActiveSection();
  });

  /* === v26: FilmImpact 16 Favorites Auto-Load & Refresh === */
  document.addEventListener("DOMContentLoaded", () => {
    const srcSel = document.getElementById("selTransSource");
    if (srcSel && srcSel.value === "filmimpact") {
      setTimeout(() => { try { renderFilmImpactTransitionsMenu(); } catch (_) {} }, 120);
    }
    const btnRef = document.getElementById("btnRefreshFilmImpact");
    if (btnRef) {
      btnRef.addEventListener("click", async () => {
        if (srcSel) srcSel.value = "filmimpact";
        await renderFilmImpactTransitionsMenu();
        toast("🔄 تم فحص انتقالات FilmImpact المثبّتة في بريمير");
      });
    }
  });

})();


  /* === v26: FilmImpact 16 Favorites Auto-Load & Refresh === */
  document.addEventListener("DOMContentLoaded", () => {
    const srcSel = document.getElementById("selTransSource");
    if (srcSel && srcSel.value === "filmimpact") {
      setTimeout(() => { try { renderFilmImpactTransitionsMenu(); } catch (_) {} }, 120);
    }
    const btnRef = document.getElementById("btnRefreshFilmImpact");
    if (btnRef) {
      btnRef.addEventListener("click", async () => {
        if (srcSel) srcSel.value = "filmimpact";
        await renderFilmImpactTransitionsMenu();
        toast("🔄 تم فحص انتقالات FilmImpact المثبّتة في بريمير");
      });
    }
  });


  /* =========================================================================
   * v29: PHOTO TEMPLATES STUDIO (Inside My Library — 20 Templates, 1-6 Photos)
   * ========================================================================= */
  (function initPhotoTemplatesStudioV29() {
    let targetCount = 1;
    let selectedTplId = 1;
    let loadedPhotos = [];

    function roundRectPath(ctx, x, y, w, h, r) {
      const rr = Math.min(r || 0, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    }

    function drawCover(ctx, img, x, y, w, h, scaleExtra) {
      if (!img || !img.naturalWidth) {
        ctx.fillStyle = "#1E293B"; ctx.fillRect(x, y, w, h); return;
      }
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const sc = Math.max(w / iw, h / ih) * (scaleExtra || 1);
      const dw = iw * sc, dh = ih * sc;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      ctx.restore();
    }

    function drawContainSmart(ctx, img, x, y, w, h, radius, scaleExtra) {
      if (!img || !img.naturalWidth) {
        ctx.fillStyle = "#1E293B"; roundRectPath(ctx, x, y, w, h, radius || 0); ctx.fill(); return null;
      }
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const sc = Math.min(w / iw, h / ih) * (scaleExtra || 1);
      const dw = iw * sc, dh = ih * sc;
      const dx = x + (w - dw) / 2, dy = y + (h - dh) / 2;
      ctx.save(); roundRectPath(ctx, dx, dy, dw, dh, radius || 0); ctx.clip();
      const _cSlot = _curPhotoSlotIdx++;
      const _ct = _curPhotoAnimT;
      const _cDelay = 0.14 + _cSlot * 0.06;
      const _cRaw = (_ct - _cDelay) / 0.24;
      const _cProg = _ct >= 0.99 ? 1 : easeOutCubicV33(_cRaw);
      if (_cProg <= 0.005) { ctx.restore(); return null; }
      const _cBack = _ct >= 0.99 ? 1 : easeOutBackV45(_cRaw);
      const _cAlpha = Math.max(0, Math.min(1, _cProg * 1.15));
      const _cTy = (1 - _cBack) * h * 0.16;
      const _cSc = 0.90 + 0.10 * _cBack;
      ctx.globalAlpha = _cAlpha;
      ctx.translate(dx + dw / 2, dy + dh / 2 + _cTy);
      ctx.scale(_cSc, _cSc);
      ctx.translate(-(dx + dw / 2), -(dy + dh / 2));
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      return { dx, dy, dw, dh };
    }

    let _curPhotoTplId = 1;
    let _curPhotoAnimT = 1.0;
    let _curPhotoSlotIdx = 0;

    function easeOutCubicV33(u) {
      const c = Math.max(0, Math.min(1, u));
      return 1 - Math.pow(1 - c, 3);
    }
    function easeOutBackV45(u) {
      const c = Math.max(0, Math.min(1, u));
      const c1 = 1.35, c3 = c1 + 1;
      return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
    }

    function drawRoundedPhoto(ctx, img, x, y, w, h, r, borderCol, borderW, scaleExtra) {
      const slotIdx = _curPhotoSlotIdx++;
      const t = _curPhotoAnimT;
      const delay = 0.14 + slotIdx * 0.06;
      const rawP = (t - delay) / 0.24;
      const prog = t >= 0.99 ? 1 : easeOutCubicV33(rawP);
      if (prog <= 0.005) return;

      const animType = _curPhotoTplId % 8;
      let tx = 0, ty = 0, sc = 1, rot = 0, alpha = prog;
      if (animType === 0) { ty = (1 - prog) * h * 0.35; }
      else if (animType === 1) { tx = (1 - prog) * w * 0.42 * (slotIdx % 2 === 0 ? -1 : 1); }
      else if (animType === 2) { sc = 0.65 + 0.35 * prog; }
      else if (animType === 3) { ty = -(1 - prog) * h * 0.32; rot = (1 - prog) * 0.09 * (slotIdx % 2 === 0 ? -1 : 1); }
      else if (animType === 4) { sc = 1.22 - 0.22 * prog; }
      else if (animType === 5) { tx = (1 - prog) * w * 0.35; ty = (1 - prog) * h * 0.18; }
      else if (animType === 6) { sc = 0.78 + 0.22 * prog; rot = (1 - prog) * -0.07; }
      else { ty = (1 - prog) * h * 0.22; sc = 0.9 + 0.1 * prog; }

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.translate(x + w / 2 + tx, y + h / 2 + ty);
      if (rot) ctx.rotate(rot);
      if (sc !== 1) ctx.scale(sc, sc);
      ctx.translate(-(x + w / 2), -(y + h / 2));

      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = Math.max(6, w * 0.03);
      ctx.shadowOffsetY = Math.max(3, h * 0.015);
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = "#0F172A"; ctx.fill();
      ctx.restore();

      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.clip();
      if (img && img.naturalWidth) {
        ctx.save();
        try { ctx.filter = "blur(14px) brightness(0.42)"; } catch (_) {}
        drawCover(ctx, img, x - w * 0.06, y - h * 0.06, w * 1.12, h * 1.12, 1.04);
        ctx.restore();
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const gentleScale = 1 + Math.max(0, t - 0.35) * 0.035;
        const fitSc = Math.min(w / iw, h / ih) * gentleScale;
        const dw = iw * fitSc, dh = ih * fitSc;
        ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      }
      ctx.restore();

      if (borderW > 0) {
        ctx.save(); roundRectPath(ctx, x, y, w, h, r);
        ctx.strokeStyle = borderCol || "#FFFFFF"; ctx.lineWidth = borderW; ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    function drawBlurBackdrop(ctx, img, W, H) {
      if (img && img.naturalWidth) {
        ctx.save();
        try { ctx.filter = `blur(${Math.round(W * 0.022)}px) brightness(0.45)`; } catch (_) {}
        drawCover(ctx, img, -W * 0.08, -H * 0.08, W * 1.16, H * 1.16, 1.05);
        ctx.restore();
      } else {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, "#0F172A"); g.addColorStop(1, "#1E293B");
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
    }

    function drawCaptionBanner(ctx, caption, W, H, accent) {
      if (!caption) return;
      const bh = H * 0.125, by = H - bh - H * 0.038, bx = W * 0.08, bw = W * 0.84;
      ctx.save();
      roundRectPath(ctx, bx, by, bw, bh, bh * 0.25);
      ctx.fillStyle = "rgba(15,23,42,0.88)"; ctx.fill();
      ctx.fillStyle = accent || "#DE3831";
      roundRectPath(ctx, bx + bw - W * 0.012, by + bh * 0.16, W * 0.008, bh * 0.68, 4); ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 ${Math.round(H * 0.046)}px "Cairo","Segoe UI",Tahoma,sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(caption.slice(0, 60), W / 2, by + bh / 2);
      ctx.restore();
    }

    function drawPlaceholder(ctx, x, y, w, h, num) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.06);
      ctx.fillStyle = "#1E293B"; ctx.fill();
      ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.lineWidth = Math.max(1.5, w * 0.006); ctx.stroke();
      ctx.fillStyle = "rgba(226,232,240,0.65)";
      ctx.font = `700 ${Math.round(Math.min(w, h) * 0.18)}px "Segoe UI",sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(`+${num}`, x + w / 2, y + h / 2);
      ctx.restore();
    }

    function drawGridCells(ctx, W, H, photos, t, caption, n, bgCol, borderCol, accent) {
      ctx.fillStyle = bgCol; ctx.fillRect(0, 0, W, H);
      const pad = W * 0.032, gap = W * 0.014;
      const availH = H - pad * 2 - (caption ? H * 0.13 : 0);
      const cols = n <= 3 ? n : (n === 4 ? 2 : 3);
      const rows = Math.ceil(n / cols);
      const cw = (W - pad * 2 - gap * (cols - 1)) / cols;
      const ch = (availH - gap * (rows - 1)) / rows;
      for (let i = 0; i < n; i++) {
        const rx = pad + (i % cols) * (cw + gap);
        const ry = pad + Math.floor(i / cols) * (ch + gap);
        if (photos[i] && photos[i].img) drawRoundedPhoto(ctx, photos[i].img, rx, ry, cw, ch, W * 0.012, borderCol, 2, 1 + t * 0.05);
        else drawPlaceholder(ctx, rx, ry, cw, ch, i + 1);
      }
      drawCaptionBanner(ctx, caption, W, H, accent);
    }

    const PHOTO_TEMPLATES = [
      { id: 1, name: "إطار سينمائي ضبابي", minP: 1, maxP: 1, tag: "تلقائي", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img; drawBlurBackdrop(ctx, p0, W, H);
        const padX = W * 0.09, padY = H * 0.08, boxH = H - padY * 2 - (cap ? H * 0.12 : 0);
        if (p0) { const fit = drawContainSmart(ctx, p0, padX, padY, W - padX * 2, boxH, W * 0.015, 1 + t * 0.045); if (fit) { ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.lineWidth = Math.max(2, W * 0.0025); roundRectPath(ctx, fit.dx, fit.dy, fit.dw, fit.dh, W * 0.015); ctx.stroke(); } }
        else drawPlaceholder(ctx, padX, padY, W - padX * 2, boxH, 1);
        drawCaptionBanner(ctx, cap, W, H, "#DE3831");
      }},
      { id: 2, name: "بولارويد وثائقي مائل", minP: 1, maxP: 1, tag: "وثائقي", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img;
        const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#111827"); g.addColorStop(1, "#1F2937"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const fw = W * 0.54, fh = H * 0.78;
        ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((-2.2 + t * 1.4) * Math.PI / 180);
        ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = W * 0.03; ctx.fillStyle = "#F8FAFC"; roundRectPath(ctx, -fw / 2, -fh / 2, fw, fh, W * 0.01); ctx.fill(); ctx.shadowBlur = 0;
        const m = fw * 0.05;
        if (p0) drawCover(ctx, p0, -fw / 2 + m, -fh / 2 + m, fw - m * 2, fh * 0.78, 1 + t * 0.05);
        else drawPlaceholder(ctx, -fw / 2 + m, -fh / 2 + m, fw - m * 2, fh * 0.78, 1);
        if (cap) { ctx.fillStyle = "#0F172A"; ctx.font = `700 ${Math.round(H * 0.04)}px "Cairo","Segoe UI",sans-serif`; ctx.textAlign = "center"; ctx.fillText(cap.slice(0, 42), 0, fh / 2 - fh * 0.065); }
        ctx.restore();
      }},
      { id: 3, name: "بطاقة ميديا لاب إخبارية", minP: 1, maxP: 1, tag: "إخباري", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img; drawBlurBackdrop(ctx, p0, W, H);
        ctx.fillStyle = "#DE3831"; ctx.fillRect(0, 0, W, H * 0.018);
        if (p0) drawRoundedPhoto(ctx, p0, W * 0.1, H * 0.09, W * 0.8, H * 0.7, W * 0.014, "#DE3831", Math.max(2, W * 0.003), 1 + t * 0.05);
        else drawPlaceholder(ctx, W * 0.1, H * 0.09, W * 0.8, H * 0.7, 1);
        drawCaptionBanner(ctx, cap || "MediaLab Studio", W, H, "#DE3831");
      }},
      { id: 4, name: "إطار زجاجي عائم", minP: 1, maxP: 1, tag: "مودرن", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img; drawBlurBackdrop(ctx, p0, W, H);
        const gy = Math.sin(t * Math.PI) * H * 0.015; const bx = W * 0.11, by = H * 0.09 - gy, bw = W * 0.78, bh = H * 0.76;
        ctx.save(); roundRectPath(ctx, bx - W * 0.014, by - H * 0.02, bw + W * 0.028, bh + H * 0.04, W * 0.022);
        ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,0.32)"; ctx.lineWidth = Math.max(1.5, W * 0.002); ctx.stroke(); ctx.restore();
        if (p0) drawContainSmart(ctx, p0, bx, by, bw, bh, W * 0.014, 1 + t * 0.04); else drawPlaceholder(ctx, bx, by, bw, bh, 1);
        drawCaptionBanner(ctx, cap, W, H, "#38BDF8");
      }},
      { id: 5, name: "أرشيف تاريخي دافئ", minP: 1, maxP: 1, tag: "أرشيفي", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img;
        const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#F3EBDD"); g.addColorStop(1, "#DECDB2"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        if (p0) { const fit = drawContainSmart(ctx, p0, W * 0.12, H * 0.1, W * 0.76, H * 0.74, W * 0.006, 1 + t * 0.04); if (fit) { ctx.strokeStyle = "#785838"; ctx.lineWidth = Math.max(3, W * 0.005); ctx.strokeRect(fit.dx, fit.dy, fit.dw, fit.dh); } }
        else drawPlaceholder(ctx, W * 0.12, H * 0.1, W * 0.76, H * 0.74, 1);
        drawCaptionBanner(ctx, cap, W, H, "#B45309");
      }},
      { id: 6, name: "نافذة متصفح عصرية", minP: 1, maxP: 1, tag: "تقني", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img; drawBlurBackdrop(ctx, p0, W, H);
        const wx = W * 0.1, wy = H * 0.08, ww = W * 0.8, wh = H * 0.8, topH = H * 0.065;
        roundRectPath(ctx, wx, wy, ww, wh, W * 0.015); ctx.fillStyle = "#1E293B"; ctx.fill();
        ["#EF4444", "#F59E0B", "#10B981"].forEach((col, i) => { ctx.beginPath(); ctx.arc(wx + W * 0.025 + i * W * 0.022, wy + topH / 2, H * 0.012, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); });
        if (p0) drawContainSmart(ctx, p0, wx + W * 0.01, wy + topH + H * 0.01, ww - W * 0.02, wh - topH - H * 0.02, W * 0.008, 1 + t * 0.04);
        else drawPlaceholder(ctx, wx + W * 0.01, wy + topH + H * 0.01, ww - W * 0.02, wh - topH - H * 0.02, 1);
        drawCaptionBanner(ctx, cap, W, H, "#38BDF8");
      }},
      { id: 7, name: "غلاف مجلة فخم", minP: 1, maxP: 1, tag: "مجلة", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img;
        ctx.fillStyle = "#09090B"; ctx.fillRect(0, 0, W, H);
        if (p0) drawCover(ctx, p0, W * 0.04, H * 0.04, W * 0.92, H * 0.92, 1 + t * 0.06);
        else drawPlaceholder(ctx, W * 0.04, H * 0.04, W * 0.92, H * 0.92, 1);
        ctx.strokeStyle = "#F5B700"; ctx.lineWidth = Math.max(4, W * 0.006); ctx.strokeRect(W * 0.04, H * 0.04, W * 0.92, H * 0.92);
        drawCaptionBanner(ctx, cap || "FEATURE STORY", W, H, "#F5B700");
      }},
      { id: 8, name: "إطار نيون سينمائي", minP: 1, maxP: 1, tag: "نيون", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img;
        ctx.fillStyle = "#050814"; ctx.fillRect(0, 0, W, H);
        const bx = W * 0.12, by = H * 0.1, bw = W * 0.76, bh = H * 0.76;
        ctx.save(); ctx.shadowColor = "#38BDF8"; ctx.shadowBlur = W * 0.03;
        if (p0) drawRoundedPhoto(ctx, p0, bx, by, bw, bh, W * 0.018, "#38BDF8", Math.max(2, W * 0.004), 1 + t * 0.05);
        else drawPlaceholder(ctx, bx, by, bw, bh, 1);
        ctx.restore();
        drawCaptionBanner(ctx, cap, W, H, "#38BDF8");
      }},
      { id: 9, name: "قصاصة جريدة وثائقية", minP: 1, maxP: 1, tag: "صحفي", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img;
        ctx.fillStyle = "#E8E2D5"; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#18181B"; ctx.fillRect(W * 0.06, H * 0.06, W * 0.88, H * 0.012);
        ctx.fillRect(W * 0.06, H * 0.13, W * 0.88, H * 0.005);
        ctx.font = `900 ${Math.round(H * 0.042)}px Georgia,serif`; ctx.textAlign = "center"; ctx.fillText("MEDIALAB CHRONICLE", W / 2, H * 0.112);
        if (p0) drawContainSmart(ctx, p0, W * 0.08, H * 0.16, W * 0.84, H * 0.66, 4, 1 + t * 0.04);
        else drawPlaceholder(ctx, W * 0.08, H * 0.16, W * 0.84, H * 0.66, 1);
        drawCaptionBanner(ctx, cap, W, H, "#18181B");
      }},
      { id: 10, name: "شاشة موبايل / ريلز", minP: 1, maxP: 1, tag: "سوشيال", draw(ctx, W, H, photos, t, cap) {
        const p0 = photos[0] && photos[0].img; drawBlurBackdrop(ctx, p0, W, H);
        const ph = H * 0.86, pw = ph * 0.52, px = (W - pw) / 2, py = (H - ph) / 2;
        roundRectPath(ctx, px - 8, py - 8, pw + 16, ph + 16, W * 0.026); ctx.fillStyle = "#0F172A"; ctx.fill();
        if (p0) drawRoundedPhoto(ctx, p0, px, py, pw, ph, W * 0.02, "#334155", 3, 1 + t * 0.05);
        else drawPlaceholder(ctx, px, py, pw, ph, 1);
        drawCaptionBanner(ctx, cap, W, H, "#EC4899");
      }},
      { id: 11, name: "تقسيم جانبي متوازن", minP: 2, maxP: 6, tag: "2-6 صور", draw(ctx, W, H, photos, t, cap, cnt) {
        drawGridCells(ctx, W, H, photos, t, cap, Math.max(2, Math.min(6, cnt || 2)), "#0B1120", "rgba(255,255,255,0.3)", "#DE3831");
      }},
      { id: 12, name: "شبكة بنتو عصرية (Bento)", minP: 2, maxP: 6, tag: "2-6 صور", draw(ctx, W, H, photos, t, cap, cnt) {
        const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#0F172A"); g.addColorStop(1, "#1E1B4B"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const n = Math.max(2, Math.min(6, cnt || 3)); const pad = W * 0.032, gap = W * 0.014;
        const availH = H - pad * 2 - (cap ? H * 0.13 : 0);
        const mainW = (W - pad * 2 - gap) * 0.54, sideW = (W - pad * 2 - gap) - mainW;
        if (photos[0] && photos[0].img) drawRoundedPhoto(ctx, photos[0].img, pad, pad, mainW, availH, W * 0.016, "rgba(255,255,255,0.35)", 2, 1 + t * 0.05);
        else drawPlaceholder(ctx, pad, pad, mainW, availH, 1);
        const sideCnt = n - 1, sCols = sideCnt >= 4 ? 2 : 1, sRows = Math.ceil(sideCnt / sCols);
        const cw = (sideW - gap * (sCols - 1)) / sCols, ch = (availH - gap * (sRows - 1)) / sRows;
        for (let i = 0; i < sideCnt; i++) {
          const rx = pad + mainW + gap + (i % sCols) * (cw + gap), ry = pad + Math.floor(i / sCols) * (ch + gap);
          if (photos[i + 1] && photos[i + 1].img) drawRoundedPhoto(ctx, photos[i + 1].img, rx, ry, cw, ch, W * 0.012, "rgba(255,255,255,0.3)", 2, 1 + t * 0.05);
          else drawPlaceholder(ctx, rx, ry, cw, ch, i + 2);
        }
        drawCaptionBanner(ctx, cap, W, H, "#A855F7");
      }},
      { id: 13, name: "شريط فيلم سينمائي", minP: 2, maxP: 6, tag: "سينمائي", draw(ctx, W, H, photos, t, cap, cnt) {
        ctx.fillStyle = "#09090B"; ctx.fillRect(0, 0, W, H);
        const n = Math.max(2, Math.min(6, cnt || 3)), stripY = H * 0.14, stripH = H * 0.72;
        ctx.fillStyle = "#18181B"; ctx.fillRect(0, stripY, W, stripH);
        ctx.fillStyle = "#E4E4E7";
        for (let sx = W * 0.02; sx < W; sx += W * 0.045) { ctx.fillRect(sx, stripY + H * 0.02, W * 0.022, H * 0.032); ctx.fillRect(sx, stripY + stripH - H * 0.052, W * 0.022, H * 0.032); }
        const gap = W * 0.012, pad = W * 0.024, cw = (W - pad * 2 - gap * (n - 1)) / n, iy = stripY + H * 0.075, ih = stripH - H * 0.15;
        for (let i = 0; i < n; i++) {
          const rx = pad + i * (cw + gap);
          if (photos[i] && photos[i].img) drawRoundedPhoto(ctx, photos[i].img, rx, iy, cw, ih, W * 0.006, "#27272A", 2, 1 + t * 0.05);
          else drawPlaceholder(ctx, rx, iy, cw, ih, i + 1);
        }
        drawCaptionBanner(ctx, cap, W, H, "#F59E0B");
      }},
      { id: 14, name: "بطاقات بولارويد متداخلة", minP: 2, maxP: 6, tag: "إبداعي", draw(ctx, W, H, photos, t, cap, cnt) {
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.05, W / 2, H / 2, W * 0.7); g.addColorStop(0, "#1E293B"); g.addColorStop(1, "#090D16"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const n = Math.max(2, Math.min(6, cnt || 3));
        const cardW = W * (n <= 2 ? 0.42 : (n <= 4 ? 0.27 : 0.21)), cardH = H * (n <= 3 ? 0.62 : 0.48);
        const span = W * 0.78, step = n > 1 ? span / (n - 1) : 0, startX = W / 2 - span / 2;
        for (let i = 0; i < n; i++) {
          const cx = startX + i * step, cy = H * 0.48 + ((i % 2 === 0 ? -1 : 1) * H * 0.06);
          const ang = ((i - (n - 1) / 2) * 4.5 + (t - 0.5) * 2) * Math.PI / 180;
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
          ctx.fillStyle = "#FFFFFF"; ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = W * 0.02;
          roundRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, W * 0.008); ctx.fill(); ctx.shadowBlur = 0;
          const m = cardW * 0.055;
          if (photos[i] && photos[i].img) drawCover(ctx, photos[i].img, -cardW / 2 + m, -cardH / 2 + m, cardW - m * 2, cardH * 0.8, 1 + t * 0.04);
          else drawPlaceholder(ctx, -cardW / 2 + m, -cardH / 2 + m, cardW - m * 2, cardH * 0.8, i + 1);
          ctx.restore();
        }
        drawCaptionBanner(ctx, cap, W, H, "#DE3831");
      }},
      { id: 15, name: "مقارنة احترافية (VS)", minP: 2, maxP: 2, tag: "مقارنة", draw(ctx, W, H, photos, t, cap) {
        ctx.fillStyle = "#0F172A"; ctx.fillRect(0, 0, W, H); const half = W / 2;
        if (photos[0] && photos[0].img) drawCover(ctx, photos[0].img, 0, 0, half - 3, H, 1 + t * 0.05); else drawPlaceholder(ctx, W * 0.02, H * 0.04, half - W * 0.04, H * 0.92, 1);
        if (photos[1] && photos[1].img) drawCover(ctx, photos[1].img, half + 3, 0, half - 3, H, 1 + t * 0.05); else drawPlaceholder(ctx, half + W * 0.02, H * 0.04, half - W * 0.04, H * 0.92, 2);
        ctx.fillStyle = "#DE3831"; ctx.fillRect(half - W * 0.004, 0, W * 0.008, H);
        ctx.beginPath(); ctx.arc(half, H / 2, H * 0.085, 0, Math.PI * 2); ctx.fillStyle = "#DE3831"; ctx.fill();
        ctx.lineWidth = Math.max(2, W * 0.003); ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
        ctx.fillStyle = "#FFFFFF"; ctx.font = `900 ${Math.round(H * 0.055)}px "Segoe UI",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("VS", half, H / 2);
        drawCaptionBanner(ctx, cap, W, H, "#DE3831");
      }},
      { id: 16, name: "لوحة معرض وثائقي", minP: 2, maxP: 6, tag: "معرض", draw(ctx, W, H, photos, t, cap, cnt) {
        drawGridCells(ctx, W, H, photos, t, cap || "MediaLab Documentary", Math.max(2, Math.min(6, cnt || 3)), "#F1F5F9", "#FFFFFF", "#DE3831");
      }},
      { id: 17, name: "كولاج مائل ديناميكي", minP: 2, maxP: 4, tag: "ديناميكي", draw(ctx, W, H, photos, t, cap, cnt) {
        ctx.fillStyle = "#0F172A"; ctx.fillRect(0, 0, W, H);
        const n = Math.max(2, Math.min(4, cnt || 3));
        const slant = W * 0.06, sliceW = (W + slant) / n;
        for (let i = 0; i < n; i++) {
          const x0 = i * sliceW - slant * 0.5;
          ctx.save(); ctx.beginPath();
          ctx.moveTo(x0 + slant, 0); ctx.lineTo(x0 + sliceW + slant, 0); ctx.lineTo(x0 + sliceW, H); ctx.lineTo(x0, H); ctx.closePath(); ctx.clip();
          if (photos[i] && photos[i].img) drawCover(ctx, photos[i].img, x0, 0, sliceW + slant, H, 1 + t * 0.06);
          else { ctx.fillStyle = i % 2 ? "#1E293B" : "#334155"; ctx.fillRect(x0, 0, sliceW + slant, H); }
          ctx.restore();
          ctx.strokeStyle = "#DE3831"; ctx.lineWidth = Math.max(3, W * 0.004);
          ctx.beginPath(); ctx.moveTo(x0 + slant, 0); ctx.lineTo(x0, H); ctx.stroke();
        }
        drawCaptionBanner(ctx, cap, W, H, "#DE3831");
      }},
      { id: 18, name: "شبكة إنستجرام نظيفة", minP: 2, maxP: 6, tag: "سوشيال", draw(ctx, W, H, photos, t, cap, cnt) {
        drawGridCells(ctx, W, H, photos, t, cap, Math.max(2, Math.min(6, cnt || 4)), "#FFFFFF", "#E2E8F0", "#0F172A");
      }},
      { id: 19, name: "شريط أخبار متعدد", minP: 2, maxP: 6, tag: "إخباري", draw(ctx, W, H, photos, t, cap, cnt) {
        drawGridCells(ctx, W, H, photos, t, cap || "BREAKING NEWS", Math.max(2, Math.min(6, cnt || 3)), "#18181B", "#DE3831", "#DE3831");
      }},
      { id: 20, name: "لوحة تحقيقات بدبابيس", minP: 2, maxP: 6, tag: "تحقيقات", draw(ctx, W, H, photos, t, cap, cnt) {
        const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#3E2C1E"); g.addColorStop(1, "#241911"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const n = Math.max(2, Math.min(6, cnt || 4));
        const cols = n <= 3 ? n : (n === 4 ? 2 : 3), rows = Math.ceil(n / cols);
        const pad = W * 0.05, gap = W * 0.03, availH = H - pad * 2 - (cap ? H * 0.12 : 0);
        const cw = (W - pad * 2 - gap * (cols - 1)) / cols, ch = (availH - gap * (rows - 1)) / rows;
        // Red detective string
        ctx.strokeStyle = "rgba(222,56,49,0.75)"; ctx.lineWidth = Math.max(2, W * 0.0025); ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const cx = pad + (i % cols) * (cw + gap) + cw / 2, cy = pad + Math.floor(i / cols) * (ch + gap) + ch * 0.08;
          if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
        }
        ctx.stroke();
        for (let i = 0; i < n; i++) {
          const rx = pad + (i % cols) * (cw + gap), ry = pad + Math.floor(i / cols) * (ch + gap);
          if (photos[i] && photos[i].img) drawRoundedPhoto(ctx, photos[i].img, rx, ry, cw, ch, 4, "#F8FAFC", Math.max(4, W * 0.005), 1 + t * 0.04);
          else drawPlaceholder(ctx, rx, ry, cw, ch, i + 1);
          ctx.beginPath(); ctx.arc(rx + cw / 2, ry + ch * 0.06, Math.max(4, W * 0.007), 0, Math.PI * 2);
          ctx.fillStyle = "#DE3831"; ctx.fill();
        }
        drawCaptionBanner(ctx, cap, W, H, "#DE3831");
      }}
    ];
    [3, 7, 8, 18, 19].forEach((id) => { const i = PHOTO_TEMPLATES.findIndex((t) => t.id === id); if (i >= 0) PHOTO_TEMPLATES.splice(i, 1); });

    function getMatchingTemplates() {
      return PHOTO_TEMPLATES.filter((tpl) => targetCount >= tpl.minP && targetCount <= tpl.maxP);
    }

    function loadImgFromSrc(srcUrl) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("تعذر قراءة الصورة"));
        img.src = srcUrl;
      });
    }

    function readFileAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ""));
        fr.onerror = () => reject(new Error("تعذر قراءة الملف"));
        fr.readAsDataURL(file);
      });
    }

    function pushLoadedPhoto(img, name) {
      if (loadedPhotos.length >= targetCount) {
        if (targetCount < 6) targetCount = Math.min(6, loadedPhotos.length + 1);
        else loadedPhotos.shift();
      }
      loadedPhotos.push({ id: Date.now() + Math.random(), img, w: img.naturalWidth, h: img.naturalHeight, name: name || "photo" });
    }

    async function addPhotoFilesFromFileList(fileList) {
      const files = Array.from(fileList || []);
      let added = 0;
      for (let i = 0; i < files.length; i++) {
        try {
          const dataUrl = await readFileAsDataUrl(files[i]);
          if (!dataUrl) continue;
          const img = await loadImgFromSrc(dataUrl);
          pushLoadedPhoto(img, files[i].name);
          added++;
        } catch (_) {}
      }
      syncCountButtonsUI(); renderPhotoSlotsUI(); renderPhotoTemplatesGrid(); renderMainPhotoPreview();
      if (added) toast(`✅ تم تحميل ${added} صورة في القالب!`);
    }

    async function addPhotoFromDiskPath(fp) {
      const dataUrl = getImageDataUrlLocal(fp) || toFileUrl(fp);
      const img = await loadImgFromSrc(dataUrl);
      pushLoadedPhoto(img, fp.split(/[\\/]/).pop());
      syncCountButtonsUI(); renderPhotoSlotsUI(); renderPhotoTemplatesGrid(); renderMainPhotoPreview();
    }

    function syncCountButtonsUI() {
      document.querySelectorAll("#photoCountBar .photo-cnt-btn").forEach((b) => {
        b.classList.toggle("active", Number(b.dataset.cnt) === targetCount);
      });
      const hint = document.getElementById("photoModeHint");
      if (hint) hint.textContent = targetCount === 1 ? "قوالب صورة واحدة (10 تصاميم)" : `قوالب ${targetCount} صور`;
      const badge = document.getElementById("photoCountBadge");
      if (badge) badge.textContent = `${Math.min(loadedPhotos.length, targetCount)} / ${targetCount} صور`;
      const matching = getMatchingTemplates();
      if (!matching.some((m) => m.id === selectedTplId) && matching.length) selectedTplId = matching[0].id;
    }

    function renderPhotoSlotsUI() {
      const bar = document.getElementById("photoSlotsBar");
      if (!bar) return;
      const badge = document.getElementById("photoCountBadge");
      if (badge) badge.textContent = `${Math.min(loadedPhotos.length, targetCount)} / ${targetCount} صور`;
      if (!loadedPhotos.length) {
        bar.innerHTML = `<div class="photo-slot-empty">اضغط "📂 تحميل صور من الجهاز" أو "📋 لصق صورة (Ctrl+V)"</div>`;
        return;
      }
      bar.innerHTML = "";
      loadedPhotos.slice(0, 6).forEach((p, idx) => {
        const chip = document.createElement("div");
        chip.className = "photo-slot-chip";
        chip.innerHTML = `<img src="${p.img.src}" alt="" /><span class="photo-slot-num">#${idx + 1}</span><button type="button" class="photo-slot-rm" title="إزالة">✕</button><div class="photo-slot-arrows"><button type="button" class="photo-slot-mv" data-dir="-1" title="تحريك للأمام">◀</button><button type="button" class="photo-slot-mv" data-dir="1" title="تحريك للخلف">▶</button></div>`;
        chip.querySelector(".photo-slot-rm").addEventListener("click", () => {
          loadedPhotos.splice(idx, 1);
          renderPhotoSlotsUI(); renderMainPhotoPreview(); renderPhotoTemplatesGrid();
        });
        chip.querySelectorAll(".photo-slot-mv").forEach((mvBtn) => {
          mvBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const dir = Number(mvBtn.dataset.dir);
            const targetIdx = idx + dir;
            if (targetIdx < 0 || targetIdx >= loadedPhotos.length) return;
            const tmp = loadedPhotos[idx];
            loadedPhotos[idx] = loadedPhotos[targetIdx];
            loadedPhotos[targetIdx] = tmp;
            renderPhotoSlotsUI(); renderMainPhotoPreview(); renderPhotoTemplatesGrid();
          });
        });
        bar.appendChild(chip);
      });
    }

    function renderMainPhotoPreview() {
      const cv = document.getElementById("photoPreviewCanvas");
      if (!cv) return;
      const ctx = cv.getContext("2d");
      const tpl = PHOTO_TEMPLATES.find((x) => x.id === selectedTplId) || getMatchingTemplates()[0];
      if (!tpl) return;
      const cap = (document.getElementById("inpPhotoCaption")?.value || "").trim();
      ctx.clearRect(0, 0, cv.width, cv.height);
      _curPhotoTplId = tpl.id; _curPhotoAnimT = 0.72; _curPhotoSlotIdx = 0; tpl.draw(ctx, cv.width, cv.height, loadedPhotos, 0.72, cap, targetCount);
      const selBadge = document.getElementById("photoTplSelectedBadge");
      if (selBadge) selBadge.textContent = `#${tpl.id} ${tpl.name}`;
    }

    function renderPhotoTemplatesGrid() {
      const grid = document.getElementById("photoTplGrid");
      if (!grid) return;
      const list = getMatchingTemplates();
      grid.innerHTML = "";
      const cap = (document.getElementById("inpPhotoCaption")?.value || "").trim();
      list.forEach((tpl) => {
        const card = document.createElement("div");
        card.className = "photo-tpl-card" + (tpl.id === selectedTplId ? " active" : "");
        card.innerHTML = `<canvas width="240" height="135"></canvas><div class="photo-tpl-meta"><span>#${tpl.id} ${tpl.name}</span><span class="photo-tpl-tag">${tpl.tag}</span></div>`;
        const c = card.querySelector("canvas").getContext("2d");
        _curPhotoTplId = tpl.id; _curPhotoAnimT = 0.72; _curPhotoSlotIdx = 0; tpl.draw(c, 240, 135, loadedPhotos, 0.72, cap, targetCount);
        card.addEventListener("click", () => {
          selectedTplId = tpl.id;
          grid.querySelectorAll(".photo-tpl-card").forEach((el) => el.classList.remove("active"));
          card.classList.add("active");
          renderMainPhotoPreview();
        });
        grid.appendChild(card);
      });
    }

    async function renderPhotoTemplateToTimeline() {
      await ensureFreshProjectDir();
      if (!loadedPhotos.length) return toast("حمّل أو الصق صورة واحدة على الأقل أولاً!", true);
      if (!hasNode) return toast("إدراج القالب يعمل داخل Premiere Pro فقط", true);
      const tpl = PHOTO_TEMPLATES.find((x) => x.id === selectedTplId) || getMatchingTemplates()[0];
      const dur = Math.max(2, Math.min(30, Number(document.getElementById("numPhotoDur").value) || 5));
      const track = Number(document.getElementById("selPhotoTrack").value) || 1;
      const cap = (document.getElementById("inpPhotoCaption")?.value || "").trim();
      const fps = 24, W = 1920, H = 1080;
      const frames = Math.round(dur * fps);
      const bar = document.getElementById("photoProgress");
      const bin = (typeof getSettings === "function" && getSettings().ffmpegPath) ? getSettings().ffmpegPath : "ffmpeg";
      const out = path.join(getAssetsDir("PhotoTemplates"), `photo_tpl_${tpl.id}_${Date.now()}.mp4`);

      toast(`⏳ جاري تجهيز القالب #${tpl.id} (${dur}ث)...`);
      const ff = cp.spawn(resolveFfmpegBin(bin), [
        "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "-",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-crf", "19", "-g", String(fps), "-movflags", "+faststart", "-an", out
      ], { windowsHide: true });
      if (ff && ff.stdin) ff.stdin.on("error", () => {});
      let ffErr = "";
      ff.stderr.on("data", (d) => (ffErr += d));
      const done = new Promise((resolve, reject) => {
        ff.on("error", (e) => reject(e));
        ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(ffErr.slice(-180)))));
      });
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const c2 = cv.getContext("2d", { willReadFrequently: true });
      for (let f = 0; f < frames; f++) {
        const _ft = f / Math.max(1, frames - 1); _curPhotoTplId = tpl.id; _curPhotoAnimT = _ft; _curPhotoSlotIdx = 0; c2.clearRect(0, 0, W, H); c2.save(); tpl.draw(c2, W, H, loadedPhotos, _ft, cap, targetCount); c2.restore();
        const img = c2.getImageData(0, 0, W, H);
        const buf = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
        await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
        if (bar && f % 6 === 0) bar.style.width = `${Math.round(((f + 1) / frames) * 100)}%`;
      }
      try { if (ff && ff.stdin && !ff.stdin.destroyed) ff.stdin.end(); } catch (_) {}
      await done;
      if (bar) bar.style.width = "100%";
      const res = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(out)}, ${track}, true, false)`);
      setTimeout(() => { if (bar) bar.style.width = "0%"; }, 1000);
      if (res && res.ok) toast(`✅ تم إدراج قالب الصور #${tpl.id} على V${(res.trackIndex !== undefined ? res.trackIndex : track) + 1}!`);
      else toast((res && res.error) || "فشل إدراج القالب", true);
    }

    document.addEventListener("DOMContentLoaded", () => {
      const cntBar = document.getElementById("photoCountBar");
      if (!cntBar) return;

      cntBar.querySelectorAll(".photo-cnt-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          targetCount = Number(btn.dataset.cnt) || 1;
          syncCountButtonsUI(); renderPhotoTemplatesGrid(); renderMainPhotoPreview();
        });
      });

      const inpFiles = document.getElementById("inpPhotoFiles");
      if (inpFiles) {
        inpFiles.addEventListener("change", async () => {
          if (inpFiles.files && inpFiles.files.length) await addPhotoFilesFromFileList(inpFiles.files);
          inpFiles.value = "";
        });
      }

      const btnPaste = document.getElementById("btnPhotoPasteClip");
      if (btnPaste) {
        btnPaste.addEventListener("click", async () => {
          try {
            toast("📋 جاري لصق الصورة من الكليب بورد...");
            const fp = await grabClipboardImageFile("PhotoTemplates");
            await addPhotoFromDiskPath(fp);
            toast("✅ تمت إضافة الصورة للقالب تلقائياً!");
          } catch (e) {
            toast(e.message, true);
          }
        });
      }

      // Instant native browser Ctrl+V paste when Photo Templates pane is visible!
      window.addEventListener("paste", async (e) => {
        const pane = document.getElementById("libPanePhotos");
        const libTab = document.getElementById("tab-lib");
        if (!pane || !pane.classList.contains("active") || !libTab || !libTab.classList.contains("active")) return;
        const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
        const imgFiles = items.filter((it) => it.type && it.type.startsWith("image/")).map((it) => it.getAsFile()).filter(Boolean);
        if (imgFiles.length) {
          e.preventDefault();
          await addPhotoFilesFromFileList(imgFiles);
        } else if (btnPaste) {
          e.preventDefault();
          btnPaste.click();
        }
      });

      const inpCap = document.getElementById("inpPhotoCaption");
      if (inpCap) inpCap.addEventListener("input", () => { renderMainPhotoPreview(); renderPhotoTemplatesGrid(); });

      const btnClear = document.getElementById("btnClearPhotoSlots");
      if (btnClear) {
        btnClear.addEventListener("click", () => {
          loadedPhotos = [];
          renderPhotoSlotsUI(); renderMainPhotoPreview(); renderPhotoTemplatesGrid();
          toast("🗑 تم مسح الصور");
        });
      }

      const btnRender = document.getElementById("btnRenderPhotoTpl");
      if (btnRender) btnRender.addEventListener("click", () => renderPhotoTemplateToTimeline().catch((e) => toast(e.message, true)));

      syncCountButtonsUI(); renderPhotoSlotsUI(); renderPhotoTemplatesGrid(); renderMainPhotoPreview();
    });
  })();


  window.addEventListener("focus", () => {
    try { ensureFreshProjectDir(); } catch (_) {}
  });


/* === v33: Collapsible Accordions (All Closed by Default), Custom Template Pool & Upload Highlights === */
(function initV33StudioUpgrades() {
  function initCollapsibleCardsV33() {
    document.querySelectorAll(".ml-card").forEach((card) => {
      if (card.dataset.v33Acc) return;
      const header = card.querySelector(":scope > .ml-card-header");
      if (!header) return;
      card.dataset.v33Acc = "1";
      card.classList.add("ml-collapsible", "collapsed");

      const body = document.createElement("div");
      body.className = "ml-card-body";
      const siblings = [];
      let cur = header.nextSibling;
      while (cur) {
        siblings.push(cur);
        cur = cur.nextSibling;
      }
      siblings.forEach((n) => body.appendChild(n));
      card.appendChild(body);

      const arrow = document.createElement("span");
      arrow.className = "ml-acc-arrow";
      arrow.textContent = "▾";
      header.appendChild(arrow);

      header.addEventListener("click", (ev) => {
        if (ev.target && ev.target.closest("button, input, select, a")) return;
        card.classList.toggle("collapsed");
      });
    });
  }

  function populateCustomPoolBox(selectId, boxId, modeSelectId) {
    const sel = document.getElementById(selectId);
    const box = document.getElementById(boxId);
    const modeSel = document.getElementById(modeSelectId);
    if (!sel || !box || !modeSel) return;

    const rebuild = () => {
      const prevChecked = new Set(Array.from(box.querySelectorAll("input:checked")).map((i) => i.value));
      box.innerHTML = "";
      Array.from(sel.options).forEach((op, idx) => {
        if (!op.value) return;
        const lbl = document.createElement("label");
        const isChecked = prevChecked.size ? prevChecked.has(op.value) : idx < 4;
        lbl.className = "ml-pool-pill" + (isChecked ? " checked" : "");
        lbl.innerHTML = `<input type="checkbox" value="${op.value}" ${isChecked ? "checked" : ""} /><span>${op.textContent}</span>`;
        const cb = lbl.querySelector("input");
        cb.addEventListener("change", () => lbl.classList.toggle("checked", cb.checked));
        box.appendChild(lbl);
      });
    };

    const syncOpen = () => {
      box.classList.toggle("open", modeSel.value === "custom");
      if (modeSel.value === "custom" && !box.children.length) rebuild();
    };
    modeSel.addEventListener("change", syncOpen);
    setTimeout(() => { rebuild(); syncOpen(); }, 450);
  }

  function parseTimeToSecV33(ts) {
    const m = String(ts || "").trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/);
    if (!m) return null;
    const h = m[1] ? Number(m[1]) : 0;
    const mn = Number(m[2]) || 0;
    const sc = Number(m[3]) || 0;
    const ms = m[4] ? Number(m[4].padEnd(3, "0")) / 1000 : 0;
    return h * 3600 + mn * 60 + sc + ms;
  }

  function parseUploadedHighlightsText(rawText, fileName) {
    const text = String(rawText || "").replace(/^\uFEFF/, "").trim();
    if (!text) return [];
    const ext = String(fileName || "").toLowerCase();

    if (ext.endsWith(".json") || text.startsWith("[")) {
      try {
        const arr = JSON.parse(text);
        if (Array.isArray(arr)) {
          return arr.map((it, idx) => ({
            id: Date.now() + idx,
            text: String(it.text || it.title || it.caption || "").trim(),
            sub: String(it.sub || "").trim(),
            start: typeof it.start === "number" ? it.start : (parseTimeToSecV33(it.start) ?? idx * 5),
            end: typeof it.end === "number" ? it.end : ((typeof it.start === "number" ? it.start : idx * 5) + 4),
            type: it.type || "key_concept",
            enabled: true
          })).filter((x) => x.text);
        }
      } catch (_) {}
    }

    if (text.includes("-->")) {
      const blocks = text.split(/\r?\n\s*\r?\n/);
      const out = [];
      blocks.forEach((b, idx) => {
        const lines = b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const tLineIdx = lines.findIndex((l) => l.includes("-->"));
        if (tLineIdx >= 0) {
          const [a, b2] = lines[tLineIdx].split("-->");
          const st = parseTimeToSecV33(a);
          const en = parseTimeToSecV33(b2);
          const body = lines.slice(tLineIdx + 1).join(" ").trim();
          if (body && st !== null) {
            out.push({ id: Date.now() + idx, text: body, start: st, end: en || st + 4, type: "key_concept", enabled: true });
          }
        }
      });
      if (out.length) return out;
    }

    const srtBox = document.getElementById("txtSrtContent");
    const srtCues = (srtBox && typeof parseSrtCuesLocal === "function") ? parseSrtCuesLocal(srtBox.value || "") : [];
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines.map((line, idx) => {
      let type = "key_concept";
      let clean = line;
      if (/^(عنوان|heading|title)\s*[:\-–]/i.test(clean)) {
        type = "section_heading";
        clean = clean.replace(/^(عنوان|heading|title)\s*[:\-–]\s*/i, "").trim();
      }
      let st = null;
      const tm = clean.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:|]?\s*(.+)$/);
      if (tm) {
        st = parseTimeToSecV33(tm[1]);
        clean = tm[2].trim();
      }
      if (st === null && srtCues.length) {
        const normNeedle = clean.replace(/[^\u0621-\u064Aa-zA-Z0-9]+/g, "").slice(0, 14);
        const hit = normNeedle ? srtCues.find((c) => c.text.replace(/[^\u0621-\u064Aa-zA-Z0-9]+/g, "").includes(normNeedle)) : null;
        st = hit ? hit.start : idx * 5;
      }
      if (st === null) st = idx * 5;
      return { id: Date.now() + idx, text: clean, start: st, end: st + 4.0, type, enabled: true };
    }).filter((x) => x.text);
  }

  document.addEventListener("DOMContentLoaded", () => {
    initCollapsibleCardsV33();
    populateCustomPoolBox("selHighlightStyle", "hlCustomPoolBox", "selHlMixMode");
    populateCustomPoolBox("selHeadingStyle", "headCustomPoolBox", "selHeadingMixMode");
    populateCustomPoolBox("selGfxSyncHeading", "gfxHeadCustomPoolBox", "selGfxHeadMixMode");
    populateCustomPoolBox("selGfxSyncHighlight", "gfxHlCustomPoolBox", "selGfxHlMixMode");

    const inpUp = document.getElementById("inpUploadHighlights");
    const btnUp1 = document.getElementById("btnUploadHighlightsSrt");
    const btnUp2 = document.getElementById("btnUploadHighlightsGfx");
    if (btnUp1 && inpUp) btnUp1.addEventListener("click", () => inpUp.click());
    if (btnUp2 && inpUp) btnUp2.addEventListener("click", () => inpUp.click());
    if (inpUp) {
      inpUp.addEventListener("change", () => {
        const f = inpUp.files && inpUp.files[0];
        if (!f) return;
        const fr = new FileReader();
        fr.onload = () => {
          const items = parseUploadedHighlightsText(fr.result, f.name);
          if (!items.length) return toast("لم يتم العثور على جمل صالحة داخل الملف.", true);
          if (Array.isArray(ML_HIGHLIGHTS)) {
            ML_HIGHLIGHTS.length = 0;
            items.forEach((it) => ML_HIGHLIGHTS.push(it));
          }
          if (typeof renderHighlightsList === "function") renderHighlightsList();
          if (typeof updateGfxSyncCount === "function") updateGfxSyncCount();
          toast(`✅ تم رفع ${items.length} جملة كابشن مميز بنجاح! اختر القالب أو المجموعة واضغط تطبيق.`);
          inpUp.value = "";
        };
        fr.readAsText(f, "utf-8");
      });
    }
  });
})();


/* === v34/v36: Groq Whisper Large v3 Turbo (Word-Level Exact Timestamps) + Live API Key Tester === */
async function transcribeVoiceWithGroqV34(fileObj, onStatus) {
  const s = getSettings();
  const groqKeys = parseKeyPoolV33(s.keyGroq);
  if (!groqKeys.length) throw new Error("أضف مفتاح Groq API في الإعدادات (⚙) أولاً لتشغيل تفريغ الصوت عبر Groq.");
  const langEl = document.getElementById("selVoiceLang");
  const lang = langEl ? langEl.value : "ar";

  let uploadBlob = fileObj;
  let uploadName = fileObj.name || "audio.mp3";

  // Compress via FFmpeg if > 18MB so Groq 25MB limit is never exceeded
  if (hasNode && fileObj.path && fileObj.size > 18 * 1024 * 1024) {
    if (onStatus) onStatus("ضغط الصوت لـ Groq...");
    const bin = s.ffmpegPath || "ffmpeg";
    const tmpMp3 = path.join(os.tmpdir(), `ml_groq_${Date.now()}.mp3`);
    await new Promise((resolve, reject) => {
      cp.execFile(bin, ["-y", "-i", fileObj.path, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", tmpMp3], (err) => {
        if (err) reject(new Error("FFmpeg audio prep failed: " + err.message));
        else resolve();
      });
    });
    const buf = fs.readFileSync(tmpMp3);
    try { fs.unlinkSync(tmpMp3); } catch (_) {}
    uploadBlob = new Blob([buf], { type: "audio/mpeg" });
    uploadName = "audio.mp3";
  }

  const groqSttModels = ["whisper-large-v3-turbo", "whisper-large-v3"];
  let lastErr = "Groq Whisper failed";

  for (let mi = 0; mi < groqSttModels.length; mi++) {
    const model = groqSttModels[mi];
    for (let ki = 0; ki < groqKeys.length; ki++) {
      const kIdx = ((window.__mlGroqCursor || 0) + ki) % groqKeys.length;
      const k = groqKeys[kIdx];
      try {
        if (onStatus) onStatus(`Groq (${model})...`);
        const fd = new FormData();
        fd.append("file", uploadBlob, uploadName);
        fd.append("model", model);
        fd.append("response_format", "verbose_json");
        fd.append("timestamp_granularities[]", "word");
        fd.append("timestamp_granularities[]", "segment");
        if (lang && lang !== "auto") fd.append("language", lang);
        const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${k}` },
          body: fd
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) window.__mlGroqCursor = (kIdx + 1) % groqKeys.length;
        if (resp.ok && Array.isArray(data.words)) {
          window.__mlExactWords = data.words.map((w) => ({ word: String(w.word || "").trim(), start: Number(w.start) || 0, end: Number(w.end) || 0 })).filter((w) => w.word);
        }
        if (resp.ok && (Array.isArray(data.words) || Array.isArray(data.segments) || data.text)) {
          // v36: Prefer exact word-level timestamps so captions appear the EXACT moment each word is spoken!
          if (Array.isArray(data.words) && data.words.length > 0) {
            const wplEl = document.getElementById("numSrtWordsPerLine");
            const maxWords = Math.max(2, Math.min(10, Number(wplEl ? wplEl.value : 5) || 5));
            const cues = [];
            let cur = [];
            for (let wi = 0; wi < data.words.length; wi++) {
              const w = data.words[wi];
              const wTxt = String(w.word || "").trim();
              if (!wTxt) continue;
              const wStart = Number(w.start) || 0;
              const wEnd = Math.max(wStart + 0.08, Number(w.end) || (wStart + 0.25));
              if (cur.length > 0) {
                const prevEnd = cur[cur.length - 1].end;
                const gap = wStart - prevEnd;
                const endsPunct = /[.!?؟،]$/.test(cur[cur.length - 1].word);
                if (gap > 0.38 || cur.length >= maxWords || (endsPunct && cur.length >= 3)) {
                  cues.push({
                    start: cur[0].start,
                    end: cur[cur.length - 1].end,
                    text: cur.map((x) => x.word).join(" ").trim()
                  });
                  cur = [];
                }
              }
              cur.push({ word: wTxt, start: wStart, end: wEnd });
            }
            if (cur.length) {
              cues.push({
                start: cur[0].start,
                end: cur[cur.length - 1].end,
                text: cur.map((x) => x.word).join(" ").trim()
              });
            }
            if (cues.length) {
              return cues.map((c, idx) =>
                `${idx + 1}\n${fmtSrtTimeV47(c.start)} --> ${fmtSrtTimeV47(Math.max(c.start + 0.25, c.end))}\n${c.text}`
              ).join("\n\n");
            }
          }
          const segs = Array.isArray(data.segments) && data.segments.length
            ? data.segments
            : [{ start: 0, end: 5, text: data.text || "" }];
          const lines = segs.map((sg, idx) => {
            const st = fmtSrtTimeV47(Number(sg.start) || 0);
            const en = fmtSrtTimeV47(Math.max((Number(sg.start) || 0) + 0.4, Number(sg.end) || ((Number(sg.start) || 0) + 3)));
            return `${idx + 1}\n${st} --> ${en}\n${String(sg.text || "").trim()}`;
          });
          return lines.join("\n\n");
        }
        lastErr = data?.error?.message || `HTTP ${resp.status} (${model})`;
      } catch (e) {
        lastErr = e.message;
      }
    }
  }
  throw new Error("فشل تفريغ الصوت عبر Groq: " + lastErr);
}

document.addEventListener("DOMContentLoaded", () => {
  const btnTest = document.getElementById("btnTestAllApiKeys");
  if (!btnTest) return;
  btnTest.addEventListener("click", async () => {
    const outEl = document.getElementById("apiKeysTestResult");
    btnTest.disabled = true;
    if (outEl) outEl.textContent = "⏳ جاري اختبار كل المفاتيح...";
    const report = [];
    const gemKeys = parseKeyPoolV33(document.getElementById("keyGemini")?.value || "");
    const groqKeys = parseKeyPoolV33(document.getElementById("keyGroq")?.value || "");
    const dsKey = (document.getElementById("keyDeepSeek")?.value || "").trim();
    const oaiKey = (document.getElementById("keyOpenAI")?.value || "").trim();
    const orKey = (document.getElementById("keyOtherAi")?.value || "").trim();

    if (gemKeys.length) {
      for (let i = 0; i < gemKeys.length; i++) {
        try {
          const r = await callGeminiWithFailover("Reply with OK only.", gemKeys[i]);
          report.push(`✅ Gemini Key #${i + 1}: شغال (${r.model})`);
        } catch (e) {
          report.push(`❌ Gemini Key #${i + 1}: ${e.message.slice(0, 75)}`);
        }
      }
    }
    if (groqKeys.length) {
      for (let i = 0; i < groqKeys.length; i++) {
        const r = await callOpenAiCompatibleProviderV34("groq", groqKeys[i], "", "Reply with OK only.");
        report.push(r.ok ? `✅ Groq Key #${i + 1}: شغال (${r.model})` : `❌ Groq Key #${i + 1}: ${String(r.error).slice(0, 75)}`);
      }
    }
    if (dsKey) {
      const r = await callOpenAiCompatibleProviderV34("deepseek", dsKey, "", "Reply with OK only.");
      report.push(r.ok ? `✅ DeepSeek: شغال (${r.model})` : `❌ DeepSeek: ${String(r.error).slice(0, 75)}`);
    }
    if (oaiKey) {
      const r = await callOpenAiCompatibleProviderV34("openai", oaiKey, "", "Reply with OK only.");
      report.push(r.ok ? `✅ ChatGPT / OpenAI: شغال (${r.model})` : `❌ ChatGPT / OpenAI: ${String(r.error).slice(0, 75)}`);
    }
    if (orKey) {
      const r = await callOpenAiCompatibleProviderV34("openrouter", orKey, "", "Reply with OK only.");
      report.push(r.ok ? `✅ OpenRouter: شغال (${r.model})` : `❌ OpenRouter: ${String(r.error).slice(0, 75)}`);
    }
    if (!report.length) report.push("⚠️ لم يتم إدخال أي مفتاح API للاختبار.");
    if (outEl) outEl.textContent = report.join("\n");
    btnTest.disabled = false;
  });
});


  /* === v38: Professional Like & Subscribe Animated Studio (12 Built-in Pro Designs + Custom Uploads) === */
  (function initLikeSubStudioV38() {
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function easeOutBack(t) {
      t = clamp01(t);
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    function easeOutCubic(t) { t = clamp01(t); return 1 - Math.pow(1 - t, 3); }
    function rrect(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }
    function drawThumbIcon(c, cx, cy, s, active, colorOn, colorOff) {
      c.save();
      c.translate(cx, cy);
      const sc = active ? (1 + 0.18 * Math.sin(active * Math.PI)) : 1;
      c.scale(sc, sc);
      c.fillStyle = active ? colorOn : colorOff;
      // Clean stylized thumbs-up vector
      rrect(c, -s * 0.55, -s * 0.05, s * 0.32, s * 0.62, s * 0.08);
      c.fill();
      c.beginPath();
      c.moveTo(-s * 0.16, -s * 0.02);
      c.lineTo(s * 0.05, -s * 0.55);
      c.quadraticCurveTo(s * 0.26, -s * 0.56, s * 0.22, -s * 0.22);
      c.lineTo(s * 0.18, -s * 0.06);
      c.lineTo(s * 0.52, -s * 0.06);
      c.quadraticCurveTo(s * 0.65, -s * 0.06, s * 0.62, s * 0.10);
      c.lineTo(s * 0.54, s * 0.48);
      c.quadraticCurveTo(s * 0.50, s * 0.58, s * 0.36, s * 0.58);
      c.lineTo(-s * 0.16, s * 0.58);
      c.closePath();
      c.fill();
      c.restore();
    }
    function drawBellIcon(c, cx, cy, s, ringT, color) {
      c.save();
      c.translate(cx, cy);
      const angle = ringT > 0 ? Math.sin(ringT * Math.PI * 5) * 0.34 * (1 - ringT * 0.4) : 0;
      c.rotate(angle);
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, -s * 0.12, s * 0.36, Math.PI, 0, false);
      c.lineTo(s * 0.48, s * 0.34);
      c.lineTo(-s * 0.48, s * 0.34);
      c.closePath();
      c.fill();
      c.beginPath();
      c.arc(0, s * 0.44, s * 0.15, 0, Math.PI * 2);
      c.fill();
      if (ringT > 0.05 && ringT < 0.95) {
        c.strokeStyle = color;
        c.lineWidth = Math.max(1.5, s * 0.1);
        c.beginPath(); c.arc(0, -s * 0.06, s * 0.62, -0.55, 0.25); c.stroke();
        c.beginPath(); c.arc(0, -s * 0.06, s * 0.62, Math.PI - 0.25, Math.PI + 0.55); c.stroke();
      }
      c.restore();
    }
    function drawHeartIcon(c, cx, cy, s, color) {
      c.save();
      c.translate(cx, cy);
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, s * 0.48);
      c.bezierCurveTo(-s * 0.72, s * 0.02, -s * 0.66, -s * 0.58, 0, -s * 0.16);
      c.bezierCurveTo(s * 0.66, -s * 0.58, s * 0.72, s * 0.02, 0, s * 0.48);
      c.fill();
      c.restore();
    }
    function drawCursor(c, x, y, s, clicking) {
      c.save();
      c.translate(x, y);
      const sc = clicking ? 0.85 : 1;
      c.scale(sc, sc);
      c.fillStyle = "#FFFFFF";
      c.strokeStyle = "#0F172A";
      c.lineWidth = Math.max(1.5, s * 0.1);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, s * 0.95);
      c.lineTo(s * 0.26, s * 0.70);
      c.lineTo(s * 0.46, s * 1.05);
      c.lineTo(s * 0.62, s * 0.96);
      c.lineTo(s * 0.42, s * 0.62);
      c.lineTo(s * 0.72, s * 0.60);
      c.closePath();
      c.fill();
      c.stroke();
      c.restore();
    }
    function drawSparks(c, cx, cy, u, burstT, colors) {
      if (burstT <= 0 || burstT >= 1) return;
      c.save();
      c.globalAlpha = 1 - burstT;
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + 0.2;
        const dist = (22 + burstT * 78) * u;
        c.fillStyle = colors[i % colors.length];
        c.beginPath();
        c.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, Math.max(2, (6 - burstT * 4) * u), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    function getAnchor(W, H, pos, bw, bh) {
      const m = W * 0.05;
      if (pos === "bottom-right") return { x: W - bw - m, y: H - bh - H * 0.07 };
      if (pos === "bottom-left") return { x: m, y: H - bh - H * 0.07 };
      if (pos === "top-right") return { x: W - bw - m, y: H * 0.07 };
      return { x: (W - bw) / 2, y: H - bh - H * 0.07 };
    }

    function getLabels(lang) {
      return lang === "en"
        ? { like: "LIKE", sub: "SUBSCRIBE", subbed: "SUBSCRIBED ✓", hint: "Don't forget to Like & Subscribe" }
        : { like: "أعجبني", sub: "اشترك", subbed: "تم الاشتراك ✓", hint: "لا تنسَ الإعجاب والاشتراك في القناة" };
    }

    // Universal envelope: smooth entrance (0..0.18), hold/interactions (0.18..0.84), smooth exit (0.84..1.0)
    function envAlpha(t) {
      if (t < 0.14) return easeOutCubic(t / 0.14);
      if (t > 0.86) return easeOutCubic((1 - t) / 0.14);
      return 1;
    }

    function drawYouTubeBadge(c, cx, cy, w, h, bgCol, playCol) {
      c.save();
      rrect(c, cx - w / 2, cy - h / 2, w, h, h * 0.28);
      c.fillStyle = bgCol || "#FF0000";
      c.fill();
      const pw = w * 0.26, ph = h * 0.34;
      c.beginPath();
      c.moveTo(cx - pw * 0.45, cy - ph);
      c.lineTo(cx + pw * 0.85, cy);
      c.lineTo(cx - pw * 0.45, cy + ph);
      c.closePath();
      c.fillStyle = playCol || "#FFFFFF";
      c.fill();
      c.restore();
    }

    const LIKE_SUB_TEMPLATES = [
      {
        id: 1, name: "يوتيوب أبيض كلاسيك (White Bar)", tag: "أبيض وأحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 880 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x + bw / 2, y + bh / 2 + (1 - pIn) * 48 * u);
          c.scale(0.92 + 0.08 * pIn, 0.92 + 0.08 * pIn);
          c.translate(-bw / 2, -bh / 2);

          c.shadowColor = "rgba(0,0,0,0.34)"; c.shadowBlur = 28 * u; c.shadowOffsetY = 8 * u;
          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0; c.shadowOffsetY = 0;
          c.lineWidth = 2 * u; c.strokeStyle = "rgba(220,38,38,0.18)"; c.stroke();

          // YouTube Play Object + Channel Name
          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);

          // Like Pill
          const lx = bw - 436 * u;
          rrect(c, lx, 24 * u, 80 * u, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + 40 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#DC2626", "#334155");

          // Subscribe Pill
          const sx = bw - 342 * u, sw = 232 * u;
          const scSub = subbed ? 1 + 0.07 * Math.sin(clamp01((t - 0.54) / 0.14) * Math.PI) : 1;
          c.save(); c.translate(sx + sw / 2, bh / 2); c.scale(scSub, scSub);
          rrect(c, -sw / 2, -37 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, 0, 2 * u);
          c.restore();

          // Bell
          const bx = bw - 62 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 30 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");

          if (subbed) drawSparks(c, sx + sw / 2, bh / 2, u, clamp01((t - 0.54) / 0.22), ["#FF0000", "#FFFFFF", "#FCA5A5"]);
          c.restore();
        }
      },
      {
        id: 2, name: "يوتيوب زجاجي شفاف (Frosted Glass)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.66 ? clamp01((t - 0.66) / 0.22) : 0;
          const bw = 880 * u, bh = 120 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 42 * u);

          rrect(c, 0, 0, bw, bh, 26 * u);
          c.fillStyle = "rgba(255, 255, 255, 0.15)"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = "rgba(255, 255, 255, 0.48)"; c.stroke();

          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#FFFFFF";
          c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = 10 * u;
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);
          c.shadowBlur = 0;

          const lx = bw - 434 * u;
          rrect(c, lx, 24 * u, 78 * u, 72 * u, 18 * u);
          c.fillStyle = liked ? "#FFFFFF" : "rgba(255,255,255,0.16)"; c.fill();
          c.lineWidth = 1.5 * u; c.strokeStyle = "rgba(255,255,255,0.35)"; c.stroke();
          drawThumbIcon(c, lx + 39 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FF0000", "#FFFFFF");

          const sx = bw - 342 * u, sw = 230 * u;
          rrect(c, sx, 24 * u, sw, 72 * u, 18 * u);
          c.fillStyle = subbed ? "rgba(255,255,255,0.92)" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 62 * u;
          rrect(c, bx - 35 * u, 24 * u, 70 * u, 72 * u, 18 * u);
          c.fillStyle = bellT > 0 ? "#FFFFFF" : "rgba(255,255,255,0.16)"; c.fill();
          c.strokeStyle = "rgba(255,255,255,0.35)"; c.stroke();
          drawBellIcon(c, bx, bh / 2, 28 * u, bellT, bellT > 0 ? "#FF0000" : "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 3, name: "أحمر سينمائي (YouTube Red)", tag: "أحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.17), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 880 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 46 * u);

          const gr = c.createLinearGradient(0, 0, bw, bh);
          gr.addColorStop(0, "#E11D48"); gr.addColorStop(0.5, "#DE3831"); gr.addColorStop(1, "#B91C1C");
          c.shadowColor = "rgba(222,56,49,0.45)"; c.shadowBlur = 26 * u;
          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = gr; c.fill();
          c.shadowBlur = 0;

          drawYouTubeBadge(c, 68 * u, bh / 2, 76 * u, 54 * u, "#FFFFFF", "#FF0000");
          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 124 * u, bh / 2 + 1 * u);

          const lx = bw - 436 * u;
          rrect(c, lx, 24 * u, 80 * u, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FFFFFF" : "rgba(255,255,255,0.20)"; c.fill();
          drawThumbIcon(c, lx + 40 * u, bh / 2, 28 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#DE3831", "#FFFFFF");

          const sx = bw - 342 * u, sw = 232 * u;
          rrect(c, sx, 24 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.fill();
          c.fillStyle = subbed ? "#FFFFFF" : "#DC2626"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 62 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FFFFFF" : "rgba(255,255,255,0.20)"; c.fill();
          drawBellIcon(c, bx, bh / 2, 30 * u, bellT, bellT > 0 ? "#DE3831" : "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 4, name: "نقرة الماوس الاحترافية (White Cursor)", tag: "تفاعلي",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.34, subbed = t >= 0.58, bellT = t >= 0.72 ? clamp01((t - 0.72) / 0.20) : 0;
          const bw = 900 * u, bh = 122 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 46 * u);

          c.shadowColor = "rgba(0,0,0,0.32)"; c.shadowBlur = 24 * u;
          rrect(c, 0, 0, bw, bh, 24 * u);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0;
          c.strokeStyle = "#E2E8F0"; c.lineWidth = 2 * u; c.stroke();

          drawYouTubeBadge(c, 64 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(27 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 17), 116 * u, bh / 2 + 1 * u);

          const lx = bw - 446 * u, lw = 90 * u;
          rrect(c, lx, 24 * u, lw, 74 * u, 37 * u);
          c.fillStyle = liked ? "#FF0000" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + lw / 2, bh / 2, 28 * u, liked ? clamp01((t - 0.34) / 0.14) : 0, "#FFFFFF", "#334155");

          const sx = bw - 344 * u, sw = 236 * u;
          rrect(c, sx, 24 * u, sw, 74 * u, 37 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          c.beginPath(); c.arc(bx, bh / 2, 36 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 29 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");

          let cx = lx + 45 * u, cy = bh + 70 * u, click = false;
          if (t < 0.36) {
            const p = easeOutCubic(clamp01((t - 0.15) / 0.18));
            cy = bh + 70 * u - p * (bh * 0.5 + 70 * u);
            click = t >= 0.32 && t <= 0.36;
          } else if (t < 0.62) {
            const p = easeOutCubic(clamp01((t - 0.38) / 0.18));
            cx = (lx + 45 * u) + p * ((sx + sw * 0.5) - (lx + 45 * u));
            cy = bh * 0.55;
            click = t >= 0.56 && t <= 0.60;
          } else {
            const p = easeOutCubic(clamp01((t - 0.62) / 0.12));
            cx = (sx + sw * 0.5) + p * (bx - (sx + sw * 0.5));
            cy = bh * 0.55;
            click = t >= 0.71 && t <= 0.75;
          }
          if (t >= 0.15 && t <= 0.85) drawCursor(c, cx, cy, 44 * u, click);
          c.restore();
        }
      },
      {
        id: 5, name: "شفاف بإطار أبيض (Transparent Outline)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.66 ? clamp01((t - 0.66) / 0.22) : 0;
          const bw = 880 * u, bh = 114 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 36 * u);

          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "rgba(0, 0, 0, 0.22)"; c.fill();
          c.lineWidth = 3 * u; c.strokeStyle = "#FFFFFF"; c.stroke();

          drawYouTubeBadge(c, 66 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#FFFFFF";
          c.shadowColor = "rgba(0,0,0,0.55)"; c.shadowBlur = 10 * u;
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 18), 120 * u, bh / 2 + 1 * u);
          c.shadowBlur = 0;

          const lx = bw - 426 * u;
          rrect(c, lx, 22 * u, 76 * u, 70 * u, 35 * u);
          c.fillStyle = liked ? "#FF0000" : "transparent"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = liked ? "#FF0000" : "#FFFFFF"; c.stroke();
          drawThumbIcon(c, lx + 38 * u, bh / 2, 26 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FFFFFF", "#FFFFFF");

          const sx = bw - 336 * u, sw = 228 * u;
          rrect(c, sx, 22 * u, sw, 70 * u, 35 * u);
          c.fillStyle = subbed ? "#FFFFFF" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          c.beginPath(); c.arc(bx, bh / 2, 34 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "transparent"; c.fill();
          c.lineWidth = 2.5 * u; c.strokeStyle = bellT > 0 ? "#FF0000" : "#FFFFFF"; c.stroke();
          drawBellIcon(c, bx, bh / 2, 27 * u, bellT, "#FFFFFF");
          c.restore();
        }
      },
      {
        id: 6, name: "بطاقة القناة البيضاء (Channel Card)", tag: "أبيض وأحمر",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.17), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 640 * u, bh = 178 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x, y + (1 - pIn) * 52 * u);

          c.shadowColor = "rgba(0,0,0,0.34)"; c.shadowBlur = 28 * u;
          rrect(c, 0, 0, bw, bh, 24 * u);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.shadowBlur = 0;

          // Red top accent bar
          rrect(c, 0, 0, bw, 10 * u, 5 * u);
          c.fillStyle = "#FF0000"; c.fill();

          // Row 1: YouTube Badge + Channel Name
          drawYouTubeBadge(c, 64 * u, 58 * u, 68 * u, 48 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(28 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 22), 114 * u, 58 * u);

          // Row 2: Like + Subscribe + Bell
          const ry = 102 * u;
          rrect(c, 26 * u, ry, 140 * u, 56 * u, 28 * u);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, 64 * u, ry + 28 * u, 24 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#DC2626", "#334155");
          c.fillStyle = liked ? "#DC2626" : "#334155";
          c.font = `800 ${Math.round(21 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "center";
          c.fillText(L.like, 118 * u, ry + 30 * u);

          rrect(c, 180 * u, ry, 340 * u, 56 * u, 28 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(24 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, 350 * u, ry + 30 * u);

          c.beginPath(); c.arc(bw - 56 * u, ry + 28 * u, 28 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bw - 56 * u, ry + 28 * u, 24 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");
          c.restore();
        }
      },
      {
        id: 7, name: "كبسولة مدمجة (Compact Red & White)", tag: "مدمج",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutBack(t / 0.16), a = envAlpha(t);
          const liked = t >= 0.32, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 680 * u, bh = 98 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x + bw / 2, y + bh / 2);
          c.scale(pIn, pIn);
          c.translate(-bw / 2, -bh / 2);

          rrect(c, 0, 0, bw, bh, bh / 2);
          c.fillStyle = "#FFFFFF"; c.fill();
          c.lineWidth = 3 * u; c.strokeStyle = "#FF0000"; c.stroke();

          drawYouTubeBadge(c, 54 * u, bh / 2, 62 * u, 44 * u, "#FF0000", "#FFFFFF");
          c.fillStyle = "#0F172A";
          c.font = `800 ${Math.round(24 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 14), 98 * u, bh / 2 + 1 * u);

          const lx = bw - 344 * u;
          c.beginPath(); c.arc(lx + 32 * u, bh / 2, 30 * u, 0, Math.PI * 2);
          c.fillStyle = liked ? "#FEE2E2" : "#F1F5F9"; c.fill();
          drawThumbIcon(c, lx + 32 * u, bh / 2, 23 * u, liked ? clamp01((t - 0.32) / 0.14) : 0, "#FF0000", "#334155");

          const sx = bw - 270 * u, sw = 186 * u;
          rrect(c, sx, 19 * u, sw, 60 * u, 30 * u);
          c.fillStyle = subbed ? "#1E293B" : "#FF0000"; c.fill();
          c.fillStyle = "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(22 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 48 * u;
          c.beginPath(); c.arc(bx, bh / 2, 30 * u, 0, Math.PI * 2);
          c.fillStyle = bellT > 0 ? "#FF0000" : "#F1F5F9"; c.fill();
          drawBellIcon(c, bx, bh / 2, 24 * u, bellT, bellT > 0 ? "#FFFFFF" : "#334155");
          c.restore();
        }
      },
      {
        id: 8, name: "شريط برودكاست شفاف (Broadcast Glass)", tag: "شفاف",
        draw(c, W, H, t, opt) {
          const u = W / 1920, L = getLabels(opt.lang);
          const pIn = easeOutCubic(t / 0.18), a = envAlpha(t);
          const liked = t >= 0.30, subbed = t >= 0.54, bellT = t >= 0.68 ? clamp01((t - 0.68) / 0.22) : 0;
          const bw = 920 * u, bh = 116 * u;
          const { x, y } = getAnchor(W, H, opt.pos, bw, bh);
          c.save(); c.globalAlpha = a;
          c.translate(x - (1 - pIn) * 60 * u, y);

          rrect(c, 0, 0, bw, bh, 18 * u);
          c.fillStyle = "rgba(15, 23, 42, 0.55)"; c.fill();
          c.lineWidth = 2 * u; c.strokeStyle = "rgba(255, 255, 255, 0.30)"; c.stroke();

          // Red left vertical bar + YouTube Badge
          rrect(c, 0, 0, 12 * u, bh, 6 * u);
          c.fillStyle = "#FF0000"; c.fill();
          drawYouTubeBadge(c, 74 * u, bh / 2, 74 * u, 52 * u, "#FF0000", "#FFFFFF");

          c.fillStyle = "#FFFFFF";
          c.font = `800 ${Math.round(29 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.textAlign = "left"; c.textBaseline = "middle";
          c.fillText((opt.name || "MediaLab").slice(0, 19), 128 * u, bh / 2 + 1 * u);

          const lx = bw - 434 * u;
          rrect(c, lx, 22 * u, 78 * u, 72 * u, 16 * u);
          c.fillStyle = liked ? "#FF0000" : "rgba(255,255,255,0.14)"; c.fill();
          drawThumbIcon(c, lx + 39 * u, bh / 2, 27 * u, liked ? clamp01((t - 0.30) / 0.14) : 0, "#FFFFFF", "#FFFFFF");

          const sx = bw - 342 * u, sw = 232 * u;
          rrect(c, sx, 22 * u, sw, 72 * u, 16 * u);
          c.fillStyle = subbed ? "#FFFFFF" : "#FF0000"; c.fill();
          c.fillStyle = subbed ? "#0F172A" : "#FFFFFF"; c.textAlign = "center";
          c.font = `800 ${Math.round(25 * u)}px Cairo, "Segoe UI", sans-serif`;
          c.fillText(subbed ? L.subbed : L.sub, sx + sw / 2, bh / 2 + 2 * u);

          const bx = bw - 60 * u;
          rrect(c, bx - 35 * u, 22 * u, 70 * u, 72 * u, 16 * u);
          c.fillStyle = bellT > 0 ? "#FF0000" : "rgba(255,255,255,0.14)"; c.fill();
          drawBellIcon(c, bx, bh / 2, 28 * u, bellT, "#FFFFFF");
          c.restore();
        }
      }
    ];

    window.__ML_LIKESUB_TEMPLATES = LIKE_SUB_TEMPLATES;

    let selectedId = 1;
    let animRaf = null;
    let animStart = Date.now();

    function getOpts() {
      return {
        name: (document.getElementById("inpLikeSubName")?.value || "MediaLab").trim(),
        lang: document.getElementById("selLikeSubLang")?.value || "ar",
        pos: document.getElementById("selLikeSubPos")?.value || "bottom-center"
      };
    }

    function drawPreviewBackdrop(c, W, H) {
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "#1E293B"); g.addColorStop(1, "#0B1120");
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = "rgba(255,255,255,0.04)";
      const sz = Math.max(12, Math.round(W / 32));
      for (let y = 0; y < H; y += sz) {
        for (let x = ((y / sz) % 2) * sz; x < W; x += sz * 2) c.fillRect(x, y, sz, sz);
      }
    }

    function renderMainPreview(tNorm) {
      const cv = document.getElementById("likeSubPreviewCanvas");
      if (!cv) return;
      const c = cv.getContext("2d");
      if (!c) return;
      const tpl = LIKE_SUB_TEMPLATES.find((x) => x.id === selectedId) || LIKE_SUB_TEMPLATES[0];
      drawPreviewBackdrop(c, cv.width, cv.height);
      tpl.draw(c, cv.width, cv.height, tNorm, getOpts());
    }

    function startPreviewLoop() {
      if (animRaf) cancelAnimationFrame(animRaf);
      animStart = Date.now();
      const tick = () => {
        const pane = document.getElementById("libPaneLikeSub");
        if (pane && pane.classList.contains("active")) {
          const durMs = Math.max(2000, (Number(document.getElementById("numLikeSubDur")?.value) || 4) * 1000);
          const tNorm = ((Date.now() - animStart) % durMs) / durMs;
          renderMainPreview(tNorm);
        }
        animRaf = requestAnimationFrame(tick);
      };
      animRaf = requestAnimationFrame(tick);
    }

    function renderGrid() {
      const grid = document.getElementById("likeSubTplGrid");
      if (!grid) return;
      grid.innerHTML = "";
      const opts = getOpts();
      LIKE_SUB_TEMPLATES.forEach((tpl) => {
        const card = document.createElement("div");
        card.className = "photo-tpl-card" + (tpl.id === selectedId ? " active" : "");
        card.innerHTML = `<canvas width="320" height="180"></canvas><div class="photo-tpl-meta"><span>#${tpl.id} ${tpl.name}</span><span class="photo-tpl-tag">${tpl.tag}</span></div>`;
        const cv = card.querySelector("canvas");
        const c = cv ? cv.getContext("2d") : null;
        if (c) {
          drawPreviewBackdrop(c, cv.width, cv.height);
          tpl.draw(c, cv.width, cv.height, 0.62, opts);
        }
        card.onclick = () => {
          selectedId = tpl.id;
          animStart = Date.now();
          const b = document.getElementById("likeSubSelectedBadge");
          if (b) b.textContent = `#${tpl.id} ${tpl.name}`;
          grid.querySelectorAll(".photo-tpl-card").forEach((el, idx) => el.classList.toggle("active", LIKE_SUB_TEMPLATES[idx].id === selectedId));
          renderMainPreview(0.62);
        };
        grid.appendChild(card);
      });
    }

    async function renderAndInsertLikeSub() {
      if (!hasNode) return toast("متاح داخل Premiere Pro فقط", true);
      const btn = document.getElementById("btnRenderLikeSub");
      const bar = document.getElementById("likeSubProgress");
      const pctEl = document.getElementById("likeSubProgressPct");
      const lblEl = document.getElementById("likeSubProgressLabel");
      const tpl = LIKE_SUB_TEMPLATES.find((x) => x.id === selectedId) || LIKE_SUB_TEMPLATES[0];
      const dur = Math.max(2, Math.min(10, Number(document.getElementById("numLikeSubDur")?.value) || 4));
      const track = Number(document.getElementById("selLikeSubTrack")?.value || 1);
      const opts = getOpts();
      const W = 1920, H = 1080, fps = 30;
      const frames = Math.round(dur * fps);

      try {
        if (btn) btn.disabled = true;
        await ensureFreshProjectDir();
        const out = path.join(getAssetsDir("LikeSubscribe"), `likesub_${tpl.id}_${Date.now()}.mov`);
        const bin = (typeof getSettings === "function" && getSettings().ffmpegPath) ? getSettings().ffmpegPath : "ffmpeg";
        if (lblEl) lblEl.textContent = `جاري ريندر القالب #${tpl.id} (ProRes 4444 شفاف)...`;
        const ff = spawnSafeAlphaMovFfmpeg(bin, W, H, fps, out);
        let ffErr = "";
        ff.stderr.on("data", (d) => (ffErr += d));
        const done = new Promise((resolve, reject) => {
          ff.on("error", (e) => reject(new Error("FFmpeg غير موجود: " + e.message)));
          ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error("FFmpeg failed: " + ffErr.slice(-200)))));
        });
        const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
        const c2 = cv.getContext("2d", { willReadFrequently: true });
        for (let f = 0; f < frames; f++) {
          const tNorm = f / Math.max(1, frames - 1);
          c2.clearRect(0, 0, W, H);
          tpl.draw(c2, W, H, tNorm, opts);
          const img = c2.getImageData(0, 0, W, H);
          const buf = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
          await writeFfmpegFrame(ff, buf, () => (typeof failed !== "undefined" ? failed : null));
          if (f % 4 === 0 || f === frames - 1) {
            const p = Math.round(((f + 1) / frames) * 95);
            if (bar) bar.style.width = `${p}%`;
            if (pctEl) pctEl.textContent = `${p}%`;
          }
        }
        ff.stdin.end();
        await done;
        if (bar) bar.style.width = "100%";
        if (pctEl) pctEl.textContent = "100%";
        if (lblEl) lblEl.textContent = `✅ تم الإدراج في MediaLab AI Studio/LikeSubscribe`;
        const res = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(out)}, ${track}, true, false)`);
        if (!res.ok) throw new Error(res.error);
        toast(`🔔 تم إدراج قالب "${tpl.name}" الشفاف على التايم لاين!`);
      } catch (e) {
        if (lblEl) lblEl.textContent = "❌ فشل الريندر";
        toast(e.message, true);
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    document.addEventListener("DOMContentLoaded", () => {
      renderGrid();
      renderMainPreview(0.62);
      startPreviewLoop();
      ["inpLikeSubName", "selLikeSubLang", "selLikeSubPos"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("input", () => { renderGrid(); renderMainPreview(0.62); });
        if (el) el.addEventListener("change", () => { renderGrid(); renderMainPreview(0.62); });
      });
      const btn = document.getElementById("btnRenderLikeSub");
      if (btn) btn.addEventListener("click", renderAndInsertLikeSub);
    });
  })();



  /* === v39: External Stock Bridge (Motion Array / Artlist Quick-Search + Auto-Import Downloads Watcher) === */
  (function initExternalStockBridgeV39() {
    const WATCH_KEY = "ml_watch_folder_v39";
    const SITE_URLS = {
      motionarray: (q) => q ? `https://motionarray.com/browse/stock-video/?q=${encodeURIComponent(q)}` : "https://motionarray.com/stock-video/",
      artlist: (q) => q ? `https://artlist.io/stock-footage/search?terms=${encodeURIComponent(q)}` : "https://artlist.io/stock-footage",
      envato: (q) => q ? `https://elements.envato.com/stock-video/${encodeURIComponent(q)}` : "https://elements.envato.com/stock-video",
      mixkit: (q) => q ? `https://mixkit.co/free-stock-video/${encodeURIComponent(q).replace(/%20/g, "-")}/` : "https://mixkit.co/free-stock-video/",
      storyblocks: (q) => q ? `https://www.storyblocks.com/video/search/${encodeURIComponent(q)}` : "https://www.storyblocks.com/video",
      freepik: (q) => q ? `https://www.freepik.com/search?format=search&query=${encodeURIComponent(q)}&type=video` : "https://www.freepik.com/videos"
    };
    const VIDEO_IMG_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".mxf", ".avi", ".png", ".jpg", ".jpeg", ".webp", ".gif"]);
    const AUDIO_EXTS = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"]);
    const IGNORE_EXTS = new Set([".crdownload", ".part", ".tmp", ".opdownload", ".download"]);

    let watchTimer = null;
    let isWatching = false;
    let seenFiles = new Set();
    let pendingSizes = new Map();
    let processingFiles = new Set();

    function getDefaultDownloadsDir() {
      if (!hasNode || !os || !path) return "";
      const saved = localStorage.getItem(WATCH_KEY);
      if (saved && fs.existsSync(saved)) return saved;
      return path.join(os.homedir(), "Downloads");
    }

    function openExternalUrl(url) {
      try {
        if (csInterface && typeof csInterface.openURLInDefaultBrowser === "function") {
          csInterface.openURLInDefaultBrowser(url);
          return;
        }
      } catch (_) {}
      if (hasNode && cp) {
        if (process.platform === "win32") cp.execFile("cmd.exe", ["/c", "start", "", url], () => {});
        else cp.execFile("open", [url], () => {});
      }
    }

    function appendBridgeLog(fileName, destPath, isAudio) {
      const log = document.getElementById("watchBridgeLog");
      if (!log) return;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 7px;border-radius:6px;background:rgba(15,23,42,0.55);border:1px solid rgba(148,163,184,0.2);font-size:10.5px;";
      const safeLabel = String(fileName || "").slice(0, 32);
      row.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">✅ ${escapeHtml(safeLabel)}</span><button type="button" class="btn btn-soft" style="padding:2px 6px;font-size:10px;">➕ إدراج</button>`;
      const btn = row.querySelector("button");
      if (btn) {
        btn.onclick = async () => {
          const trk = Number(document.getElementById("selWatchTrack")?.value || 1);
          const r = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(destPath)}, ${trk}, true, ${isAudio ? "true" : "false"})`);
          toast(r.ok ? `🎬 تم إدراج ${safeLabel} على التايم لاين` : (r.error || "فشل الإدراج"), !r.ok);
        };
      }
      log.insertBefore(row, log.firstChild);
      while (log.children.length > 10) log.removeChild(log.lastChild);
    }

    async function importSingleMediaFile(srcFile) {
      const ext = path.extname(srcFile).toLowerCase();
      const isAudio = AUDIO_EXTS.has(ext);
      const isVis = VIDEO_IMG_EXTS.has(ext);
      if (!isAudio && !isVis) return false;

      await ensureFreshProjectDir();
      const subDir = isAudio ? "Audio" : "Media";
      const base = path.basename(srcFile);
      let dest = path.join(getAssetsDir(subDir), base);
      if (fs.existsSync(dest)) {
        const stem = path.basename(base, ext);
        dest = path.join(getAssetsDir(subDir), `${stem}_${Date.now()}${ext}`);
      }
      fs.copyFileSync(srcFile, dest);

      const mode = document.getElementById("selWatchImportMode")?.value || "timeline";
      const trk = Number(document.getElementById("selWatchTrack")?.value || 1);
      let res;
      if (mode === "bin") {
        res = await evalPpro(`MediaLabPPRO.importMediaToBin(${JSON.stringify(dest)})`);
      } else {
        res = await evalPpro(`MediaLabPPRO.importAndInsertMedia(${JSON.stringify(dest)}, ${trk}, true, ${isAudio ? "true" : "false"})`);
      }
      if (res && res.ok) {
        appendBridgeLog(path.basename(dest), dest, isAudio);
        toast(`🌉 تم التقاط وإدخال "${path.basename(dest)}" في بريمير تلقائياً!`);
        return true;
      }
      toast(`⚠️ تم نسخ "${path.basename(dest)}" لكن تعذر الإدراج: ${res?.error || ""}`, true);
      return false;
    }

    function collectMediaRecursive(dir, outList) {
      let entries = [];
      try { entries = fs.readdirSync(dir); } catch (_) { return; }
      for (const name of entries) {
        if (name.startsWith(".") || name === "__MACOSX") continue;
        const full = path.join(dir, name);
        let st;
        try { st = fs.statSync(full); } catch (_) { continue; }
        if (st.isDirectory()) {
          collectMediaRecursive(full, outList);
        } else {
          const ext = path.extname(name).toLowerCase();
          if (VIDEO_IMG_EXTS.has(ext) || AUDIO_EXTS.has(ext)) outList.push(full);
        }
      }
    }

    async function extractZipAndImport(zipPath) {
      const tmpDir = path.join(os.tmpdir(), `ml_zip_${Date.now()}`);
      try {
        fs.mkdirSync(tmpDir, { recursive: true });
        await new Promise((resolve, reject) => {
          if (process.platform === "win32") {
            const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`;
            cp.execFile("powershell.exe", ["-NoProfile", "-Command", ps], { maxBuffer: 10 * 1024 * 1024 }, (err) => err ? reject(err) : resolve());
          } else {
            cp.execFile("unzip", ["-o", "-q", zipPath, "-d", tmpDir], (err) => err ? reject(err) : resolve());
          }
        });
        const found = [];
        collectMediaRecursive(tmpDir, found);
        if (!found.length) {
          toast(`📦 تم فك ضغط ${path.basename(zipPath)} ولم يتم العثور على ملفات فيديو/صوت بداخله.`, true);
          return;
        }
        for (const f of found) {
          await importSingleMediaFile(f);
        }
      } catch (e) {
        toast(`⚠️ تعذر فك ضغط ${path.basename(zipPath)}: ${e.message}`, true);
      } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
      }
    }

    async function pollWatchDir() {
      if (!isWatching || !hasNode) return;
      const dirInput = document.getElementById("txtWatchFolder");
      const watchDir = (dirInput && dirInput.value.trim()) || getDefaultDownloadsDir();
      if (!watchDir || !fs.existsSync(watchDir)) return;

      let entries = [];
      try { entries = fs.readdirSync(watchDir); } catch (_) { return; }

      for (const name of entries) {
        const ext = path.extname(name).toLowerCase();
        if (IGNORE_EXTS.has(ext)) continue;
        if (!VIDEO_IMG_EXTS.has(ext) && !AUDIO_EXTS.has(ext) && ext !== ".zip") continue;
        const full = path.join(watchDir, name);
        if (seenFiles.has(full) || processingFiles.has(full)) continue;

        let st;
        try { st = fs.statSync(full); } catch (_) { continue; }
        if (!st.isFile() || st.size <= 0) continue;

        // Require identical file size across 2 consecutive polls (confirms download finished!)
        const prev = pendingSizes.get(full);
        if (prev === undefined || prev !== st.size) {
          pendingSizes.set(full, st.size);
          continue;
        }
        pendingSizes.delete(full);
        seenFiles.add(full);
        processingFiles.add(full);
        try {
          if (ext === ".zip") await extractZipAndImport(full);
          else await importSingleMediaFile(full);
        } finally {
          processingFiles.delete(full);
        }
      }
    }

    function setWatchState(active) {
      const btn = document.getElementById("btnToggleDownloadBridge");
      const badge = document.getElementById("watchBridgeBadge");
      const dirInput = document.getElementById("txtWatchFolder");
      if (active) {
        if (!hasNode) return toast("مراقب التحميلات يعمل داخل Premiere Pro فقط.", true);
        const watchDir = (dirInput && dirInput.value.trim()) || getDefaultDownloadsDir();
        if (!watchDir || !fs.existsSync(watchDir)) {
          return toast("⚠️ مجلد التحميلات غير موجود — اختر مجلداً صحيحاً أولاً.", true);
        }
        if (dirInput && !dirInput.value.trim()) dirInput.value = watchDir;
        localStorage.setItem(WATCH_KEY, watchDir);

        // Snapshot existing files so we ONLY import NEW downloads!
        seenFiles = new Set();
        pendingSizes = new Map();
        try {
          fs.readdirSync(watchDir).forEach((n) => seenFiles.add(path.join(watchDir, n)));
        } catch (_) {}

        isWatching = true;
        if (watchTimer) clearInterval(watchTimer);
        watchTimer = setInterval(() => { pollWatchDir().catch(() => {}); }, 1200);
        if (btn) { btn.textContent = "🔴 إيقاف مراقبة التحميلات"; btn.classList.remove("btn-primary"); }
        if (badge) badge.textContent = "🟢 المراقب شغال";
        toast(`🟢 المراقب شغال على: ${watchDir} — اضغط Download من أي موقع وسيدخل بريمير تلقائياً!`);
      } else {
        isWatching = false;
        if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
        if (btn) { btn.textContent = "🟢 تشغيل مراقبة التحميلات التلقائية (Auto-Import)"; btn.classList.add("btn-primary"); }
        if (badge) badge.textContent = "⚪ متوقف";
      }
    }

    window.__ML_EXT_STOCK_BRIDGE = { SITE_URLS, setWatchState };

    document.addEventListener("DOMContentLoaded", () => {
      const dirInput = document.getElementById("txtWatchFolder");
      if (dirInput && !dirInput.value.trim()) {
        const defDir = getDefaultDownloadsDir();
        if (defDir) dirInput.value = defDir;
      }

      document.querySelectorAll(".ext-stock-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const site = btn.dataset.site;
          const rawQ = (document.getElementById("inpExtStockQuery")?.value || "").trim();
          const builder = SITE_URLS[site];
          if (!builder) return;
          let finalQ = rawQ;
          if (rawQ && /[\u0600-\u06FF]/.test(rawQ) && typeof translateStockQueryToEn === "function") {
            const s = (typeof getSettings === "function") ? getSettings() : {};
            finalQ = await translateStockQueryToEn(rawQ, s.keyGemini);
            if (finalQ && finalQ !== rawQ) {
              toast(`🔍 تم ترجمة البحث إلى: "${finalQ}"`);
            }
          }
          // Auto-start watcher when user opens an external stock site so downloads land straight in Premiere!
          if (hasNode && !isWatching) setWatchState(true);
          openExternalUrl(builder(finalQ));
        });
      });

      const btnToggle = document.getElementById("btnToggleDownloadBridge");
      if (btnToggle) btnToggle.addEventListener("click", () => setWatchState(!isWatching));

      const btnBrowse = document.getElementById("btnBrowseWatchFolder");
      if (btnBrowse) {
        btnBrowse.addEventListener("click", () => {
          if (typeof browseForFolder === "function") {
            browseForFolder("اختر مجلد التحميلات", (folderPath) => {
              if (folderPath && dirInput) {
                dirInput.value = folderPath;
                localStorage.setItem(WATCH_KEY, folderPath);
                if (isWatching) { setWatchState(false); setWatchState(true); }
              }
            });
          } else {
            toast("اكتب أو الصق مسار مجلد التحميلات مباشرة في الخانة.", false);
          }
        });
      }
    });
  })();


  // Silent extended media sources toggle (572001 = show / 572001 again = hide)
  (function () {
    const CODE = "572001";
    let keyBuf = "";
    let unlocked = false;
    const EXTRA_SOURCES = [
      { value: "archive_videos", label: "🎬 أرشيف الفيديو (Internet Archive)" },
      { value: "wiki_videos", label: "🎥 مقاطع وثائقية (Wikimedia Commons)" },
      { value: "nasa_videos", label: "🚀 مقاطع الفضاء والعلم (NASA)" },
      { value: "wiki_photos", label: "🌍 صور موسوعية (Wikipedia / Wikimedia)" },
      { value: "openverse_photos", label: "📷 صور احترافية (Openverse)" }
    ];
    const EXTRA_VALS = new Set(EXTRA_SOURCES.map((x) => x.value));

    function toggleSources() {
      const sel = document.getElementById("selStockType");
      const bridgeCard = document.getElementById("cardExtStockBridge");
      if (!unlocked) {
        unlocked = true;
        if (sel) {
          for (let i = EXTRA_SOURCES.length - 1; i >= 0; i--) {
            const item = EXTRA_SOURCES[i];
            if (!Array.from(sel.options || []).some((o) => o.value === item.value)) {
              const opt = document.createElement("option");
              opt.value = item.value;
              opt.textContent = item.label;
              if (sel.firstChild) sel.insertBefore(opt, sel.firstChild);
              else sel.appendChild(opt);
            }
          }
          sel.value = "wiki_photos";
        }
        if (bridgeCard) bridgeCard.style.display = "";
      } else {
        unlocked = false;
        if (sel) {
          Array.from(sel.options || []).forEach((o) => {
            if (EXTRA_VALS.has(o.value)) o.remove();
          });
          if (sel.options && sel.options.length > 0) sel.selectedIndex = 0;
        }
        if (bridgeCard) bridgeCard.style.display = "none";
      }
      keyBuf = "";
    }

    document.addEventListener("keydown", (e) => {
      if (!e || !e.key || e.key.length !== 1) return;
      keyBuf = (keyBuf + e.key).slice(-CODE.length);
      if (keyBuf === CODE) {
        toggleSources();
        const sq = document.getElementById("stockQuery");
        if (sq && sq.value.includes(CODE)) sq.value = sq.value.replace(CODE, "").trim();
      }
    });
    document.addEventListener("DOMContentLoaded", () => {
      const sq = document.getElementById("stockQuery");
      if (sq) {
        sq.addEventListener("input", () => {
          if (sq.value.includes(CODE)) {
            sq.value = sq.value.replace(CODE, "").trim();
            toggleSources();
          }
        });
      }
    });
    window.__ML_UNLOCK_STOCK = toggleSources;
  })();

})();
