'use strict';
const { app, BrowserWindow, Menu, shell, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { startServer } = require('./server');
const updater = require('./updater');
const UPDATE_KEY = require('crypto').randomBytes(18).toString('hex');

// Vaste poorten: zo blijven login, favorieten en instellingen bewaard tussen sessies.
const PORTS = [47863, 47864, 47865, 47866, 47867];

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('nl.iptvspeler.app');
// Zelfde opslagmap als de vorige versies (IPTV-speler), zodat login, favorieten en voortgang blijven bestaan.
app.setPath('userData', path.join(app.getPath('appData'), 'IPTV-speler'));

let win = null;
let baseUrl = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(createWindow).catch(err => {
    const { dialog } = require('electron');
    dialog.showErrorBox('IBStv', 'IBStv kon niet starten.\n\n' + err.message);
    app.quit();
  });
}

function ffmpegPath() {
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  if (app.isPackaged) return path.join(process.resourcesPath, name);
  const dev = path.join(__dirname, '..', 'bin', name);
  if (fs.existsSync(dev)) return dev;
  const found = (process.env.PATH || '').split(path.delimiter).map(d => path.join(d, name)).find(p => fs.existsSync(p));
  return found || dev;
}

function boundsFile() { return path.join(app.getPath('userData'), 'venster.json'); }

function loadBounds() {
  const def = { width: 1400, height: 860 };
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    const area = screen.getDisplayMatching(b).workArea;
    const visible = b.x < area.x + area.width - 100 && b.x + b.width > area.x + 100 &&
                    b.y < area.y + area.height - 100 && b.y + b.height > area.y;
    return visible ? b : { width: b.width || def.width, height: b.height || def.height, maximized: b.maximized };
  } catch (e) {
    return def;
  }
}

function saveBounds() {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(boundsFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch (e) { /* niet erg */ }
}

async function createWindow() {
  const port = await startServer({ root: __dirname, ffmpeg: ffmpegPath(), ports: PORTS, update: {
    key: UPDATE_KEY,
    check: () => updater.check(app.getVersion()),
    download: updater.download, status: updater.status, cancel: updater.cancel,
    apply: () => updater.apply(() => app.quit())
  } });
  baseUrl = `http://127.0.0.1:${port}/`;
  const b = loadBounds();

  nativeTheme.themeSource = 'dark'; // donkere titelbalk in Windows
  if (process.platform === 'darwin') {
    // Mac: gewone menubalk, zodat Cmd+Q, kopiëren/plakken en volledig scherm werken
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu', label: 'IBStv' },
      { role: 'editMenu', label: 'Wijzig' },
      { label: 'Weergave', submenu: [
        { role: 'reload', label: 'Opnieuw laden' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Volledig scherm' }
      ] },
      { role: 'windowMenu', label: 'Venster' }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    minWidth: 960, minHeight: 600,
    title: 'IBStv',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#05070F',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      enableBlinkFeatures: 'AudioVideoTracks'
    }
  });
  // Versie meegeven aan de speler (voor Over IBStv en updates)
  win.webContents.setUserAgent(win.webContents.getUserAgent() + (process.platform === 'darwin' ? ' IBStvMac/' : ' IBStvPC/') + app.getVersion());
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', saveBounds);
  win.on('page-title-updated', e => e.preventDefault());

  // Links naar buiten openen in de gewone browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(baseUrl)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  // F11 = volledig scherm, F5 = opnieuw laden.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.key === 'F5') { win.webContents.reload(); e.preventDefault(); }
  });

  await win.loadURL(baseUrl + '?ibsk=' + UPDATE_KEY);
}

app.on('window-all-closed', () => app.quit());
