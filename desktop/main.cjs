const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { autoUpdater } = require('electron-updater');

const APP_SCHEME = 'app';
const APP_HOST = 'localhost';
const APP_URL = `${APP_SCHEME}://${APP_HOST}/`;

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let lastUpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  message: 'Ready to check for updates.',
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function resolveDistDir() {
  const packagedDist = path.join(__dirname, 'dist');
  if (fs.existsSync(packagedDist)) {
    return packagedDist;
  }
  return path.join(__dirname, '..', 'dist');
}

function sendUpdateStatus(payload) {
  lastUpdateStatus = {
    ...payload,
    currentVersion: app.getVersion(),
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:update-status', lastUpdateStatus);
  }
}

function isPlaceholderPublishConfig() {
  if (!app.isPackaged) {
    return false;
  }
  try {
    const updateConfigPath = path.join(process.resourcesPath, 'app-update.yml');
    if (!fs.existsSync(updateConfigPath)) {
      return true;
    }
    const content = fs.readFileSync(updateConfigPath, 'utf8');
    return content.includes('YOUR_GITHUB_USERNAME');
  } catch {
    return false;
  }
}

function configureAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({
      state: 'checking',
      message: 'Checking for updates...',
    });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      state: 'available',
      availableVersion: info?.version || '',
      releaseNotes:
        typeof info?.releaseNotes === 'string' ? info.releaseNotes : undefined,
      message: `Version ${info?.version || 'new'} is available to download.`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({
      state: 'not-available',
      message: `You are running the latest version (v${app.getVersion()}).`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)));
    sendUpdateStatus({
      state: 'downloading',
      percent,
      transferredBytes: progress?.transferred || 0,
      totalBytes: progress?.total || 0,
      message: `Downloading update... ${percent}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({
      state: 'downloaded',
      availableVersion: info?.version || '',
      percent: 100,
      message: `Update v${info?.version || ''} downloaded and ready to install.`,
    });
  });

  autoUpdater.on('error', (err) => {
    const rawMsg = err instanceof Error ? err.message : String(err || 'Update check failed');
    const friendly =
      rawMsg.includes('ERR_NAME_NOT_RESOLVED') || rawMsg.includes('ENOTFOUND')
        ? 'No internet connection or update host unreachable.'
        : rawMsg.includes('404')
        ? 'No published update release was found yet on the configured repository.'
        : rawMsg;

    sendUpdateStatus({
      state: 'error',
      message: friendly,
    });
  });
}

async function runCheckForUpdates() {
  if (!app.isPackaged) {
    const status = {
      state: 'dev-mode',
      message: 'Auto-updates run in the installed Windows (.exe) build.',
    };
    sendUpdateStatus(status);
    return { ...status, currentVersion: app.getVersion() };
  }

  if (isPlaceholderPublishConfig()) {
    const status = {
      state: 'not-configured',
      message:
        'Update repository is not configured yet. Set your GitHub owner/repo in desktop/electron-builder.yml or build via GitHub Actions.',
    };
    sendUpdateStatus(status);
    return { ...status, currentVersion: app.getVersion() };
  }

  try {
    await autoUpdater.checkForUpdates();
    return lastUpdateStatus;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to check for updates.';
    sendUpdateStatus({ state: 'error', message: msg });
    return lastUpdateStatus;
  }
}

function buildFiltersForFilename(filename) {
  const ext = path.extname(filename).replace('.', '').toLowerCase();
  if (ext === 'xlsx') {
    return [
      { name: 'Excel Workbook (*.xlsx)', extensions: ['xlsx'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  if (ext === 'pdf') {
    return [
      { name: 'PDF Document (*.pdf)', extensions: ['pdf'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  if (ext === 'docx') {
    return [
      { name: 'Word Document (*.docx)', extensions: ['docx'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') {
    return [
      { name: 'Image File', extensions: [ext] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  if (ext === 'csv') {
    return [
      { name: 'CSV Spreadsheet (*.csv)', extensions: ['csv'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  if (ext === 'json') {
    return [
      { name: 'JSON Backup (*.json)', extensions: ['json'] },
      { name: 'All Files', extensions: ['*'] },
    ];
  }
  return [{ name: 'All Files', extensions: ['*'] }];
}

function createApplicationMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Updates...',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('desktop:open-updates-modal');
            }
            void runCheckForUpdates();
          },
        },
        { type: 'separator' },
        {
          label: `Version v${app.getVersion()}`,
          enabled: false,
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createMainWindow() {
  const iconCandidate = path.join(__dirname, '..', 'public', 'pwa-512x512.png');
  const packagedIcon = path.join(__dirname, 'dist', 'pwa-512x512.png');
  const windowIcon = fs.existsSync(packagedIcon)
    ? packagedIcon
    : fs.existsSync(iconCandidate)
    ? iconCandidate
    : undefined;

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'Geotechnical Installation Tool',
    backgroundColor: '#f8fafc',
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_START_URL;
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const isInternal =
      targetUrl.startsWith(APP_URL) ||
      targetUrl.startsWith('http://localhost:3000') ||
      (devUrl && targetUrl.startsWith(devUrl));
    if (!isInternal && (targetUrl.startsWith('https://') || targetUrl.startsWith('http://'))) {
      event.preventDefault();
      void shell.openExternal(targetUrl);
    }
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(APP_URL);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  const distDir = resolveDistDir();

  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const reqUrl = new URL(request.url);
      let relPath = decodeURIComponent(reqUrl.pathname || '/');
      if (relPath === '/' || relPath === '') {
        relPath = '/index.html';
      }
      const cleanRel = relPath.replace(/^\/+/, '');
      const resolvedDist = path.resolve(distDir);
      let filePath = path.resolve(resolvedDist, cleanRel);

      if (
        !filePath.startsWith(resolvedDist + path.sep) &&
        filePath !== resolvedDist
      ) {
        return new Response('Forbidden', { status: 403 });
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(resolvedDist, 'index.html');
      }

      if (!fs.existsSync(filePath)) {
        return new Response(
          'Built web bundle not found. Run "npm run build" in the root folder first.',
          { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } }
        );
      }

      const data = await fs.promises.readFile(filePath);
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': getMimeType(filePath),
        },
      });
    } catch {
      return new Response('Internal error', { status: 500 });
    }
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    const url = webContents?.getURL() || '';
    const isTrustedAppOrigin =
      url.startsWith(APP_URL) || url.startsWith('http://localhost:3000');
    return isTrustedAppOrigin && (permission === 'media' || permission === 'fullscreen');
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL() || '';
    const isTrustedAppOrigin =
      url.startsWith(APP_URL) || url.startsWith('http://localhost:3000');
    if (isTrustedAppOrigin && (permission === 'media' || permission === 'fullscreen')) {
      callback(true);
      return;
    }
    callback(false);
  });

  ipcMain.handle('desktop:get-version', () => app.getVersion());
  ipcMain.handle('desktop:get-update-status', () => lastUpdateStatus);
  ipcMain.handle('desktop:check-updates', () => runCheckForUpdates());

  ipcMain.handle('desktop:download-update', async () => {
    if (!app.isPackaged) {
      return lastUpdateStatus;
    }
    try {
      await autoUpdater.downloadUpdate();
      return lastUpdateStatus;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed.';
      sendUpdateStatus({ state: 'error', message: msg });
      return lastUpdateStatus;
    }
  });

  ipcMain.handle('desktop:install-update', () => {
    if (app.isPackaged) {
      autoUpdater.quitAndInstall(false, true);
    }
  });

  ipcMain.handle('desktop:save-file', async (_event, payload) => {
    if (
      !payload ||
      typeof payload.filename !== 'string' ||
      typeof payload.dataBase64 !== 'string'
    ) {
      return { ok: false, message: 'Invalid file export payload.' };
    }

    const safeName = path.basename(payload.filename) || 'export';
    const defaultDir = app.getPath('documents');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Exported File',
      defaultPath: path.join(defaultDir, safeName),
      filters: buildFiltersForFilename(safeName),
    });

    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true, message: 'Save cancelled.' };
    }

    try {
      const buffer = Buffer.from(payload.dataBase64, 'base64');
      await fs.promises.writeFile(result.filePath, buffer);
      return {
        ok: true,
        filePath: result.filePath,
        message: `Saved to ${result.filePath}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to write file.';
      return { ok: false, message: `Could not save file: ${msg}` };
    }
  });

  const ALLOWED_SUPPLIER_HOSTS = new Set([
    'www.findchips.com',
    'findchips.com',
    'www.rapidonline.com',
    'rapidonline.com',
    'api.frankfurter.dev',
  ]);

  ipcMain.handle('desktop:fetch-supplier-url', async (_event, rawUrl) => {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return { ok: false, status: 0, url: '', text: '', error: 'Missing URL' };
    }
    let parsed;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return { ok: false, status: 0, url: '', text: '', error: 'Invalid URL' };
    }
    if (parsed.protocol !== 'https:' || !ALLOWED_SUPPLIER_HOSTS.has(parsed.hostname.toLowerCase())) {
      return { ok: false, status: 403, url: '', text: '', error: 'Host not permitted' };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-GB,en;q=0.9',
        },
        signal: ctrl.signal,
      });
      const finalUrl = response.url || parsed.toString();
      try {
        const finalParsed = new URL(finalUrl);
        if (
          finalParsed.protocol !== 'https:' ||
          !ALLOWED_SUPPLIER_HOSTS.has(finalParsed.hostname.toLowerCase())
        ) {
          return { ok: false, status: 403, url: finalUrl, text: '', error: 'Redirect host not permitted' };
        }
      } catch {
        return { ok: false, status: 403, url: '', text: '', error: 'Invalid redirect URL' };
      }

      const rawText = await response.text();
      const text = rawText.length > 2_500_000 ? rawText.slice(0, 2_500_000) : rawText;
      return {
        ok: response.ok,
        status: response.status,
        url: finalUrl,
        text,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        url: parsed.toString(),
        text: '',
        error: err instanceof Error ? err.message : 'Network error',
      };
    } finally {
      clearTimeout(timer);
    }
  });

  configureAutoUpdater();
  createApplicationMenu();
  createMainWindow();

  if (app.isPackaged && !isPlaceholderPublishConfig()) {
    setTimeout(() => {
      void runCheckForUpdates();
    }, 4000);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});
