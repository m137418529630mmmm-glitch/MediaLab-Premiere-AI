(function () {
  const api = window.mediaLabAPI;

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
    if (src === "system") return "موجود على جهازك (لن يُعاد تحميله)";
    if (src === "private") return "مثبت داخل البرنامج (يُحذف معه)";
    return "غير موجود — اضغط تحميل الأدوات الناقصة";
  }

  async function refreshStatus() {
    const st = await api.getStatus();
    document.getElementById("sidebarVersion").textContent = `الإصدار v${st.appVersion}`;
    document.getElementById("updCurrentVersion").textContent = `v${st.appVersion}`;

    setDot("stExt", st.extInstalled, "stExtTxt", st.extInstalled ? "الإضافة المثبتة v"+st.installedVersion+(st.installedVersion===st.appVersion?"":" • راجع الإصدار") : "غير مثبتة بعد — اضغط زر التثبيت");
    setDot("stCep", st.cepDebug, "stCepTxt", st.cepDebug ? "مفعّل (CSXS 9–14)" : "سيُفعّل تلقائياً عند التثبيت");
    setDot("stFf", st.ffmpegSource !== "missing", "stFfTxt", sourceLabel(st.ffmpegSource));
    setDot("stNode", st.nodeSource !== "missing", "stNodeTxt", sourceLabel(st.nodeSource));
    setDot("stWhisper", st.whisperReady && st.mcpSdkReady, "stWhisperTxt", st.whisperReady && st.mcpSdkReady ? "تم التحقق من المكتبات. يحتاج النموذج إلى تنزيل أول مرة" : "لم يكتمل الفحص. شغّل تثبيت الأدوات");
    setDot("stCf", st.cloudflaredSource !== "missing", "stCfTxt", sourceLabel(st.cloudflaredSource));
  }

  api.onRuntimeProgress((msg) => {
    document.getElementById("rtProgressText").textContent = msg;
  });

  document.getElementById("btnDownloadMissing").addEventListener("click", async () => {
    const btn = document.getElementById("btnDownloadMissing");
    const prog = document.getElementById("rtProgressText");
    btn.disabled = true;
    prog.textContent = "⏳ جاري فحص الأدوات الناقصة...";
    const res = await api.downloadMissingTools();
    btn.disabled = false;
    if (res.ok) {
      prog.textContent = res.message || "✅ اكتمل تثبيت الأدوات الناقصة بنجاح!";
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
    btn.textContent = "⏳ جاري التثبيت...";
    const res = await api.installExtension();
    btn.disabled = false;
    btn.textContent = "🚀 تثبيت / تحديث الإضافة في Premiere Pro";

    const box = document.getElementById("installResult");
    box.classList.remove("hidden");
    if (res.ok) {
      box.textContent = "✅ تم التثبيت بنجاح! افتح Adobe Premiere Pro ثم اختر: Window → Extensions → MediaLab AI Studio";
      showToast("✅ تم تثبيت إضافة Premiere Pro بنجاح!");
      refreshStatus();
    } else {
      box.textContent = `❌ خطأ أثناء التثبيت: ${res.error}`;
      showToast("حدث خطأ أثناء التثبيت");
    }
  });

  document.getElementById("btnUninstallAll").addEventListener("click", async () => {
    const res = await api.uninstallAll();
    if (res.cancelled) return;
    if (res.ok && !res.launchingUninstaller) {
      showToast("✅ تم مسح الإضافة والأدوات التابعة بنجاح!");
      refreshStatus();
    }
  });

  document.getElementById("btnOpenExtFolder").addEventListener("click", () => api.openFolder("extension"));
  document.getElementById("btnOpenConfigDir").addEventListener("click", () => api.openFolder("config"));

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
    showToast("✅ رابط الموبايل جاهز للنسخ!");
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
    logBox.textContent = "جاري تشغيل نفق الموبايل...";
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
    logBox.textContent += "\n[INFO] تم إيقاف النفق.";
    showToast("تم إيقاف نفق الموبايل");
  });
  document.getElementById("btnCopyTunnelUrl").addEventListener("click", () => {
    navigator.clipboard.writeText(txtUrl.value);
    showToast("📋 تم نسخ رابط نفق الموبايل!");
  });
  document.getElementById("btnCopyAntigravity").addEventListener("click", async () => {
    await api.copyAntigravityConfig();
    showToast("📋 تم نسخ إعداد Antigravity MCP!");
  });
  const btnOc = document.getElementById("btnCopyOpencode");
  if (btnOc) {
    btnOc.addEventListener("click", async () => {
      await api.copyOpencodeConfig();
      showToast("📋 تم نسخ إعداد OpenCode (opencode.json)!");
    });
  }
  const btnTestMcp = document.getElementById("btnTestMcpConn");
  if (btnTestMcp) {
    btnTestMcp.addEventListener("click", async () => {
      const r = await api.testMcpConnection();
      const bTxt = r.bridgeOk ? "✅ جسر Premiere Pro متصل (47890)" : "❌ افتح الإضافة داخل Premiere Pro أولاً";
      const mTxt = r.mcpOk ? "✅ سيرفر MCP يعمل (47891)" : "ℹ️ شغّل النفق لربط Gemini (أو اربط محلياً في Antigravity/OpenCode)";
      logBox.textContent += `\n[TEST] ${bTxt} | ${mTxt}`;
      logBox.scrollTop = logBox.scrollHeight;
      showToast(r.bridgeOk ? "✅ Premiere Pro متصل وجاهز لأوامر MCP!" : "⚠️ افتح الإضافة داخل Premiere Pro أولاً");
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
      showToast("✅ تم تحميل التحديث الجديد بنجاح.");
    } else if (p.state === "available") {
      updDot.classList.remove("hidden");
      showToast(p.message);
    }
  });

  document.getElementById("btnQuickPatchExt").addEventListener("click", async () => {
    const btn = document.getElementById("btnQuickPatchExt");
    btn.disabled = true;
    updMsg.textContent = "⏳ جاري تحديث إضافة Premiere Pro...";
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
    updMsg.textContent = "⏳ جاري التحقق من التحديثات...";
    await api.checkUpdates();
  });

  btnInstallUpd.addEventListener("click", () => api.installUpdateNow());

  refreshStatus();
})();
