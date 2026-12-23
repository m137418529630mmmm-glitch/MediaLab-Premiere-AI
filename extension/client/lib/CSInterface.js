/**
 * Minimal Adobe CEP CSInterface bridge for Premiere Pro 2024
 */
function CSInterface() {
  this.hostEnvironment = null;
  try {
    if (window.__adobe_cep__) {
      this.hostEnvironment = JSON.parse(window.__adobe_cep__.getHostEnvironment());
    }
  } catch (e) {
    this.hostEnvironment = null;
  }
}

CSInterface.prototype.evalScript = function (script, callback) {
  if (!callback) callback = function () {};
  if (window.__adobe_cep__) {
    window.__adobe_cep__.evalScript(script, callback);
  } else {
    callback(JSON.stringify({ ok: false, error: "Not running inside Adobe Premiere Pro CEP environment." }));
  }
};

CSInterface.prototype.getSystemPath = function (pathType) {
  if (!window.__adobe_cep__) return "";
  var p = decodeURI(window.__adobe_cep__.getSystemPath(pathType));
  if (navigator.platform.indexOf("Win") > -1 && p.indexOf("file:///") === 0) {
    p = p.replace("file:///", "");
  } else if (p.indexOf("file://") === 0) {
    p = p.replace("file://", "");
  }
  return p;
};

CSInterface.prototype.addEventListener = function (type, listener, obj) {
  if (window.__adobe_cep__) {
    window.__adobe_cep__.addEventListener(type, listener, obj);
  }
};

CSInterface.prototype.openURLInDefaultBrowser = function (url) {
  if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) {
    window.cep.util.openURLInDefaultBrowser(url);
  } else {
    window.open(url, "_blank");
  }
};

var SystemPath = {
  USER_DATA: "userData",
  COMMON_FILES: "commonFiles",
  MY_DOCUMENTS: "myDocuments",
  EXTENSION: "extension",
  HOST_APPLICATION: "hostApplication"
};
