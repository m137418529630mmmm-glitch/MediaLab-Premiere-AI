const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mediaLabAPI", {
  getStatus: () => ipcRenderer.invoke("get-status"),
  downloadMissingTools: () => ipcRenderer.invoke("download-missing-tools"),
  onRuntimeProgress: (cb) => ipcRenderer.on("runtime-progress", (_e, msg) => cb(msg)),

  installExtension: () => ipcRenderer.invoke("install-extension"),
  uninstallAll: () => ipcRenderer.invoke("uninstall-all"),
  copyAntigravityConfig: () => ipcRenderer.invoke("copy-antigravity-config"),
  copyOpencodeConfig: () => ipcRenderer.invoke("copy-opencode-config"),
  testMcpConnection: () => ipcRenderer.invoke("test-mcp-connection"),
  openFolder: (kind) => ipcRenderer.invoke("open-folder", kind),

  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  quickUpdateExtension: () => ipcRenderer.invoke("quick-update-extension"),
  installUpdateNow: () => ipcRenderer.invoke("install-update-now"),
  onUpdateStatus: (cb) => ipcRenderer.on("update-status", (_e, payload) => cb(payload)),

  startTunnel: () => ipcRenderer.invoke("tunnel-start"),
  stopTunnel: () => ipcRenderer.invoke("tunnel-stop"),
  getTunnelConfig: () => ipcRenderer.invoke("get-tunnel-config"),
  saveTunnelConfig: (cfg) => ipcRenderer.invoke("save-tunnel-config", cfg),
  onTunnelLog: (cb) => ipcRenderer.on("tunnel-log", (_e, msg) => cb(msg)),
  onTunnelUrl: (cb) => ipcRenderer.on("tunnel-url", (_e, url) => cb(url)),
  onTunnelStopped: (cb) => ipcRenderer.on("tunnel-stopped", () => cb()),
});
