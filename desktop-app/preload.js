const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mediaLabAPI", {
  getStatus: () => ipcRenderer.invoke("get-status"),
  downloadMissingTools: () => ipcRenderer.invoke("download-missing-tools"),
  onRuntimeProgress: (cb) => ipcRenderer.on("runtime-progress", (_e, msg) => cb(msg)),

  installExtension: () => ipcRenderer.invoke("install-extension"),
  saveGeminiKey: (key) => ipcRenderer.invoke("save-gemini-key", key),
  copyAntigravityConfig: () => ipcRenderer.invoke("copy-antigravity-config"),
  openFolder: (kind) => ipcRenderer.invoke("open-folder", kind),

  // Auto-Updater
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  installUpdateNow: () => ipcRenderer.invoke("install-update-now"),
  onUpdateStatus: (cb) => ipcRenderer.on("update-status", (_e, payload) => cb(payload)),

  // Transitions Studio
  exportTransitionStart: (opts) => ipcRenderer.invoke("transition-export-start", opts),
  exportTransitionFrame: (jobId, frame) => ipcRenderer.invoke("transition-export-frame", { jobId, frame }),
  exportTransitionFinish: (jobId) => ipcRenderer.invoke("transition-export-finish", { jobId }),

  // Mobile MCP Tunnel
  startTunnel: () => ipcRenderer.invoke("tunnel-start"),
  stopTunnel: () => ipcRenderer.invoke("tunnel-stop"),
  onTunnelLog: (cb) => ipcRenderer.on("tunnel-log", (_e, msg) => cb(msg)),
  onTunnelUrl: (cb) => ipcRenderer.on("tunnel-url", (_e, url) => cb(url)),
  onTunnelStopped: (cb) => ipcRenderer.on("tunnel-stopped", () => cb()),
});
