const { app, BrowserWindow, ipcMain, shell, clipboard, dialog, Tray, Menu } = require("electron");
const { autoUpdater } = require("electron-updater");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn, execFile } = require("node:child_process");

const GITHUB_REPO = "m137418529630mmmm-glitch/MediaLab-Premiere-AI";
let mainWindow = null;
let tray = null;
let isQuitting = false;
let mcpProc = null;
let tunnelProc = null;
let currentTunnelToken = "";
let currentTunnelUrl = "";

function getMcpConfigPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "MediaLab-Premiere-AI", "mcp-config.json");
}

function loadMcpConfig() {
  const cfgPath = getMcpConfigPath();
  let cfg = {};
  try {
    if (fs.existsSync(cfgPath)) cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8").replace(/^﻿/, ""));
  } catch (_) {}
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) cfg = {};
  if (!cfg.token || typeof cfg.token !== "string" || !cfg.token.startsWith("ml_")) {
    cfg.token = "ml_" + crypto.randomBytes(16).toString("hex");
    try {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), "utf8");
    } catch (_) {}
  }
  const cleanDomain = (v) => String(v || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").trim();
  return {
    token: cfg.token,
    provider: cfg.provider === "ngrok" ? "ngrok" : "cloudflare",
    ngrokAuthToken: String(cfg.ngrokAuthToken || "").trim(),
    ngrokDomain: cleanDomain(cfg.ngrokDomain),
    cfTunnelToken: String(cfg.cfTunnelToken || "").trim(),
    cfCustomUrl: String(cfg.cfCustomUrl || "").trim().replace(/\/+$/, ""),
  };
}

function saveMcpConfig(partial) {
  const cur = loadMcpConfig();
  const cleanDomain = (v) => String(v || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").trim();
  const next = {
    token: cur.token,
    provider: partial.provider !== undefined ? (partial.provider === "ngrok" ? "ngrok" : "cloudflare") : cur.provider,
    ngrokAuthToken: partial.ngrokAuthToken !== undefined ? String(partial.ngrokAuthToken || "").trim() : cur.ngrokAuthToken,
    ngrokDomain: partial.ngrokDomain !== undefined ? cleanDomain(partial.ngrokDomain) : cur.ngrokDomain,
    cfTunnelToken: partial.cfTunnelToken !== undefined ? String(partial.cfTunnelToken || "").trim() : cur.cfTunnelToken,
    cfCustomUrl: partial.cfCustomUrl !== undefined ? String(partial.cfCustomUrl || "").trim().replace(/\/+$/, "") : cur.cfCustomUrl,
  };
  const cfgPath = getMcpConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2), "utf8");
  return next;
}

function getResourcesRoot() {
  return app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..");
}

function getPrivateRuntimeDir() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "MediaLab-AI-Studio-Runtimes");
}

function runCmd(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 90000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ""), stderr: String(stderr || ""), error: err ? err.message : "" });
    });
  });
}

async function findInSystemPath(exeName) {
  if (process.platform !== "win32") return "";
  const res = await runCmd("where.exe", [exeName]);
  if (res.ok && res.stdout.trim()) return res.stdout.trim().split(/\r?\n/)[0].trim();
  return "";
}

async function resolveSmartTools() {
  const root = getResourcesRoot();
  const privateRt = getPrivateRuntimeDir();

  const privFfmpeg = path.join(privateRt, "ffmpeg", "ffmpeg.exe");
  const privNode = path.join(privateRt, "node", "node.exe");
  const privCf = path.join(privateRt, "cloudflared", "cloudflared.exe");

  async function validEncoder(file) {
    if (!file || !fs.existsSync(file)) return false;
    const probe = await runCmd(file,["-hide_banner","-encoders"]);
    if (!probe.ok||!probe.stdout.includes("prores_ks")||!probe.stdout.includes("libx264"))return false;
    const filters=await runCmd(file,["-hide_banner","-filters"]);
    return filters.ok&&/\sloop\s/.test(filters.stdout)&&filters.stdout.includes("silencedetect");
  }
  const candidate = await findInSystemPath("ffmpeg.exe");
  const sysFfmpeg = await validEncoder(candidate) ? candidate : "";
  const privateReady = !sysFfmpeg && await validEncoder(privFfmpeg);
  const sysNode = await findInSystemPath("node.exe");
  const sysCf = await findInSystemPath("cloudflared.exe");

  let ffmpeg = sysFfmpeg || (privateReady ? privFfmpeg : "");
  if (!ffmpeg) {
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA,"MediaLab-Premiere-AI","runtime-paths.json"),"utf8").replace(/^\uFEFF/,""));
      if (path.isAbsolute(saved.ffmpeg) && path.basename(saved.ffmpeg).toLowerCase()==="ffmpeg.exe" && await validEncoder(saved.ffmpeg)) ffmpeg = saved.ffmpeg;
    } catch (_) {}
  }
  const ffmpegSource = privateReady ? "private" : ffmpeg ? "system" : "missing";

  async function versioned(paths,re){
    for(const file of paths)if(file&&fs.existsSync(file)){
      const probe=await runCmd(file,["--version"]);
      if(probe.ok&&re.test(probe.stdout.trim()))return file;
    }
    return "";
  }
  const [node,cloudflared]=await Promise.all([
    versioned([sysNode,privNode],/^v(?:18|19|[2-9]\d)\./),
    versioned([sysCf,privCf],/^cloudflared version/i)
  ]);
  const nodeSource=!node?"missing":node===sysNode?"system":"private";
  const cloudflaredSource=!cloudflared?"missing":cloudflared===sysCf?"system":"private";

  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  const extensionSrc = path.join(root, "extension");
  const extensionDest = path.join(appData, "Adobe", "CEP", "extensions", "com.medialab.premiere.ai");
  const bridgeDataDir = path.join(appData, "MediaLab-Premiere-AI");
  const mcpDir = path.join(root, "mcp-server");
  const serverMjs = path.join(mcpDir, "server.mjs");
  const configOutDir = path.join(app.getPath("documents"), "MediaLab-AI-Studio");
  const loadable=async name=>{
    if(!node)return false;
    const check=await runCmd(node,["-e","process.chdir("+JSON.stringify(mcpDir)+");const {createRequire}=require('module');const r=createRequire(process.cwd()+'/probe.cjs');import(require('url').pathToFileURL(r.resolve('"+name+"')).href).catch(()=>process.exitCode=1)"]);
    return check.ok;
  };
  const [mcpSdkReady,whisperReady]=await Promise.all([loadable("@modelcontextprotocol/sdk/server/mcp.js"),loadable("@xenova/transformers")]);

  try {
    fs.mkdirSync(bridgeDataDir, { recursive: true });
    fs.writeFileSync(path.join(bridgeDataDir, "runtime-paths.json"), JSON.stringify({
      ffmpeg: ffmpeg || "",
      node: node || "",
      cloudflared: cloudflared || "",
      updatedAt: new Date().toISOString()
    }, null, 2), "utf8");
  } catch (_) {}

  return {
    root, privateRt, bridgeDataDir,
    ffmpeg: ffmpeg || "ffmpeg", ffmpegSource,
    node: node || "node", nodeSource,
    cloudflared: cloudflared || "cloudflared", cloudflaredSource,
    extensionSrc, extensionDest, mcpDir, serverMjs,
    mcpSdkReady,whisperReady,
    configOutDir,
  };
}

async function enableCepDebugMode() {
  if (process.platform !== "win32") return { ok: true, skipped: true };
  for (const v of ["9", "10", "11", "12", "13", "14"]) {
    await runCmd("reg.exe", [
      "add", `HKCU\\Software\\Adobe\\CSXS.${v}`, "/v", "PlayerDebugMode", "/t", "REG_SZ", "/d", "1", "/f",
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

function panelVersion(directory,strict=false){
  try{
    const xml=fs.readFileSync(path.join(directory,"CSXS","manifest.xml"),"utf8");
    if(!xml.includes('ExtensionBundleId="com.medialab.premiere.ai"'))return "";
    const v=(xml.match(/<Extension\s+Id="com\.medialab\.premiere\.ai\.panel"\s+Version="(\d+\.\d+\.\d+)"/)||[])[1];
    if(!v)return "";
    if(strict&&!xml.includes('ExtensionBundleVersion="'+v+'"'))return "";
    if(!strict&&v==="1.0.0"){
      const html=fs.readFileSync(path.join(directory,"client","index.html"),"utf8");
      return (html.match(/v(1\.0\.\d+)\b/)||[])[1]||v;
    }
    return v;
  }catch(_){return "";}
}
function newer(a,b){return a.localeCompare(b,"en",{numeric:true})>0;}

function ensureMcpFolders(extDir) {
  const mcpRoot = path.join(extDir, "MCP");
  const inputDir = path.join(mcpRoot, "input");
  const outputDir = path.join(mcpRoot, "output");
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  const readme = path.join(mcpRoot, "README.txt");
  if (!fs.existsSync(readme)) {
    fs.writeFileSync(readme, [
      "MediaLab AI Studio — مجلد ملفات MCP (input / output)",
      "====================================================",
      "",
      "1) مجلد input  ← ضع هنا أي ملف تريد إرساله إلى MCP وإدراجه في بريمير:",
      "   - ملفات الموسيقى التي يولّدها لك Gemini",
      "   - فيديوهات مرجعية لتحليلها أو صور/فيديوهات لإدراجها على التايملاين",
      "",
      "2) مجلد output ← تجد هنا كل الملفات التي يستخرجها لك MCP:",
      "   - ملف الصوت الخفيف (MP3) لرفعه في شات Gemini للتفريغ والـ SRT",
      "   - مقاطع Reels / Shorts العمودية (9:16)",
      "   - مشاهد الموشن جرافيك الشفافة (Remotion)",
      ""
    ].join("\r\n"), "utf8");
  }
  return { mcpRoot, inputDir, outputDir };
}

function deployPanel(p,source,expected=app.getVersion()) {
  const stage = fs.mkdtempSync(path.join(p.bridgeDataDir,"stage-"));
  const backup = path.join(p.bridgeDataDir,"backup-" + Date.now());
  try {
    copyDirRecursive(source,stage);
    for (const rel of ["client/classic.js", "client/editorial.js", "client/language.js", "client/workspace.js", "client/workspace.css", "client/api-config.js", "client/lib/CSInterface.js", "client/styles.css","client/app.js","client/timing.js","client/graphics-engine.js","client/transitions-engine.js","client/fonts/type.css","client/index.html","CSXS/manifest.xml","host/premiere.jsx"]) {
      if (!fs.existsSync(path.join(stage,rel))) throw new Error("Incomplete package: "+rel);
    }
    if(panelVersion(stage,true)!==expected)throw Error("Wrong package ID or version");
    if(newer(panelVersion(p.extensionDest),expected))throw Error("A newer panel is already installed");
    for(const match of fs.readFileSync(path.join(stage,"client/fonts/type.css"),"utf8").matchAll(/url\("([\w.-]+\.woff2)"\)/g)){
      if(!fs.existsSync(path.join(stage,"client/fonts",match[1])))throw Error("Incomplete font set");
    }
    fs.writeFileSync(path.join(stage,"mcp-path.txt"),p.serverMjs,"utf8");
    if(app.isPackaged)fs.writeFileSync(path.join(stage,"app-exe-path.txt"),process.execPath,"utf8");
    const oldMcp = path.join(p.extensionDest, "MCP");
    if (fs.existsSync(oldMcp)) copyDirRecursive(oldMcp, path.join(stage, "MCP"));
    ensureMcpFolders(stage);
    const oldConfig = path.join(p.extensionDest,"client","api-config.js");
    const config = path.join(stage,"client","api-config.js");
    if (fs.existsSync(oldConfig) && !/:\s*"[^"]+"/.test(fs.readFileSync(config,"utf8"))) fs.copyFileSync(oldConfig,config);
    fs.mkdirSync(path.dirname(p.extensionDest),{recursive:true});
    let movedOld = false;
    if (fs.existsSync(p.extensionDest)) {
      try {
        fs.renameSync(p.extensionDest, backup);
        movedOld = true;
      } catch (e) {
        if (e && (e.code === "EPERM" || e.code === "EBUSY" || e.code === "EACCES")) {
          try {
            copyDirRecursive(stage, p.extensionDest);
            return;
          } catch (e2) {
            throw new Error("أغلق Adobe Premiere Pro وأي مجلد مفتوح داخل الإضافة ثم أعد التثبيت. (" + e2.message + ")");
          }
        }
        throw e;
      }
    }
    try { fs.renameSync(stage, p.extensionDest); }
    catch (e) {
      if (movedOld && fs.existsSync(backup)) {
        try { fs.renameSync(backup, p.extensionDest); } catch (_) {}
      }
      throw e;
    }
  } finally { fs.rmSync(stage,{recursive:true,force:true}); }
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("update-status", payload);
  }
}

function setupAutoUpdater() {
  // Differential (.blockmap) delta download: downloads ONLY changed bytes, not the entire EXE!
  autoUpdater.disableDifferentialDownload = false;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ state: "checking", message: "جاري البحث عن تحديثات جديدة على GitHub..." });
  });
  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({
      state: "available",
      version: info.version,
      message: `يتوفر إصدار جديد (v${info.version}) — جاري التحميل...`,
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
    const mbDone = ((progress.transferred || 0) / (1024 * 1024)).toFixed(1);
    const mbTot = ((progress.total || 0) / (1024 * 1024)).toFixed(1);
    sendUpdateStatus({
      state: "downloading",
      percent: pct,
      message: `جاري تحميل التحديث... ${pct}% (${mbDone} / ${mbTot} MB)`,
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
    }, 2500);
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, "mp-icon.png");
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 880,
    minHeight: 620,
    title: `MediaLab AI Studio v${app.getVersion()}`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#0b0f17",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const openUpdates = process.argv.includes("--updates");
  mainWindow.loadFile(path.join(__dirname, "index.html"), {
    hash: openUpdates ? "updates" : "",
  });

  mainWindow.on("close", (e) => {
    if (!isQuitting && (tunnelProc || mcpProc)) {
      e.preventDefault();
      mainWindow.hide();
      if (tray && process.platform === "win32" && typeof tray.displayBalloon === "function") {
        try {
          tray.displayBalloon({
            title: "MediaLab AI Studio",
            content: "MCP Tunnel ما زال يعمل في الخلفية للحفاظ على الرابط ثابتاً. اضغط على الأيقونة بجانب الساعة لإظهاره.",
          });
        } catch (_) {}
      }
    }
  });
}

function createTray() {
  if (tray) return;
  const iconPath = path.join(__dirname, "mp-icon.png");
  if (!fs.existsSync(iconPath)) return;
  try {
    tray = new Tray(iconPath);
    tray.setToolTip("MediaLab AI Studio (MCP Tunnel)");
    const showWin = () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
      mainWindow.show();
      mainWindow.focus();
    };
    const menu = Menu.buildFromTemplate([
      { label: "إظهار MediaLab AI Studio", click: showWin },
      { type: "separator" },
      { label: "إغلاق البرنامج نهائياً (Quit)", click: () => { isQuitting = true; stopTunnelProcesses(); app.quit(); } },
    ]);
    tray.setContextMenu(menu);
    tray.on("click", showWin);
    tray.on("double-click", showWin);
  } catch (_) {}
}

function stopTunnelProcesses() {
  if (tunnelProc) { try { tunnelProc.kill(); } catch (_) {} tunnelProc = null; }
  if (mcpProc) { try { mcpProc.kill(); } catch (_) {} mcpProc = null; }
  currentTunnelUrl = "";
}

function cleanupLegacyRuntimes() {
  try {
    const oldFfprobe = path.join(getPrivateRuntimeDir(), "ffmpeg", "ffprobe.exe");
    if (fs.existsSync(oldFfprobe)) fs.unlinkSync(oldFfprobe);
  } catch (_) {}
}

const gotLock = typeof app.requestSingleInstanceLock === "function" ? app.requestSingleInstanceLock() : true;
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else {
      createWindow();
    }
  });
}

app.whenReady().then(() => {
  cleanupLegacyRuntimes();
  createWindow();
  createTray();
  setupAutoUpdater();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("before-quit", () => {
  isQuitting = true;
  stopTunnelProcesses();
});
app.on("window-all-closed", () => {
  if (!isQuitting && (tunnelProc || mcpProc)) return;
  stopTunnelProcesses();
  if (process.platform !== "darwin") app.quit();
});

// ================= IPC HANDLERS =================

ipcMain.handle("get-status", async () => {
  const p = await resolveSmartTools();
  const installedVersion=panelVersion(p.extensionDest);
  const extInstalled=Boolean(installedVersion);
  const cepDebug = await checkCepDebugMode();
  return {
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    extInstalled, installedVersion,
    cepDebug,
    ffmpegSource: p.ffmpegSource,
    nodeSource: p.nodeSource,
    cloudflaredSource: p.cloudflaredSource,
    mcpSdkReady: p.mcpSdkReady,
    whisperReady: p.whisperReady,
    extensionDest: p.extensionDest,
    serverMjs: p.serverMjs,
    tunnelRunning: Boolean(tunnelProc || mcpProc),
    tunnelUrl: currentTunnelUrl,
  };
});

ipcMain.handle("download-missing-tools", async () => {
  if (process.platform !== "win32") return { ok: false, error: "التحميل التلقائي مخصص لنظام Windows." };
  const p = await resolveSmartTools();
  const missing = [];
  if (p.ffmpegSource === "missing") missing.push("ffmpeg");
  if (p.nodeSource === "missing") missing.push("node");
  if (p.cloudflaredSource === "missing") missing.push("cloudflared");

  if(!p.whisperReady||!p.mcpSdkReady)missing.push("packages");
  if(!missing.length)return {ok:true,message:"كل الأدوات جاهزة."};
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send("runtime-progress","جارٍ تنزيل الأدوات والتحقق منها...");
  const done=await new Promise(resolve=>{
    execFile("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",path.join(p.root,"scripts","download-runtimes.ps1")],{windowsHide:true,timeout:1200000,maxBuffer:8388608},(e,out,err)=>resolve({ok:!e,error:err||e?.message}));
  });
  if(!done.ok)return done;
  const state=await resolveSmartTools();
  const failed=missing.filter(k=>k==="packages"?!state.whisperReady||!state.mcpSdkReady:state[k+"Source"]==="missing");
  return failed.length?{ok:false,error:"فشل التحقق من "+failed.join(", ")}:{ok:true,installed:missing};
});

ipcMain.handle("install-extension", async () => {
  try {
    const p = await resolveSmartTools();
    if (!fs.existsSync(p.extensionSrc)) return { ok: false, error: "مجلد الإضافة extension غير موجود." };
    await enableCepDebugMode();

    deployPanel(p,p.extensionSrc);


    fs.mkdirSync(p.configOutDir, { recursive: true });
    const cfg = { mcpServers: { "medialab-premiere": { command: p.node, args: [p.serverMjs, "--stdio"] } } };
    fs.writeFileSync(path.join(p.configOutDir, "antigravity_mcp_config.json"), JSON.stringify(cfg, null, 2), "utf8");
    const ocCfg = { "$schema": "https://opencode.ai/config.json", mcp: { "medialab-premiere": { type: "local", command: [p.node, p.serverMjs, "--stdio"], enabled: true } } };
    fs.writeFileSync(path.join(p.configOutDir, "opencode_mcp_config.json"), JSON.stringify(ocCfg, null, 2), "utf8");
    return { ok: true, extensionDest: p.extensionDest };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Cleanly uninstall Extension + Private Runtimes + Launch NSIS Uninstaller for the whole app
ipcMain.handle("uninstall-all", async () => {
  const choice = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: ["إلغاء", "نعم، مسح البرنامج والإضافة بالكامل"],
    defaultId: 0,
    cancelId: 0,
    title: "تأكيد المسح الكامل",
    message: "هل تريد مسح برنامج MediaLab AI Studio وإضافة Premiere Pro وكل الأدوات التابعة له نهائياً؟",
  });
  if (choice.response !== 1) return { ok: false, cancelled: true };

  stopTunnelProcesses();
  const p = await resolveSmartTools();
  try { if (fs.existsSync(p.extensionDest)) fs.rmSync(p.extensionDest, { recursive: true, force: true }); } catch (_) {}
  try { if (fs.existsSync(p.bridgeDataDir)) fs.rmSync(p.bridgeDataDir, { recursive: true, force: true }); } catch (_) {}
  try { if (fs.existsSync(p.privateRt)) fs.rmSync(p.privateRt, { recursive: true, force: true }); } catch (_) {}

  if (app.isPackaged && process.platform === "win32") {
    const appDir = path.dirname(process.execPath);
    const uninstaller = path.join(appDir, "Uninstall MediaLab AI Studio.exe");
    if (fs.existsSync(uninstaller)) {
      spawn(uninstaller, [], { detached: true, stdio: "ignore" }).unref();
      setTimeout(() => app.quit(), 400);
      return { ok: true, launchingUninstaller: true };
    }
  }
  return { ok: true, extensionRemoved: true };
});

// Lightweight Extension-Only Patch Update (~500KB instead of full EXE — saves data!)
ipcMain.handle("quick-update-extension", async () => {
  try {
    const p = await resolveSmartTools();
    const resp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { "Accept": "application/vnd.github+json", "User-Agent": "MediaLab-AI-Studio" },
    });
    if (!resp.ok) return { ok: false, error: "تعذر الاتصال بـ GitHub Releases." };
    const rel = await resp.json();
    const latest = String(rel.tag_name || "").replace(/^v/i,"");
    if (!/^\d+\.\d+\.\d+$/.test(latest) || !newer(latest,panelVersion(p.extensionDest)||"0.0.0") || newer(app.getVersion(),latest))
      return {ok:false,error:"لا يوجد تحديث أحدث متوافق مع الإصدار الحالي."};
    const asset = (rel.assets || []).find((a) => a.name === "extension-patch.zip");
    if (!asset || !asset.browser_download_url) {
      return { ok: false, error: "ملف تحديث الإضافة extension-patch.zip غير موجود في آخر إصدار على GitHub." };
    }

    if(!asset.browser_download_url.startsWith("https://github.com/"+GITHUB_REPO+"/releases/download/")||!/^sha256:[a-f0-9]{64}$/i.test(asset.digest||""))return {ok:false,error:"تعذّر توثيق ملف التحديث."};
    const tmpZip = path.join(os.tmpdir(), `medialab_ext_patch_${Date.now()}.zip`);
    const dlResp = await fetch(asset.browser_download_url, { headers: { "User-Agent": "MediaLab-AI-Studio" } });
    if (!dlResp.ok) return { ok: false, error: "فشل تحميل ملف تحديث الإضافة." };
    const arrBuf = await dlResp.arrayBuffer();
    if("sha256:"+crypto.createHash("sha256").update(Buffer.from(arrBuf)).digest("hex")!==asset.digest.toLowerCase())return {ok:false,error:"ملف التحديث غير مطابق."};
    fs.writeFileSync(tmpZip, Buffer.from(arrBuf));
    const sizeKb = Math.round(arrBuf.byteLength / 1024);

    const unpack = fs.mkdtempSync(path.join(os.tmpdir(),"ml-patch-"));
    try {
      const extRes = await runCmd("powershell.exe", [
        "-NoProfile","-ExecutionPolicy","Bypass","-Command",
        `$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath '${tmpZip.replace(/'/g, "''")}' -DestinationPath '${unpack.replace(/'/g, "''")}' -Force`
      ]);
      if (!extRes.ok) return {ok:false,error:extRes.stderr || extRes.error};
      deployPanel(p,unpack,latest);
    } finally {
      fs.rmSync(unpack,{recursive:true,force:true});
      fs.rmSync(tmpZip,{force:true});
    }
    // Restore path pointers cleanly


    return {
      ok: true,
      tag: rel.tag_name || "latest",
      sizeKb,
      message: `✅ تم تحديث إضافة Premiere Pro إلى الإصدار ${rel.tag_name} بنجاح. أعد فتح الإضافة داخل بريمير.`,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle("copy-antigravity-config", async () => {
  const p = await resolveSmartTools();
  const cfg = { mcpServers: { "medialab-premiere": { command: p.node, args: [p.serverMjs, "--stdio"] } } };
  const text = JSON.stringify(cfg, null, 2);
  clipboard.writeText(text);
  return { ok: true, text };
});

ipcMain.handle("copy-opencode-config", async () => {
  const p = await resolveSmartTools();
  const ocCfg = {
    "$schema": "https://opencode.ai/config.json",
    mcp: {
      "medialab-premiere": {
        type: "local",
        command: [p.node, p.serverMjs, "--stdio"],
        enabled: true
      }
    }
  };
  const text = JSON.stringify(ocCfg, null, 2);
  clipboard.writeText(text);
  return { ok: true, text };
});

ipcMain.handle("test-mcp-connection", async () => {
  let bridgeOk = false;
  let mcpOk = false;
  try {
    const br = await fetch("http://127.0.0.1:47890/health");
    if (br.ok) bridgeOk = true;
  } catch (_) {}
  try {
    const mr = await fetch("http://127.0.0.1:47891/health");
    if (mr.ok) mcpOk = true;
  } catch (_) {}
  return { ok: true, bridgeOk, mcpOk };
});

async function resolveActiveProjectMcpDir(p) {
  try {
    const tokenFile = path.join(p.bridgeDataDir, "bridge.token");
    const token = fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, "utf8").trim() : "";
    const resp = await fetch("http://127.0.0.1:47890/api/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-medialab-token": token },
      body: JSON.stringify({ action: "get_timeline_info", params: {} }),
      signal: AbortSignal.timeout(1500)
    });
    if (resp.ok) {
      const json = await resp.json();
      const projDir = json?.data?.projectDir || json?.projectDir || "";
      if (projDir && fs.existsSync(projDir)) {
        return ensureMcpFolders(path.join(String(projDir).trim(), "MediaLab AI Studio")).mcpRoot;
      }
    }
  } catch (_) {}
  return ensureMcpFolders(p.extensionDest).mcpRoot;
}

ipcMain.handle("open-folder", async (_evt, kind) => {
  const p = await resolveSmartTools();
  let target = p.extensionDest;
  if (kind === "config") { target = p.configOutDir; fs.mkdirSync(target, { recursive: true }); }
  if (kind === "mcp") { target = await resolveActiveProjectMcpDir(p); }
  await shell.openPath(target);
  return { ok: true, target };
});

// ================= AUTO-UPDATER IPC =================

ipcMain.handle("check-updates", async () => {
  if (!app.isPackaged) {
    sendUpdateStatus({ state: "up-to-date", message: "فحص التحديثات يعمل في نسخة الـ EXE المثبتة من GitHub Releases." });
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

// ================= MOBILE GEMINI MCP TUNNEL =================

async function ensureNgrokBinary(sendLog) {
  const sysNgrok = await findInSystemPath("ngrok.exe");
  if (sysNgrok) return sysNgrok;
  const ngrokDir = path.join(getPrivateRuntimeDir(), "ngrok");
  const privNgrok = path.join(ngrokDir, "ngrok.exe");
  if (fs.existsSync(privNgrok)) return privNgrok;
  fs.mkdirSync(ngrokDir, { recursive: true });
  const zipPath = path.join(os.tmpdir(), `medialab_ngrok_${Date.now()}.zip`);
  sendLog("[INFO] جاري تحميل أداة ngrok تلقائياً (مرة واحدة فقط)...");
  const dlUrl = "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip";
  const resp = await fetch(dlUrl, { redirect: "follow", signal: AbortSignal.timeout(60000) });
  if (!resp.ok) throw new Error(`تعذر تحميل ngrok (HTTP ${resp.status})`);
  const buf = Buffer.from(await resp.arrayBuffer());
  fs.writeFileSync(zipPath, buf);
  try {
    await new Promise((ok, fail) => {
      execFile("powershell.exe", [
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
        `$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${ngrokDir.replace(/'/g, "''")}' -Force`
      ], { windowsHide: true }, (err) => err ? fail(err) : ok());
    });
  } finally {
    try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) {}
  }
  if (!fs.existsSync(privNgrok)) throw new Error("لم يتم العثور على ngrok.exe بعد فك الضغط.");
  sendLog("[INFO] ✅ تم تحميل وتجهيز ngrok بنجاح!");
  return privNgrok;
}

ipcMain.handle("tunnel-start", async () => {
  stopTunnelProcesses();
  const p = await resolveSmartTools();
  const sendLog = (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-log", msg);
  };

  const mcpCfg = loadMcpConfig();
  const isNgrok = mcpCfg.provider === "ngrok";
  if (p.nodeSource === "missing" || (!isNgrok && p.cloudflaredSource === "missing")) {
    sendLog("[ERROR] يرجى تحميل الأدوات الناقصة (Node.js / Cloudflared) من تبويب التثبيت أولاً.");
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
    return { ok: false };
  }
  if (isNgrok && !mcpCfg.ngrokAuthToken) {
    sendLog("[ERROR] أدخل ngrok Authtoken من dashboard.ngrok.com ثم اضغط حفظ أولاً.");
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
    return { ok: false };
  }
  currentTunnelToken = mcpCfg.token;
  sendLog(`[INFO] تشغيل سيرفر MCP المحلي على المنفذ 47891 (توكن ثابت محفوظ)...`);
  mcpProc = spawn(p.node, [p.serverMjs, "--http", "--port", "47891"], {
    cwd: p.mcpDir, windowsHide: true, env: { ...process.env, MEDIALAB_TOKEN: currentTunnelToken },
  });

  mcpProc.stdout.on("data", (d) => sendLog(d.toString("utf8").trim()));
  mcpProc.stderr.on("data", (d) => sendLog(d.toString("utf8").trim()));
  mcpProc.on("error", (e) => sendLog(`[ERROR] Node.js: ${e.message}`));

  const child = mcpProc;
  let ready = false;
  child.once("close", () => {
    if (mcpProc === child) {
      stopTunnelProcesses();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
    }
  });
  for (let i=0;i<30 && mcpProc===child;i++) {
    await new Promise(r=>setTimeout(r,250));
    try {
      const health = await fetch("http://127.0.0.1:47891/health",{signal:AbortSignal.timeout(1200)});
      if ((await health.json()).service === "MediaLab Premiere MCP") { ready=true; break; }
    } catch (_) {}
  }
  if (!ready || mcpProc!==child) {
    if (mcpProc===child) stopTunnelProcesses();
    sendLog("[ERROR] تعذر بدء خادم MCP المحلي.");
    return {ok:false};
  }

  if (isNgrok) {
    let ngrokBin = "";
    try {
      ngrokBin = await ensureNgrokBinary(sendLog);
    } catch (e) {
      stopTunnelProcesses();
      sendLog(`[ERROR] ngrok: ${e.message}`);
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
      return { ok: false };
    }
    const ngArgs = ["http", "127.0.0.1:47891", "--authtoken", mcpCfg.ngrokAuthToken, "--log", "stdout", "--log-format", "logfmt"];
    if (mcpCfg.ngrokDomain) {
      ngArgs.push("--domain", mcpCfg.ngrokDomain);
      sendLog(`[INFO] تشغيل ngrok على الدومين الثابت (${mcpCfg.ngrokDomain}) — صفر انتظار DNS...`);
    } else {
      sendLog(`[INFO] جاري تشغيل ngrok Tunnel الآمن...`);
    }
    tunnelProc = spawn(ngrokBin, ngArgs, { windowsHide: true });
    let emittedUrl = false;
    const emitNgrokUrl = (base) => {
      if (emittedUrl) return;
      emittedUrl = true;
      currentTunnelUrl = `${String(base).replace(/\/+$/, "")}/mcp?token=${currentTunnelToken}`;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("tunnel-url", currentTunnelUrl);
      }
    };
    if (mcpCfg.ngrokDomain) {
      emitNgrokUrl(`https://${mcpCfg.ngrokDomain}`);
    }
    const handleNgOutput = (chunk) => {
      const text = chunk.toString("utf8");
      const safeText = text.replace(mcpCfg.ngrokAuthToken, "***");
      if (safeText.trim()) sendLog(safeText.trim());
      if (!emittedUrl) {
        const m = text.match(/url=(https:\/\/[a-z0-9.-]+\.ngrok[^\s"]+)/i);
        if (m) emitNgrokUrl(m[1]);
      }
    };
    tunnelProc.stdout.on("data", handleNgOutput);
    tunnelProc.stderr.on("data", handleNgOutput);
    tunnelProc.on("error", (e) => sendLog(`[ERROR] ngrok: ${e.message}`));
    // Fallback: poll ngrok local API (127.0.0.1:4040) for dynamic URL if stdout didn't emit yet
    if (!emittedUrl) {
      const ngChild = tunnelProc;
      (async () => {
        for (let k = 0; k < 20 && !emittedUrl && tunnelProc === ngChild; k++) {
          await new Promise((r) => setTimeout(r, 400));
          try {
            const tr = await fetch("http://127.0.0.1:4040/api/tunnels", { signal: AbortSignal.timeout(1000) });
            const tj = await tr.json();
            const found = (tj.tunnels || []).find((t) => t.public_url && /^https:\/\//i.test(t.public_url));
            if (found) { emitNgrokUrl(found.public_url); break; }
          } catch (_) {}
        }
      })();
    }
  } else {
    const isRealCustom = Boolean(mcpCfg.cfTunnelToken && /^https?:\/\//i.test(mcpCfg.cfCustomUrl) && !/trycloudflare\.com/i.test(mcpCfg.cfCustomUrl));
    if (isRealCustom) {
      sendLog(`[INFO] تشغيل Cloudflare Named Tunnel الدائم (${mcpCfg.cfCustomUrl})...`);
      tunnelProc = spawn(p.cloudflared, ["tunnel", "--no-autoupdate", "run", "--token", mcpCfg.cfTunnelToken], { windowsHide: true });
      currentTunnelUrl = `${mcpCfg.cfCustomUrl}/mcp?token=${currentTunnelToken}`;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("tunnel-url", currentTunnelUrl);
      }
    } else {
      if (mcpCfg.cfCustomUrl && /trycloudflare\.com/i.test(mcpCfg.cfCustomUrl)) {
        sendLog("[WARN] تم تجاهل رابط trycloudflare.com المؤقت في خانة الرابط الدائم وتشغيل نفق سريع تلقائياً.");
      }
      sendLog(`[INFO] جاري إنشاء رابط Cloudflare Tunnel الآمن (إغلاق النافذة يبقيه يعمل في الخلفية بجانب الساعة)...`);
      tunnelProc = spawn(p.cloudflared, ["tunnel", "--url", "http://127.0.0.1:47891"], { windowsHide: true });
    }

    const handleCfOutput = (chunk) => {
      const text = chunk.toString("utf8");
      sendLog(text.trim());
      if (!isRealCustom) {
        const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (m && mainWindow && !mainWindow.isDestroyed()) {
          currentTunnelUrl = `${m[0]}/mcp?token=${currentTunnelToken}`;
          mainWindow.webContents.send("tunnel-url", currentTunnelUrl);
        }
      }
    };

    tunnelProc.stdout.on("data", handleCfOutput);
    tunnelProc.stderr.on("data", handleCfOutput);
    tunnelProc.on("error", (e) => sendLog(`[ERROR] Cloudflared: ${e.message}`));
  }
  const tunnel = tunnelProc;
  tunnelProc.on("close", () => {
    if (tunnel !== tunnelProc) return;
    stopTunnelProcesses();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("tunnel-stopped");
  });

  return { ok: true, token: currentTunnelToken };
});

ipcMain.handle("tunnel-stop", async () => {
  stopTunnelProcesses();
  return { ok: true };
});

ipcMain.handle("get-tunnel-config", async () => {
  return loadMcpConfig();
});

ipcMain.handle("save-tunnel-config", async (_evt, cfg) => {
  try {
    const saved = saveMcpConfig(cfg || {});
    return { ok: true, config: saved };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
