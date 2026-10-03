const { app, BrowserWindow, globalShortcut, Tray, Menu, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow = null;
let tray = null;
let serverProcess = null;
let isSessionRecording = false;
const SERVER_PORT = 38400;

async function isServerRunning() {
  try {
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/games/supported`);
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function startServer() {
  const alreadyRunning = await isServerRunning();
  if (alreadyRunning) {
    console.log('[Electron] Server already running on port', SERVER_PORT);
    return;
  }

  const isPackaged = app.isPackaged;
  let serverScript;
  let serverCwd;

  if (isPackaged) {
    const bundledPath = path.join(process.resourcesPath, 'server', 'dist', 'server.bundle.cjs');
    serverScript = fs.existsSync(bundledPath) 
      ? bundledPath 
      : path.join(process.resourcesPath, 'server', 'src', 'index.js');
    serverCwd = path.join(process.resourcesPath, 'server');
  } else {
    const bundledPath = path.join(__dirname, '../server/dist/server.bundle.cjs');
    serverScript = fs.existsSync(bundledPath)
      ? bundledPath
      : path.join(__dirname, '../server/src/index.js');
    serverCwd = path.join(__dirname, '../server');
  }

  // Find node binary
  let nodeBin = 'node';
  const bundledNode = path.join(__dirname, '../bin/node.exe');
  const packagedNode = path.join(process.resourcesPath, 'bin', 'node.exe');

  if (fs.existsSync(packagedNode)) {
    nodeBin = packagedNode;
  } else if (fs.existsSync(bundledNode)) {
    nodeBin = bundledNode;
  }

  console.log(`[Electron] Starting backend server: ${nodeBin} "${serverScript}"`);

  // Ensure bin/ is in child process PATH so ffmpeg is always found
  const binDir = isPackaged 
    ? path.join(process.resourcesPath, 'bin')
    : path.join(__dirname, '../bin');

  const env = { 
    ...process.env, 
    PORT: String(SERVER_PORT),
    PATH: `${binDir};${process.env.PATH}`
  };

  const logDir = path.join(isPackaged ? (process.env.APPDATA || process.resourcesPath) : path.join(__dirname, '..'), 'AxTCapture_logs');
  try { if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true }); } catch (e) {}
  const logFile = path.join(logDir, 'server.log');
  let logStream = null;
  try { logStream = fs.createWriteStream(logFile, { flags: 'a' }); } catch (e) {}

  serverProcess = spawn(nodeBin, [serverScript], {
    cwd: serverCwd,
    stdio: logStream ? ['ignore', 'pipe', 'pipe'] : 'ignore',
    env
  });

  if (logStream && serverProcess.stdout) {
    serverProcess.stdout.pipe(logStream);
    serverProcess.stderr.pipe(logStream);
  }

  serverProcess.on('error', (err) => {
    console.error('[Electron] Server spawn error:', err);
  });
}

async function waitForServer(maxRetries = 40) {
  for (let i = 0; i < maxRetries; i++) {
    if (await isServerRunning()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: 'AxTCapture — Zero-FPS Esports Studio',
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    },
    show: false
  });

  // Remove top menu bar completely for clean Windows desktop app aesthetic
  Menu.setApplicationMenu(null);

  mainWindow.loadURL(`http://localhost:${SERVER_PORT}`);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Prevent navigation outside app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Minimize to tray on close instead of exiting
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (Notification.isSupported()) {
        new Notification({
          title: 'AxTCapture Arka Planda Aktif',
          body: 'Oyunlarınız otomatik algılanmaya ve F7/F8 tuşları dinlenmeye devam ediyor.',
          silent: true,
          icon: iconPath
        }).show();
      }
    }
    return false;
  });
}

function registerGlobalHotkeys() {
  // F7: Instant Screenshot in ANY game
  globalShortcut.register('F7', async () => {
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/screenshots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data.screenshot) {
        showNotification('📸 Ekran Görüntüsü Alındı!', `${data.screenshot.game} - ${data.screenshot.resolution}`);
      }
    } catch (e) {
      console.warn('[GlobalShortcut] F7 error:', e.message);
    }
  });

  // F8: Instant Replay 30s in ANY game
  globalShortcut.register('F8', async () => {
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/trigger-clip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration: 30 })
      });
      const data = await res.json();
      if (data.clip) {
        showNotification('⚡ Klip Kaydedildi! (30s)', `${data.clip.title}\nSıfır FPS kaybı ile diske yazıldı.`);
      }
    } catch (e) {
      console.warn('[GlobalShortcut] F8 error:', e.message);
    }
  });

  // Alt+F8: Extended 60s Replay
  globalShortcut.register('Alt+F8', async () => {
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/trigger-clip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration: 60, title: 'Uzun Klip (60s)' })
      });
      const data = await res.json();
      if (data.clip) {
        showNotification('⚡ Uzun Klip Kaydedildi! (60s)', data.clip.title);
      }
    } catch (e) {
      console.warn('[GlobalShortcut] Alt+F8 error:', e.message);
    }
  });

  // F9: Full Session Recording Start/Stop
  globalShortcut.register('F9', async () => {
    try {
      if (isSessionRecording) {
        const res = await fetch(`http://localhost:${SERVER_PORT}/api/session/stop`, { method: 'POST' });
        const data = await res.json();
        isSessionRecording = false;
        showNotification('✓ Tam Oturum Kaydedildi', `${data.session?.duration || 0} saniyelik oturum.`);
      } else {
        await fetch(`http://localhost:${SERVER_PORT}/api/session/start`, { method: 'POST' });
        isSessionRecording = true;
        showNotification('🔴 Tam Oturum Kaydı Başladı', 'Oyununuz arka planda kaydediliyor (Durdurmak için F9)');
      }
    } catch (e) {
      console.warn('[GlobalShortcut] F9 error:', e.message);
    }
  });

  // F10: Drop Bookmark during session
  globalShortcut.register('F10', async () => {
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/session/bookmark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Önemli An' })
      });
      const data = await res.json();
      if (data.bookmark) {
        showNotification('📌 Bookmark Bırakıldı!', data.bookmark.label);
      }
    } catch (e) {
      console.warn('[GlobalShortcut] F10 error:', e.message);
    }
  });
}

function showNotification(title, body) {
  if (Notification.isSupported()) {
    const notif = new Notification({
      title,
      body,
      silent: false,
      icon: path.join(__dirname, 'icon.png')
    });
    notif.on('click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notif.show();
  }
}

function setupTray() {
  const iconPath = path.join(__dirname, 'icon.png');
  tray = new Tray(iconPath);
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'AxTCapture Stüdyoyu Aç',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Klipler Klasörünü Aç',
      click: () => {
        const clipsPath = path.join(__dirname, '../data/clips');
        if (!fs.existsSync(clipsPath)) fs.mkdirSync(clipsPath, { recursive: true });
        shell.openPath(clipsPath);
      }
    },
    {
      label: 'Ekran Görüntülerini Aç',
      click: () => {
        const screensPath = path.join(__dirname, '../data/screenshots');
        if (!fs.existsSync(screensPath)) fs.mkdirSync(screensPath, { recursive: true });
        shell.openPath(screensPath);
      }
    },
    { type: 'separator' },
    {
      label: 'Çıkış Yap',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip('AxTCapture Pro Esports Studio — Tüm Oyunlarda Aktif (F7/F8/F9)');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// Single instance lock - prevent duplicate desktop instances
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await startServer();
    await waitForServer();
    createWindow();
    registerGlobalHotkeys();
    setupTray();
  });
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (serverProcess) {
    try {
      serverProcess.kill();
    } catch (e) {}
  }
});

app.on('window-all-closed', () => {
  // Stay running in Windows notification tray
});
