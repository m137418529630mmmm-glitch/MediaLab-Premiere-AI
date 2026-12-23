const { app, BrowserWindow, ipcMain, shell, clipboard } = require("electron");
const { autoUpdater } = require("electron-updater");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn, execFile } = require("node:child_process");

let mainWindow = null;
let mcpProc = null;
let tunnelProc = null;
let currentTunnelToken = "";
const exportJobs = new Map();

function getResourcesRoot() {
  return app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..");
}

function getPrivateRuntimeDir() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "MediaLab-AI-Studio-Runtimes");
}

function runCmd(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ""), stderr: String(stderr || ""), error: err ? err.message : "" });
    });
  });
}

async function findInSystemPath(exeName) {
  if (process.platform !== "win32") return "";
  const res = await runCmd("where.exe", [exeName]);
  if (res.ok && res.stdout.trim()) {
    return res.stdout.trim().split(/\r?\n/)[0].trim();
  }
  return "";
}

async function resolveSmartTools() {
  const root = getResourcesRoot();
  const privateRt = getPrivateRuntimeDir();

  const privFfmpeg = path.join(privateRt, "ffmpeg", "ffmpeg.exe");
  const privNode = path.join(privateRt, "node", "node.exe");
  const privCf = path.join(privateRt, "cloudflared", "cloudflared.exe");

  const sysFfmpeg = await findInSystemPath("ffmpeg.exe");
  const sysNode = await findInSystemPath("node.exe");
  const sysCf = await findInSystemPath("cloudflared.exe");

  const ffmpeg = sysFfmpeg || (fs.existsSync(privFfmpeg) ? privFfmpeg : "");
  const ffmpegSource = sysFfmpeg ? "system" : (fs.existsSync(privFfmpeg) ? "private" : "missing");

  const node = sysNode || (fs.existsSync(privNode) ? privNode : "");
  const nodeSource = sysNode ? "system" : (fs.existsSync(privNode) ? "private" : "missing");

  const cloudflared = sysCf || (fs.existsSync(privCf) ? privCf : "");
  const cloudflaredSource = sysCf ? "system" : (fs.existsSync(privCf) ? "private" : "missing");

  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  const extensionSrc = path.join(root, "extension");
  const extensionDest = path.join(appData, "Adobe", "CEP", "extensions", "com.medialab.premiere.ai");
  const mcpDir = path.join(root, "mcp-server");
  const serverMjs = path.join(mcpDir, "server.mjs");
  const transitionsOutDir = path.join(app.getPath("documents"), "MediaLab-Transitions");
  const configOutDir = path.join(app.getPath("documents"), "MediaLab-AI-Studio");

  return {
    root,
    privateRt,
    ffmpeg: ffmpeg || "ffmpeg",
    ffmpegSource,
    node: node || "node",
    nodeSource,
    cloudflared: cloudflared || "cloudflared",
    cloudflaredSource,
    extensionSrc,
    extensionDest,
    mcpDir,
    serverMjs,
    mcpSdkReady: fs.existsSync(path.join(mcpDir, "node_modules", "@modelcontextprotocol", "sdk")),
    whisperReady: fs.existsSync(path.join(mcpDir, "node_modules", "@xenova", "transformers")),
    transitionsOutDir,
    configOutDir,
  };
}

async function enableCepDebugMode() {
  if (process.platform !== "win32") return { ok: true, skipped: true };
  for (const v of ["9", "10", "11", "12", "13", "14"]) {
    await runCmd("reg.exe", [
      "add",
      `HKCU\\Software\\Adobe\\CSXS.${v}`,
      "/v",
      "PlayerDebugMode",
      "/t",
      "REG_SZ",
      "/d",
      "1",
      "/f",
    ]);
  }
  return { ok: true };
}

async function checkCepDebugMode() {
  if (process.platform !== "win32") return true;
  const res = await runCmd("reg.exe", ["query", "HKCU\\Software\\Adobe\\CSXS.11", "/v", "PlayerDebugMode"]);
  return res.ok && /PlayerDebugMode\s+REG_SZ\s+1/i.test(res.stdout);
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("update-status", payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ state: "checking", message: "جاري البحث عن تحديثات جديدة على GitHub..." });
  });
  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({
      state: "available",
      version: info.version,
      message: `يتوفر تحديث جديد (الإصدار v${info.version}) — جاري التحميل تلقائياً...`,
    });
  });
  autoUpdater.on("update-not-available", (info) => {
    sendUpdateStatus({
      state: "up-to-date",
      version: info.version,
      message: `أنت تستخدم أحدث إصدار حالياً (v${app.getVersion()}).`,
    });
  });
  autoUpdater.on("download-progress", (progress) => {
    const pct = Math.round(progress.percent || 0);
    sendUpdateStatus({
      state: "downloading",
      percent: pct,
      message: `جاري تحميل التحديث الجديد... ${pct}%`,
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({
      state: "downloaded",
      version: info.version,
      message: `تم تحميل التحديث v${info.version} بنجاح! اضغط إعادة التشغيل لتثبيته الآن.`,
    });
  });
  autoUpdater.on("error", (err) => {
    sendUpdateStatus({
      state: "error",
      message: `تعذر فحص التحديثات: ${err ? err.message : "تحقق من اتصال الإنترنت"}`,
    });
  });

  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 3000);
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, "..", "extension", "client", "assets", "favicon.png");
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 960,
    minHeight: 680,
    title: `MediaLab AI Studio v${app.getVersion()} — التحكم الشامل وبرنامج الانتقالات`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#0b0f17",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

function stopTunnelProcesses() {
  if (tunnelProc) { try { tunnelProc.kill(); } catch (_) {} tunnelProc = null; }
  if (mcpProc) { try { mcpProc.kill(); } catch (_) {} mcpProc = null; }
}

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => stopTunnelProcesses());
app.on("window-all-closed", () => {
  stopTunnelProcesses();
  if (process.platform !== "darwin") app.quit();
});

// ================= IPC HANDLERS =================

ipcMain.handle("get-status", async () => {
  const p = await resolveSmartTools();
  const extInstalled = fs.existsSync(path.join(p.extensionDest, "CSXS", "manifest.xml"));
  const cepDebug = await checkCepDebugMode();
  return {
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    extInstalled,
    cepDebug,
    ffmpegSource: p.ffmpegSource,
    nodeSource: p.nodeSource,
    cloudflaredSource: p.cloudflaredSource,
    mcpSdkReady: p.mcpSdkReady,
    whisperReady: p.whisperReady,
    extensionDest: p.extensionDest,
    transitionsOutDir: p.transitionsOutDir,
    serverMjs: p.serverMjs,
    tunnelRunning: Boolean(tunnelProc || mcpProc),
  };
});

ipcMain.handle("download-missing-tools", async () => {
  if (process.platform !== "win32") {
    return { ok: false, error: "التحميل التلقائي للأدوات مخصص لنظام Windows." };
  }
  const p = await resolveSmartTools();
  const missing = [];
  if (p.ffmpegSource === "missing") missing.push("ffmpeg");
  if (p.nodeSource === "missing") missing.push("node");
  if (p.cloudflaredSource === "missing") missing.push("cloudflared");

  if (missing.length === 0) {
    return { ok: true, message: "كل الأدوات موجودة بالفعل على جهازك — لا حاجة لتحميل أي شيء!" };
  }

  const sendProg = (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("runtime-progress", msg);
    }
  };

  const rt = p.privateRt;
  fs.mkdirSync(rt, { recursive: true });

  const psScript = `
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$rt = "${rt.replace(/\\/g, "\\\\")}"
$tmp = Join-Path $rt "_tmp"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

${missing.includes("ffmpeg") ? `
Write-Output "جاري تحميل FFmpeg (أداة الصوت والانتقالات)..."
$ffZip = Join-Path $tmp "ffmpeg.zip"
$ffExt = Join-Path $tmp "ffmpeg_ext"
Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $ffZip -UseBasicParsing
Expand-Archive -Path $ffZip -DestinationPath $ffExt -Force
$binDir = (Get-ChildItem -Path $ffExt -Directory | Select-Object -First 1).FullName
New-Item -ItemType Directory -Force -Path (Join-Path $rt "ffmpeg") | Out-Null
Copy-Item (Join-Path $binDir "bin\\ffmpeg.exe") (Join-Path $rt "ffmpeg\\ffmpeg.exe") -Force
Copy-Item (Join-Path $binDir "bin\\ffprobe.exe") (Join-Path $rt "ffmpeg\\ffprobe.exe") -Force
Write-Output "✅ تم تثبيت FFmpeg داخل مجلد البرنامج الخاص."
` : ""}

${missing.includes("node") ? `
Write-Output "جاري تحميل Node.js LTS..."
$nZip = Join-Path $tmp "node.zip"
$nExt = Join-Path $tmp "node_ext"
Invoke-WebRequest -Uri "https://nodejs.org/dist/v20.18.1/node-v20.18.1-win-x64.zip" -OutFile $nZip -UseBasicParsing
Expand-Archive -Path $nZip -DestinationPath $nExt -Force
$nDir = (Get-ChildItem -Path $nExt -Directory | Select-Object -First 1).FullName
New-Item -ItemType Directory -Force -Path (Join-Path $rt "node") | Out-Null
Copy-Item (Join-Path $nDir "node.exe") (Join-Path $rt "node\\node.exe") -Force
Copy-Item (Join-Path $nDir "npm.cmd") (Join-Path $rt "node\\npm.cmd") -Force
Copy-Item (Join-Path $nDir "node_modules") (Join-Path $rt "node\\node_modules") -Recurse -Force
Write-Output "✅ تم تثبيت Node.js داخل مجلد البرنامج الخاص."
` : ""}

${missing.includes("cloudflared") ? `
Write-Output "جاري تحميل Cloudflared (نفق الموبايل)..."
New-Item -ItemType Directory -Force -Path (Join-Path $rt "cloudflared") | Out-Null
Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile (Join-Path $rt "cloudflared\\cloudflared.exe") -UseBasicParsing
Write-Output "✅ تم تثبيت Cloudflared داخل مجلد البرنامج الخاص."
` : ""}

Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
Write-Output "✅ اكتمل تثبيت الأدوات الناقصة بنجاح!"
`;

  const scriptFile = path.join(rt, "_install_missing.ps1");
  fs.writeFileSync(scriptFile, psScript, "utf8");

  return await new Promise((resolve) => {
    const proc = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptFile], {
      windowsHide: true,
    });
    let errText = "";
    proc.stdout.on("data", (d) => {
      d.toString("utf8").split(/\r?\n/).forEach((line) => { if (line.trim()) sendProg(line.trim()); });
    });
    proc.stderr.on("data", (d) => { errText += d.toString("utf8"); });
    proc.on("close", (code) => {
      try { fs.unlinkSync(scriptFile); } catch (_) {}
      if (code === 0) resolve({ ok: true, installed: missing });
      else resolve({ ok: false, error: errText || `PowerShell exited with code ${code}` });
    });
  });
});

ipcMain.handle("install-extension", async () => {
  try {
    const p = await resolveSmartTools();
    if (!fs.existsSync(p.extensionSrc)) {
      return { ok: false, error: "مجلد الإضافة extension غير موجود داخل حزمة البرنامج." };
    }
    await enableCepDebugMode();

    if (fs.existsSync(p.extensionDest)) {
      fs.rmSync(p.extensionDest, { recursive: true, force: true });
    }
    copyDirRecursive(p.extensionSrc, p.extensionDest);
    fs.writeFileSync(path.join(p.extensionDest, "mcp-path.txt"), p.serverMjs, "utf8");

    fs.mkdirSync(p.configOutDir, { recursive: true });
    const cfg = {
      mcpServers: {
        "medialab-premiere": {
          command: p.node,
          args: [p.serverMjs, "--stdio"],
        },
      },
    };
    const cfgPath = path.join(p.configOutDir, "antigravity_mcp_config.json");
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8");

    return { ok: true, extensionDest: p.extensionDest, cfgPath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("save-gemini-key", async (_evt, apiKey) => {
  try {
    const clean = String(apiKey || "").trim();
    if (!clean) return { ok: false, error: "يرجى إدخال مفتاح Gemini API أولاً." };
    const p = await resolveSmartTools();
    const targetFile = path.join(p.extensionDest, "client", "api-config.js");
    if (!fs.existsSync(path.dirname(targetFile))) {
      return { ok: false, error: "ثبّت الإضافة في Premiere Pro أولاً قبل حفظ المفتاح." };
    }
    const encoded = Buffer.from(clean, "utf8").toString("base64");
    const content = `window.MEDIALAB_DEFAULT_KEYS = { _gk: "${encoded}", keyGemini: "", keyPexels: "", keyPixabay: "", keyGiphy: "", keyFreesound: "" };\n`;
    fs.writeFileSync(targetFile, content, "utf8");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("copy-antigravity-config", async () => {
  const p = await resolveSmartTools();
  const cfg = {
    mcpServers: {
      "medialab-premiere": {
        command: p.node,
        args: [p.serverMjs, "--stdio"],
      },
    },
  };
  const text = JSON.stringify(cfg, null, 2);
  clipboard.writeText(text);
  return { ok: true, text };
});

ipcMain.handle("open-folder", async (_evt, kind) => {
  const p = await resolveSmartTools();
  let target = p.transitionsOutDir;
  if (kind === "extension") target = p.extensionDest;
  if (kind === "config") target = p.configOutDir;
  if (kind === "readme") target = path.join(p.root, "README-AR.md");
  if (kind === "transitions" || kind === "config") fs.mkdirSync(target, { recursive: true });
  await shell.openPath(target);
  return { ok: true, target };
});

// ================= AUTO-UPDATER IPC =================

ipcMain.handle("check-updates", async () => {
  if (!app.isPackaged) {
    sendUpdateStatus({ state: "up-to-date", message: "فحص التحديثات التلقائي يعمل في نسخة الـ EXE المثبتة من GitHub Releases." });
    return { ok: true };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("install-update-now", () => {
  autoUpdater.quitAndInstall(false, true);
});

// ================= TRANSITIONS STUDIO (FFMPEG EXPORTER) =================

ipcMain.handle("transition-export-start", async (_evt, opts) => {
  const p = await resolveSmartTools();
  if (p.ffmpegSource === "missing") {
    return { ok: false, error: "أداة FFmpeg غير موجودة بعد. اضغط (تحميل الأدوات الناقصة فقط) في تبويب التثبيت أولاً." };
  }
  fs.mkdirSync(p.transitionsOutDir, { recursive: true });

  const safeName = String(opts.name || "Transition").replace(/[^a-zA-Z0-9_\-]/g, "_");
  const W = Number(opts.width) || 1920;
  const H = Number(opts.height) || 1080;
  const fps = Number(opts.fps) || 30;
  const format = opts.format || "prores4444";

  const ext = format === "mp4" ? "mp4" : "mov";
  const outPath = path.join(p.transitionsOutDir, `MediaLab_${safeName}_${W}x${H}_${fps}fps.${ext}`);

  let codecArgs;
  if (format === "prores4444") {
    codecArgs = ["-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", "-alpha_bits", "16"];
  } else if (format === "qtrle") {
    codecArgs = ["-c:v", "qtrle", "-pix_fmt", "argb"];
  } else {
    codecArgs = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "18", "-movflags", "+faststart"];
  }

  const args = [
    "-y", "-v", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(fps), "-i", "pipe:0",
    ...codecArgs,
    outPath,
  ];

  const jobId = crypto.randomUUID();
  const ff = spawn(p.ffmpeg, args, { windowsHide: true });
  let stderr = "";
  ff.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

  const donePromise = new Promise((resolve) => {
    ff.on("error", (err) => resolve({ ok: false, error: `تعذر تشغيل FFmpeg: ${err.message}` }));
    ff.on("close", (code) => {
      if (code === 0) resolve({ ok: true, outPath });
      else resolve({ ok: false, error: stderr || `FFmpeg exited with code ${code}` });
    });
  });

  exportJobs.set(jobId, { ff, donePromise, outPath });
  return { ok: true, jobId, outPath };
});

ipcMain.handle("transition-export-frame", async (_evt, { jobId, frame }) => {
  const job = exportJobs.get(jobId);
  if (!job) return { ok: false, error: "Export job not found" };
  const buf = Buffer.from(frame);
  if (!job.ff.stdin.write(buf)) {
    await new Promise((resolve) => job.ff.stdin.once("drain", resolve));
  }
  return { ok: true };
});

ipcMain.handle("transition-export-finish", async (_evt, { jobId }) => {
  const job = exportJobs.get(jobId);
  if (!job) return { ok: false, error: "Export job not found" };
  job.ff.stdin.end();
  const res = await job.donePromise;
  exportJobs.delete(jobId);
  return res;
});

// ================= MOBILE GEMINI MCP TUNNEL =================

ipcMain.handle("tunnel-start", async () => {
  stopTunnelProcesses();
  const p = await resolveSmartTools();
  const sendLog = (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-log", msg);
  };

  if (p.nodeSource === "missing" || p.cloudflaredSource === "missing") {
    sendLog("[ERROR] يرجى تحميل الأدوات الناقصة (Node.js / Cloudflared) من تبويب التثبيت أولاً.");
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
    return { ok: false };
  }

  currentTunnelToken = "ml_" + crypto.randomBytes(16).toString("hex");
  sendLog(`[INFO] تشغيل سيرفر MCP المحلي على المنفذ 47891...`);
  mcpProc = spawn(p.node, [p.serverMjs, "--http", "--port", "47891"], {
    cwd: p.mcpDir,
    windowsHide: true,
    env: { ...process.env, MEDIALAB_TOKEN: currentTunnelToken },
  });

  mcpProc.stdout.on("data", (d) => sendLog(d.toString("utf8").trim()));
  mcpProc.stderr.on("data", (d) => sendLog(d.toString("utf8").trim()));
  mcpProc.on("error", (e) => sendLog(`[ERROR] Node.js: ${e.message}`));

  await new Promise((r) => setTimeout(r, 1200));

  sendLog(`[INFO] جاري إنشاء رابط Cloudflare Tunnel الآمن...`);
  tunnelProc = spawn(p.cloudflared, ["tunnel", "--url", "http://127.0.0.1:47891"], { windowsHide: true });

  const handleCfOutput = (chunk) => {
    const text = chunk.toString("utf8");
    sendLog(text.trim());
    const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("tunnel-url", `${m[0]}/mcp?token=${currentTunnelToken}`);
    }
  };

  tunnelProc.stdout.on("data", handleCfOutput);
  tunnelProc.stderr.on("data", handleCfOutput);
  tunnelProc.on("error", (e) => sendLog(`[ERROR] Cloudflared: ${e.message}`));
  tunnelProc.on("close", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
  });

  return { ok: true, token: currentTunnelToken };
});

ipcMain.handle("tunnel-stop", async () => {
  stopTunnelProcesses();
  return { ok: true };
});
