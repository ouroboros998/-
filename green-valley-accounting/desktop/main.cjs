// برنامج سطح المكتب: يشغّل الخادم داخل البرنامج نفسه ويعرض الواجهة في نافذة خاصة، بلا متصفح وبلا إنترنت.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let win = null;

async function start() {
  // ملف البيانات في «المستندات\GreenValley» ليسهل نسخه احتياطياً
  const dataDir = process.env.GV_DATA_DIR || path.join(app.getPath('documents'), 'GreenValley');
  fs.mkdirSync(dataDir, { recursive: true });
  process.env.GV_DB = process.env.GV_DB || path.join(dataDir, 'green-valley.db');
  process.env.GV_CLIENT_DIST = path.join(__dirname, 'app', 'client');
  process.env.GV_HOST = '127.0.0.1'; // لا يُفتح للشبكة
  process.env.PORT = '0';            // منفذ متاح تلقائياً

  const server = await import(pathToFileURL(path.join(__dirname, 'app', 'server.mjs')).href);
  const port = await server.ready;

  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    title: 'الوادي الأخضر',
    backgroundColor: '#f6f7f5',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.maximize();
  win.once('ready-to-show', () => win.show());

  // لا تنقّل خارج البرنامج
  const local = `http://127.0.0.1:${port}`;
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(local)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F5') win.reload();
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });

  await win.loadURL(local);
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(start).catch((err) => {
  dialog.showErrorBox('تعذّر تشغيل البرنامج', String(err && err.stack || err));
  app.quit();
});
