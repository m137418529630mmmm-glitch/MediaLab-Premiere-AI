(function () {
  const api = window.mediaLabAPI;
  let selectedTransitionId = null;
  let isExporting = false;

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 4000);
  }

  // Navigation
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
    });
  });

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

    setDot("stExt", st.extInstalled, "stExtTxt", st.extInstalled ? "مثبتة وجاهزة داخل Premiere" : "غير مثبتة بعد — اضغط زر التثبيت");
    setDot("stCep", st.cepDebug, "stCepTxt", st.cepDebug ? "مفعّل (CSXS 9–14)" : "سيُفعّل تلقائياً عند التثبيت");
    setDot("stFf", st.ffmpegSource !== "missing", "stFfTxt", sourceLabel(st.ffmpegSource));
    setDot("stNode", st.nodeSource !== "missing", "stNodeTxt", sourceLabel(st.nodeSource));
    setDot("stWhisper", st.whisperReady && st.mcpSdkReady, "stWhisperTxt", st.whisperReady ? "مدمجة وجاهزة أوفلاين" : "ستُثبت تلقائياً عند التشغيل");
    setDot("stCf", st.cloudflaredSource !== "missing", "stCfTxt", sourceLabel(st.cloudflaredSource));
  }

  // Smart Runtime Downloader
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

  // Tab 1 actions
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
      box.textContent = `✅ تم التثبيت بنجاح! افتح Adobe Premiere Pro ثم اختر: Window → Extensions → MediaLab AI Studio`;
      showToast("✅ تم تثبيت إضافة Premiere Pro بنجاح!");
      refreshStatus();
    } else {
      box.textContent = `❌ خطأ أثناء التثبيت: ${res.error}`;
      showToast("حدث خطأ أثناء التثبيت");
    }
  });

  document.getElementById("btnSaveKey").addEventListener("click", async () => {
    const key = document.getElementById("txtGeminiKey").value;
    const res = await api.saveGeminiKey(key);
    if (res.ok) {
      document.getElementById("txtGeminiKey").value = "";
      showToast("✅ تم حفظ مفتاح Gemini API مشفراً داخل الإضافة!");
    } else {
      showToast("❌ " + res.error);
    }
  });

  document.getElementById("btnOpenExtFolder").addEventListener("click", () => api.openFolder("extension"));
  document.getElementById("btnOpenTransitionsDir").addEventListener("click", () => api.openFolder("transitions"));
  document.getElementById("btnOpenConfigDir").addEventListener("click", () => api.openFolder("config"));
  document.getElementById("btnOpenReadme").addEventListener("click", () => api.openFolder("readme"));

  // ================= TAB 2: TRANSITIONS STUDIO =================
  function initTransitionsStudio() {
    if (typeof window.MLTransitions === "undefined") return;
    const styles = window.MLTransitions.styles;
    if (styles.length > 0) selectedTransitionId = styles[0].id;

    const grid = document.getElementById("transitionsGrid");
    const searchInput = document.getElementById("trSearch");
    const offscreen = document.createElement("canvas");
    offscreen.width = 240;
    offscreen.height = 135;

    function renderGrid(filterText = "") {
      grid.innerHTML = "";
      const q = filterText.trim().toLowerCase();
      styles.forEach((st) => {
        if (q && !st.name.toLowerCase().includes(q) && !String(st.index).includes(q)) return;
        const card = document.createElement("div");
        card.className = "tr-card" + (st.id === selectedTransitionId ? " selected" : "");
        const cv = document.createElement("canvas");
        cv.width = 240;
        cv.height = 135;
        const meta = document.createElement("div");
        meta.className = "tr-meta";
        meta.innerHTML = `<strong>${st.name}</strong><span class="tr-badge">#${st.index}</span>`;
        card.appendChild(cv);
        card.appendChild(meta);

        card.addEventListener("click", () => {
          selectedTransitionId = st.id;
          grid.querySelectorAll(".tr-card").forEach((c) => c.classList.remove("selected"));
          card.classList.add("selected");
        });

        let hoverAnim = null;
        const drawStatic = () => window.MLTransitions.preview(cv.getContext("2d"), cv.width, cv.height, st, 0.48, null, offscreen);
        drawStatic();

        card.addEventListener("mouseenter", () => {
          const start = performance.now();
          const tick = (now) => {
            const p = ((now - start) % 1200) / 1200;
            window.MLTransitions.preview(cv.getContext("2d"), cv.width, cv.height, st, p, null, offscreen);
            hoverAnim = requestAnimationFrame(tick);
          };
          hoverAnim = requestAnimationFrame(tick);
        });
        card.addEventListener("mouseleave", () => {
          if (hoverAnim) cancelAnimationFrame(hoverAnim);
          hoverAnim = null;
          drawStatic();
        });

        grid.appendChild(card);
      });
    }

    searchInput.addEventListener("input", () => renderGrid(searchInput.value));
    renderGrid();
  }

  async function exportSingleTransition(style) {
    const [W, H] = document.getElementById("trRes").value.split("x").map(Number);
    const fps = Number(document.getElementById("trFps").value) || 30;
    const dur = Math.max(0.4, Math.min(3.0, Number(document.getElementById("trDur").value) || 1.0));
    const format = document.getElementById("trFormat").value;
    const totalFrames = Math.max(10, Math.round(dur * fps));

    const startRes = await api.exportTransitionStart({
      name: `${style.index}_${style.name}`,
      width: W, height: H, fps, format,
    });
    if (!startRes.ok) throw new Error(startRes.error);

    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });

    for (let i = 0; i < totalFrames; i++) {
      const p = totalFrames > 1 ? i / (totalFrames - 1) : 0.5;
      window.MLTransitions.render(cv, style, p, null);
      const imgData = ctx.getImageData(0, 0, W, H);
      await api.exportTransitionFrame(startRes.jobId, imgData.data);
    }

    const finRes = await api.exportTransitionFinish(startRes.jobId);
    if (!finRes.ok) throw new Error(finRes.error);
    return finRes.outPath;
  }

  document.getElementById("btnExportSelected").addEventListener("click", async () => {
    if (isExporting) return;
    const st = window.MLTransitions.byId(selectedTransitionId);
    if (!st) return showToast("اختر انتقالاً أولاً");
    isExporting = true;
    const prog = document.getElementById("trExportProgress");
    prog.textContent = `⏳ جاري تصدير: ${st.name}...`;
    try {
      await exportSingleTransition(st);
      prog.textContent = `✅ تم تصدير ${st.name} بنجاح!`;
      showToast("✅ تم حفظ الانتقال في مجلد MediaLab-Transitions");
    } catch (e) {
      prog.textContent = `❌ ${e.message}`;
      showToast("❌ " + e.message);
    } finally {
      isExporting = false;
    }
  });

  document.getElementById("btnExportAll").addEventListener("click", async () => {
    if (isExporting) return;
    const list = window.MLTransitions.styles;
    isExporting = true;
    const prog = document.getElementById("trExportProgress");
    try {
      for (let i = 0; i < list.length; i++) {
        prog.textContent = `⏳ جاري تصدير (${i + 1}/${list.length}): ${list[i].name}...`;
        await exportSingleTransition(list[i]);
      }
      prog.textContent = `✅ تم تصدير كل الانتقالات (${list.length}) بنجاح!`;
      showToast("✅ تم تصدير كل الانتقالات في مجلد MediaLab-Transitions");
      api.openFolder("transitions");
    } catch (e) {
      prog.textContent = `❌ ${e.message}`;
      showToast("❌ " + e.message);
    } finally {
      isExporting = false;
    }
  });

  // ================= TAB 3: TUNNEL & MCP =================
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
    btnStart.disabled = false;
    btnStop.disabled = true;
  });

  btnStart.addEventListener("click", async () => {
    btnStart.disabled = true;
    btnStop.disabled = false;
    urlBox.classList.add("hidden");
    logBox.textContent = "جاري تشغيل نفق الموبايل...";
    await api.startTunnel();
  });
  btnStop.addEventListener("click", async () => {
    await api.stopTunnel();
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

  // ================= TAB 4: AUTO-UPDATER =================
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
      showToast("🎉 تم تحميل تحديث جديد للبرنامج! يمكنك تثبيته من تبويب التحديثات.");
    } else if (p.state === "available") {
      updDot.classList.remove("hidden");
      showToast(p.message);
    }
  });

  document.getElementById("btnCheckUpdates").addEventListener("click", async () => {
    updMsg.textContent = "⏳ جاري الاتصال بـ GitHub للبحث عن تحديثات...";
    await api.checkUpdates();
  });

  btnInstallUpd.addEventListener("click", () => api.installUpdateNow());

  refreshStatus();
  initTransitionsStudio();
})();
