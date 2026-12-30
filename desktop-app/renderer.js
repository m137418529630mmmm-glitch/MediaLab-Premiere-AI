(function () {
  const api = window.mediaLabAPI;

  const I18N = {
    en: {
      toggle_btn: "🌐 العربية",
      nav_installer: "⚙️ Setup",
      nav_tunnel: "📱 Tunnel (MCP)",
      nav_updates: "🔄 Updates",
      compat_badge: "Premiere Pro 2020–2026 Compatible",
      h1_installer: "Extension Setup & System Check",
      p_installer: "Scans your PC first: existing tools are reused without duplication, and only missing tools are downloaded to a private folder that is removed on uninstall.",
      st_ext_title: "Premiere Pro Extension",
      st_cep_title: "CEP Debug Mode",
      st_ff_title: "FFmpeg (Audio & Graphics)",
      st_node_title: "Node.js (MCP + Whisper)",
      st_whisper_title: "Whisper Tiny + MCP SDK",
      st_cf_title: "Cloudflared (Mobile Tunnel)",
      checking: "Checking...",
      card1_title: "1) Check & Download Missing Tools Only",
      card1_desc: "Skips any tool already installed on your PC. Private tools downloaded here are automatically removed if you uninstall the app.",
      btn_download_missing: "⬇️ Check & Download Missing Tools",
      card2_title: "2) Install or Remove Adobe Premiere Pro Extension",
      card2_desc: "Installs the panel to Adobe CEP (supports Premiere Pro 2020–2026) and enables CEP Debug Mode automatically.",
      btn_install_ext: "🚀 Install / Update Premiere Pro Extension",
      btn_installing: "⏳ Installing...",
      btn_open_ext: "📂 Open Extension Folder",
      btn_uninstall_all: "🗑️ Uninstall App & Extension",
      h1_tunnel: "Connect Gemini, Antigravity & OpenCode (MCP)",
      p_tunnel: "Control Adobe Premiere Pro from your phone via Google Gemini or locally from Antigravity with one click.",
      tunnel_card_title: "Cloud Tunnel (Cloudflare Tunnel)",
      btn_start_tunnel: "▶️ Start Tunnel",
      btn_stop_tunnel: "⏹ Stop Tunnel",
      tunnel_url_label: "Copy this URL and paste it in Gemini → Settings → Connected Apps (Custom MCP):",
      btn_copy_url: "📋 Copy URL",
      tunnel_ready: "Ready to start...",
      local_mcp_title: "Local Antigravity & OpenCode Integration",
      btn_copy_ag: "📋 Copy Antigravity Config",
      btn_copy_oc: "📋 Copy OpenCode Config",
      btn_test_mcp: "🧪 Test Premiere & MCP Connection",
      btn_open_cfg: "📂 Open Config Folder",
      btn_open_mcp: "📂 Open MCP Files Folder (input / output)",
      h1_updates: "Updates",
      p_updates: "Check for the latest versions of MediaLab AI Studio and the Adobe Premiere Pro extension and update directly.",
      current_version_lbl: "Current Version:",
      upd_ready: "Ready to check for updates.",
      btn_quick_patch: "⚡ Quick Extension Update",
      btn_check_updates: "🔄 Check App Updates",
      btn_restart_update: "🚀 Restart & Install Update",
      version_prefix: "Version v",
      src_system: "Installed on your PC (reused)",
      src_private: "Installed privately (removed on uninstall)",
      src_missing: "Missing — click Download Missing Tools",
      ext_installed: "Installed v",
      ext_mismatch: " • Check version",
      ext_not_installed: "Not installed yet — click Install",
      cep_enabled: "Enabled (CSXS 9–14)",
      cep_auto: "Will be enabled automatically on install",
      whisper_ok: "Verified. First local run downloads the speech model",
      whisper_missing: "Incomplete — click Download Missing Tools",
      dl_checking: "⏳ Checking missing tools...",
      dl_done: "✅ Missing tools installed successfully!",
      inst_ok_box: "✅ Installed! Open Adobe Premiere Pro → Window → Extensions → MediaLab AI Studio",
      inst_ok_toast: "✅ Premiere Pro extension installed!",
      inst_err_box: "❌ Installation error: ",
      inst_err_toast: "An error occurred during installation",
      uninst_ok: "✅ Extension and associated tools removed!",
      tunnel_starting: "Starting cloud tunnel...",
      tunnel_url_toast: "✅ Tunnel URL ready to copy!",
      tunnel_stopped_log: "\n[INFO] Tunnel stopped.",
      tunnel_stopped_toast: "Cloud tunnel stopped",
      copied_url: "📋 Tunnel URL copied!",
      copied_ag: "📋 Antigravity MCP config copied!",
      copied_oc: "📋 OpenCode config copied!",
      mcp_bridge_ok: "✅ Premiere Pro Bridge connected (47890)",
      mcp_bridge_no: "❌ Open the extension inside Premiere Pro first",
      mcp_srv_ok: "✅ MCP Server running (47891)",
      mcp_srv_no: "ℹ️ Start Tunnel for Gemini (or connect locally via Antigravity/OpenCode)",
      mcp_toast_ok: "✅ Premiere Pro connected and ready for MCP!",
      mcp_toast_no: "⚠️ Open the extension inside Premiere Pro first",
      upd_downloaded: "✅ New update downloaded successfully.",
      upd_patching: "⏳ Updating Premiere Pro extension...",
      upd_checking: "⏳ Checking for updates..."
    },
    ar: {
      toggle_btn: "🌐 English",
      nav_installer: "⚙️ التثبيت",
      nav_tunnel: "📱 النفق (MCP)",
      nav_updates: "🔄 التحديثات",
      compat_badge: "متوافق مع Premiere Pro 2020–2026",
      h1_installer: "تثبيت الإضافة وفحص الأدوات",
      p_installer: "يفحص البرنامج جهازك أولاً؛ أي أداة موجودة بالفعل تُستخدم دون تكرار، ويُحمَّل الناقص فقط في مجلد خاص يُحذف بالكامل عند إزالة البرنامج.",
      st_ext_title: "إضافة Premiere Pro",
      st_cep_title: "وضع CEP Debug Mode",
      st_ff_title: "FFmpeg (الصوت والرسوميات)",
      st_node_title: "Node.js (MCP + Whisper)",
      st_whisper_title: "Whisper Tiny + MCP SDK",
      st_cf_title: "Cloudflared (النفق السحابي)",
      checking: "جاري الفحص...",
      card1_title: "1) فحص وتحميل الأدوات الناقصة فقط",
      card1_desc: "يتجاوز أي أداة مثبّتة مسبقاً على جهازك. الأدوات المحمّلة هنا تُحذف تلقائياً مع البرنامج عند الإزالة.",
      btn_download_missing: "⬇️ فحص وتحميل الأدوات الناقصة فقط",
      card2_title: "2) تثبيت أو إزالة إضافة Adobe Premiere Pro",
      card2_desc: "يثبّت الإضافة في مجلد Adobe CEP (يدعم Premiere Pro 2020–2026) ويفعّل وضع المطور تلقائياً.",
      btn_install_ext: "🚀 تثبيت / تحديث الإضافة في Premiere Pro",
      btn_installing: "⏳ جاري التثبيت...",
      btn_open_ext: "📂 فتح مجلد الإضافة",
      btn_uninstall_all: "🗑️ إزالة البرنامج والإضافة بالكامل",
      h1_tunnel: "ربط Gemini و Antigravity و OpenCode (MCP)",
      p_tunnel: "تحكّم في Adobe Premiere Pro من هاتفك عبر Google Gemini أو محلياً عبر Antigravity بضغطة زر.",
      tunnel_card_title: "النفق السحابي (Cloudflare Tunnel)",
      btn_start_tunnel: "▶️ تشغيل النفق",
      btn_stop_tunnel: "⏹ إيقاف النفق",
      tunnel_url_label: "انسخ هذا الرابط والصقه في Gemini ← Settings ← Connected Apps (Custom MCP):",
      btn_copy_url: "📋 نسخ الرابط",
      tunnel_ready: "جاهز للتشغيل...",
      local_mcp_title: "الربط المحلي لـ Antigravity و OpenCode",
      btn_copy_ag: "📋 نسخ إعداد Antigravity",
      btn_copy_oc: "📋 نسخ إعداد OpenCode",
      btn_test_mcp: "🧪 فحص الاتصال ببريمير و MCP",
      btn_open_cfg: "📂 فتح مجلد الإعدادات",
      btn_open_mcp: "📂 فتح مجلد ملفات MCP (input / output)",
      h1_updates: "التحديثات",
      p_updates: "تحقق من أحدث إصدارات MediaLab AI Studio وإضافة Adobe Premiere Pro وقم بالتحديث مباشرة.",
      current_version_lbl: "الإصدار الحالي:",
      upd_ready: "جاهز للتحقق من التحديثات.",
      btn_quick_patch: "⚡ تحديث الإضافة",
      btn_check_updates: "🔄 تحديث التطبيق",
      btn_restart_update: "🚀 إعادة التشغيل وتثبيت التحديث",
      version_prefix: "الإصدار v",
      src_system: "مثبّت على جهازك (يُستخدم مباشرة)",
      src_private: "مثبّت داخل البرنامج (يُحذف معه)",
      src_missing: "غير موجود — اضغط تحميل الأدوات الناقصة",
      ext_installed: "الإضافة المثبّتة v",
      ext_mismatch: " • راجع الإصدار",
      ext_not_installed: "غير مثبّتة بعد — اضغط زر التثبيت",
      cep_enabled: "مفعّل (CSXS 9–14)",
      cep_auto: "سيُفعّل تلقائياً عند التثبيت",
      whisper_ok: "تم التحقق من المكتبات. أول تشغيل محلي يحمّل نموذج الصوت",
      whisper_missing: "غير مكتمل — اضغط تحميل الأدوات الناقصة",
      dl_checking: "⏳ جاري فحص الأدوات الناقصة...",
      dl_done: "✅ اكتمل تثبيت الأدوات الناقصة بنجاح.",
      inst_ok_box: "✅ تم التثبيت بنجاح. افتح Adobe Premiere Pro ثم اختر: Window → Extensions → MediaLab AI Studio",
      inst_ok_toast: "✅ تم تثبيت إضافة Premiere Pro بنجاح.",
      inst_err_box: "❌ خطأ أثناء التثبيت: ",
      inst_err_toast: "حدث خطأ أثناء التثبيت",
      uninst_ok: "✅ تمت إزالة الإضافة والأدوات التابعة بنجاح.",
      tunnel_starting: "جاري تشغيل النفق السحابي...",
      tunnel_url_toast: "✅ رابط النفق جاهز للنسخ.",
      tunnel_stopped_log: "\n[INFO] تم إيقاف النفق.",
      tunnel_stopped_toast: "تم إيقاف النفق السحابي",
      copied_url: "📋 تم نسخ رابط النفق.",
      copied_ag: "📋 تم نسخ إعداد Antigravity MCP.",
      copied_oc: "📋 تم نسخ إعداد OpenCode.",
      mcp_bridge_ok: "✅ جسر Premiere Pro متصل (47890)",
      mcp_bridge_no: "❌ افتح الإضافة داخل Premiere Pro أولاً",
      mcp_srv_ok: "✅ خادم MCP يعمل (47891)",
      mcp_srv_no: "ℹ️ شغّل النفق لربط Gemini (أو اربط محلياً عبر Antigravity/OpenCode)",
      mcp_toast_ok: "✅ Premiere Pro متصل وجاهز لأوامر MCP.",
      mcp_toast_no: "⚠️ افتح الإضافة داخل Premiere Pro أولاً",
      upd_downloaded: "✅ تم تحميل التحديث الجديد بنجاح.",
      upd_patching: "⏳ جاري تحديث إضافة Premiere Pro...",
      upd_checking: "⏳ جاري التحقق من التحديثات..."
    }
  };

  let curLang = localStorage.getItem("medialab_desktop_lang") || "en";
  if (curLang !== "ar" && curLang !== "en") curLang = "en";
  const t = (k) => (I18N[curLang] && I18N[curLang][k]) || I18N.en[k] || k;

  function applyLang(lang) {
    curLang = lang === "ar" ? "ar" : "en";
    localStorage.setItem("medialab_desktop_lang", curLang);
    document.documentElement.lang = curLang;
    document.documentElement.dir = curLang === "ar" ? "rtl" : "ltr";
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key && I18N[curLang][key]) el.textContent = I18N[curLang][key];
    });
    const btnToggle = document.getElementById("btnToggleLang");
    if (btnToggle) btnToggle.textContent = t("toggle_btn");
    refreshStatus();
  }

  const btnToggleLang = document.getElementById("btnToggleLang");
  if (btnToggleLang) {
    btnToggleLang.addEventListener("click", () => applyLang(curLang === "en" ? "ar" : "en"));
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 4500);
  }

  function switchTab(tabName) {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + tabName));
  }

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  if (window.location.hash === "#updates") switchTab("updates");

  function setDot(id, ok, txtId, txt) {
    const d = document.getElementById(id);
    d.className = "dot " + (ok ? "ok" : "warn");
    document.getElementById(txtId).textContent = txt;
  }

  function sourceLabel(src) {
    if (src === "system") return t("src_system");
    if (src === "private") return t("src_private");
    return t("src_missing");
  }

  async function refreshStatus() {
    const st = await api.getStatus();
    document.getElementById("sidebarVersion").textContent = `${t("version_prefix")}${st.appVersion}`;
    document.getElementById("updCurrentVersion").textContent = `v${st.appVersion}`;

    setDot("stExt", st.extInstalled, "stExtTxt", st.extInstalled ? t("ext_installed") + st.installedVersion + (st.installedVersion === st.appVersion ? "" : t("ext_mismatch")) : t("ext_not_installed"));
    setDot("stCep", st.cepDebug, "stCepTxt", st.cepDebug ? t("cep_enabled") : t("cep_auto"));
    setDot("stFf", st.ffmpegSource !== "missing", "stFfTxt", sourceLabel(st.ffmpegSource));
    setDot("stNode", st.nodeSource !== "missing", "stNodeTxt", sourceLabel(st.nodeSource));
    setDot("stWhisper", st.whisperReady && st.mcpSdkReady, "stWhisperTxt", st.whisperReady && st.mcpSdkReady ? t("whisper_ok") : t("whisper_missing"));
    setDot("stCf", st.cloudflaredSource !== "missing", "stCfTxt", sourceLabel(st.cloudflaredSource));
    if (st.tunnelRunning) {
      btnStart.disabled = true;
      btnStop.disabled = false;
      if (st.tunnelUrl) { txtUrl.value = st.tunnelUrl; urlBox.classList.remove("hidden"); }
    }
  }

  api.onRuntimeProgress((msg) => {
    document.getElementById("rtProgressText").textContent = msg;
  });

  document.getElementById("btnDownloadMissing").addEventListener("click", async () => {
    const btn = document.getElementById("btnDownloadMissing");
    const prog = document.getElementById("rtProgressText");
    btn.disabled = true;
    prog.textContent = t("dl_checking");
    const res = await api.downloadMissingTools();
    btn.disabled = false;
    if (res.ok) {
      prog.textContent = res.message || t("dl_done");
      showToast(prog.textContent);
      refreshStatus();
    } else {
      prog.textContent = "❌ " + res.error;
      showToast("❌ " + res.error);
    }
  });

  document.getElementById("btnInstallExt").addEventListener("click", async () => {
    const btn = document.getElementById("btnInstallExt");
    btn.disabled = true;
    btn.textContent = t("btn_installing");
    const res = await api.installExtension();
    btn.disabled = false;
    btn.textContent = t("btn_install_ext");

    const box = document.getElementById("installResult");
    box.classList.remove("hidden");
    if (res.ok) {
      box.textContent = t("inst_ok_box");
      showToast(t("inst_ok_toast"));
      refreshStatus();
    } else {
      box.textContent = `${t("inst_err_box")}${res.error}`;
      showToast(t("inst_err_toast"));
    }
  });

  document.getElementById("btnUninstallAll").addEventListener("click", async () => {
    const res = await api.uninstallAll();
    if (res.cancelled) return;
    if (res.ok && !res.launchingUninstaller) {
      showToast(t("uninst_ok"));
      refreshStatus();
    }
  });

  document.getElementById("btnOpenExtFolder").addEventListener("click", () => api.openFolder("extension"));
  document.getElementById("btnOpenConfigDir").addEventListener("click", () => api.openFolder("config"));
  const btnMcpDir = document.getElementById("btnOpenMcpDir");
  if (btnMcpDir) btnMcpDir.addEventListener("click", () => api.openFolder("mcp"));

  // Tunnel
  const logBox = document.getElementById("tunnelLog");
  const btnStart = document.getElementById("btnStartTunnel");
  const btnStop = document.getElementById("btnStopTunnel");
  const urlBox = document.getElementById("tunnelUrlBox");
  const txtUrl = document.getElementById("txtTunnelUrl");

  api.onTunnelLog((msg) => {
    if (!msg) return;
    logBox.textContent += "\n" + msg;
    logBox.scrollTop = logBox.scrollHeight;
  });
  api.onTunnelUrl((url) => {
    txtUrl.value = url;
    urlBox.classList.remove("hidden");
    showToast(t("tunnel_url_toast"));
  });
  api.onTunnelStopped(() => {
    txtUrl.value = ""; urlBox.classList.add("hidden");
    btnStart.disabled = false;
    btnStop.disabled = true;
  });

  btnStart.addEventListener("click", async () => {
    btnStart.disabled = true;
    btnStop.disabled = false;
    urlBox.classList.add("hidden");
    logBox.textContent = t("tunnel_starting");
    try {
      const started = await api.startTunnel();
      if (!started.ok) { btnStart.disabled = false; btnStop.disabled = true; }
    } catch (e) { btnStart.disabled = false; btnStop.disabled = true; showToast(e.message); }
  });
  btnStop.addEventListener("click", async () => {
    await api.stopTunnel();
    txtUrl.value = ""; urlBox.classList.add("hidden");
    btnStart.disabled = false;
    btnStop.disabled = true;
    logBox.textContent += t("tunnel_stopped_log");
    showToast(t("tunnel_stopped_toast"));
  });
  document.getElementById("btnCopyTunnelUrl").addEventListener("click", () => {
    navigator.clipboard.writeText(txtUrl.value);
    showToast(t("copied_url"));
  });

  // Load & save Tunnel Provider (ngrok / Cloudflare) + permanent config
  const selProvider = document.getElementById("selTunnelProvider");
  const ngrokBox = document.getElementById("ngrokSettingsBox");
  const cfDetails = document.getElementById("cfPermanentDetails");
  const inpNgTok = document.getElementById("txtNgrokAuthToken");
  const inpNgDom = document.getElementById("txtNgrokDomain");
  const btnSaveNg = document.getElementById("btnSaveNgrok");
  const inpCfUrl = document.getElementById("txtCfCustomUrl");
  const inpCfTok = document.getElementById("txtCfTunnelToken");
  const btnSaveCf = document.getElementById("btnSaveCfTunnel");

  const syncProviderUI = () => {
    const isNg = selProvider && selProvider.value === "ngrok";
    if (ngrokBox) ngrokBox.style.display = isNg ? "block" : "none";
    if (cfDetails) cfDetails.style.display = isNg ? "none" : "block";
  };

  if (api.getTunnelConfig) {
    api.getTunnelConfig().then((cfg) => {
      if (!cfg) return;
      if (selProvider) selProvider.value = cfg.provider === "ngrok" ? "ngrok" : "cloudflare";
      if (inpNgTok && cfg.ngrokAuthToken) inpNgTok.value = cfg.ngrokAuthToken;
      if (inpNgDom && cfg.ngrokDomain) inpNgDom.value = cfg.ngrokDomain;
      if (inpCfUrl && cfg.cfCustomUrl) inpCfUrl.value = cfg.cfCustomUrl;
      if (inpCfTok && cfg.cfTunnelToken) inpCfTok.value = cfg.cfTunnelToken;
      syncProviderUI();
    }).catch(() => {});
  }
  if (selProvider && api.saveTunnelConfig) {
    selProvider.addEventListener("change", async () => {
      syncProviderUI();
      await api.saveTunnelConfig({ provider: selProvider.value });
    });
  }
  if (btnSaveNg && api.saveTunnelConfig) {
    btnSaveNg.addEventListener("click", async () => {
      const res = await api.saveTunnelConfig({
        provider: "ngrok",
        ngrokAuthToken: inpNgTok ? inpNgTok.value.trim() : "",
        ngrokDomain: inpNgDom ? inpNgDom.value.trim() : "",
      });
      if (res && res.ok && res.config && inpNgDom) inpNgDom.value = res.config.ngrokDomain || "";
      showToast(res && res.ok ? "✅ تم حفظ إعدادات ngrok بنجاح!" : ("❌ " + (res?.error || "Error")));
    });
  }
  if (btnSaveCf && api.saveTunnelConfig) {
    btnSaveCf.addEventListener("click", async () => {
      const res = await api.saveTunnelConfig({
        provider: "cloudflare",
        cfCustomUrl: inpCfUrl ? inpCfUrl.value.trim() : "",
        cfTunnelToken: inpCfTok ? inpCfTok.value.trim() : "",
      });
      showToast(res && res.ok ? "✅ تم حفظ إعدادات الرابط الدائم!" : ("❌ " + (res?.error || "Error")));
    });
  }
  document.getElementById("btnCopyAntigravity").addEventListener("click", async () => {
    await api.copyAntigravityConfig();
    showToast(t("copied_ag"));
  });
  const btnOc = document.getElementById("btnCopyOpencode");
  if (btnOc) {
    btnOc.addEventListener("click", async () => {
      await api.copyOpencodeConfig();
      showToast(t("copied_oc"));
    });
  }
  const btnTestMcp = document.getElementById("btnTestMcpConn");
  if (btnTestMcp) {
    btnTestMcp.addEventListener("click", async () => {
      const r = await api.testMcpConnection();
      const bTxt = r.bridgeOk ? t("mcp_bridge_ok") : t("mcp_bridge_no");
      const mTxt = r.mcpOk ? t("mcp_srv_ok") : t("mcp_srv_no");
      logBox.textContent += `\n[TEST] ${bTxt} | ${mTxt}`;
      logBox.scrollTop = logBox.scrollHeight;
      showToast(r.bridgeOk ? t("mcp_toast_ok") : t("mcp_toast_no"));
    });
  }

  // Auto-Updater + Quick Patch
  const updMsg = document.getElementById("updStatusMsg");
  const updWrap = document.getElementById("updProgressWrap");
  const updBar = document.getElementById("updProgressBar");
  const btnInstallUpd = document.getElementById("btnInstallUpdateNow");
  const updDot = document.getElementById("updNavDot");

  api.onUpdateStatus((p) => {
    updMsg.textContent = p.message || "";
    if (p.state === "downloading") {
      updWrap.classList.remove("hidden");
      updBar.style.width = `${p.percent || 0}%`;
      updDot.classList.remove("hidden");
    } else if (p.state === "downloaded") {
      updWrap.classList.remove("hidden");
      updBar.style.width = "100%";
      btnInstallUpd.classList.remove("hidden");
      updDot.classList.remove("hidden");
      showToast(t("upd_downloaded"));
    } else if (p.state === "available") {
      updDot.classList.remove("hidden");
      showToast(p.message);
    }
  });

  document.getElementById("btnQuickPatchExt").addEventListener("click", async () => {
    const btn = document.getElementById("btnQuickPatchExt");
    btn.disabled = true;
    updMsg.textContent = t("upd_patching");
    const res = await api.quickUpdateExtension();
    btn.disabled = false;
    if (res.ok) {
      updMsg.textContent = res.message;
      showToast(res.message);
      refreshStatus();
    } else {
      updMsg.textContent = "❌ " + res.error;
      showToast("❌ " + res.error);
    }
  });

  document.getElementById("btnCheckUpdates").addEventListener("click", async () => {
    updMsg.textContent = t("upd_checking");
    await api.checkUpdates();
  });

  btnInstallUpd.addEventListener("click", () => api.installUpdateNow());

  applyLang(curLang);
})();
