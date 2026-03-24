"use strict";
const electron = require("electron");
const path = require("path");
const fs = require("fs");
function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: "Module" } });
  if (e) {
    for (const k in e) {
      if (k !== "default") {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return Object.freeze(n);
}
const path__namespace = /* @__PURE__ */ _interopNamespaceDefault(path);
const fs__namespace = /* @__PURE__ */ _interopNamespaceDefault(fs);
const LOG_FILE = path__namespace.join(electron.app.getPath("userData"), "debug.log");
function log(msg) {
  const line = `[${(/* @__PURE__ */ new Date()).toISOString()}] ${msg}
`;
  process.stdout.write(line);
  try {
    fs__namespace.appendFileSync(LOG_FILE, line);
  } catch {
  }
}
try {
  if (fs__namespace.existsSync(LOG_FILE)) {
    const lines = fs__namespace.readFileSync(LOG_FILE, "utf8").split("\n");
    if (lines.length > 500) fs__namespace.writeFileSync(LOG_FILE, lines.slice(-500).join("\n"));
  }
} catch {
}
log("=== App starting ===");
log(`Electron: ${process.versions.electron}`);
log(`Node: ${process.versions.node}`);
log(`Platform: ${process.platform}`);
log(`Log file: ${LOG_FILE}`);
let win = null;
function createWindow() {
  log("Creating window...");
  win = new electron.BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 680,
    frame: false,
    backgroundColor: "#0C0C0F",
    // matches --c-base, prevents white flash
    show: true,
    // show immediately — no black screen
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false
      // allow localhost:7433 API calls
    }
  });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    log(`ERROR: Page failed to load — code=${code} desc=${desc} url=${url}`);
    setTimeout(() => {
      log("Retrying load...");
      loadRenderer();
    }, 1e3);
  });
  win.webContents.on("console-message", (_e, level, msg, line, src) => {
    if (level >= 2) log(`RENDERER [L${level}] ${msg} (${src}:${line})`);
  });
  win.webContents.on("crashed", () => log("ERROR: Renderer crashed"));
  win.webContents.on("unresponsive", () => log("WARN: Renderer unresponsive"));
  win.webContents.on("responsive", () => log("INFO: Renderer responsive again"));
  win.on("maximize", () => win?.webContents.send("window-maximized", true));
  win.on("unmaximize", () => win?.webContents.send("window-maximized", false));
  loadRenderer();
  log("Window created");
}
function loadRenderer() {
  if (!win) return;
  const url = process.env["ELECTRON_RENDERER_URL"];
  if (url) {
    log(`Loading dev URL: ${url}`);
    win.loadURL(url);
  } else {
    const file = path.join(__dirname, "../renderer/index.html");
    log(`Loading file: ${file}`);
    win.loadFile(file);
  }
}
electron.ipcMain.on("window-minimize", () => {
  log("IPC: minimize");
  win?.minimize();
});
electron.ipcMain.on("window-maximize", () => {
  log("IPC: maximize");
  win?.isMaximized() ? win.restore() : win?.maximize();
});
electron.ipcMain.on("window-close", () => {
  log("IPC: close");
  win?.close();
});
electron.ipcMain.handle("window-is-maximized", () => win?.isMaximized() ?? false);
electron.ipcMain.handle("pick-folder", async () => {
  if (!win) return null;
  const result = await electron.dialog.showOpenDialog(win, {
    properties: ["openDirectory", "createDirectory"],
    title: "Choose Save Folder",
  });
  return result.canceled ? null : result.filePaths[0] ?? null;
});
electron.ipcMain.on("shell-open-external", (_e, url) => {
  log(`IPC: open-external ${url}`);
  electron.shell.openExternal(url);
});
electron.ipcMain.on("shell-show-item", (_e, p) => electron.shell.showItemInFolder(p));
electron.ipcMain.handle("get-log-path", () => LOG_FILE);
electron.app.whenReady().then(() => {
  log("App ready");
  createWindow();
});
electron.app.on("window-all-closed", () => {
  log("All windows closed");
  if (process.platform !== "darwin") electron.app.quit();
});
electron.app.on("before-quit", () => log("=== App quitting ==="));
process.on("uncaughtException", (e) => log(`UNCAUGHT: ${e.stack || e.message}`));
