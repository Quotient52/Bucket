const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const { spawn, execFile } = require('child_process');

let win;
const jobs = new Map();
const userData = () => app.getPath('userData');
const binDir = () => path.join(userData(), 'bin');
const settingsFile = () => path.join(userData(), 'settings.json');

const defaults = () => ({
  folder: app.getPath('downloads'),
  quality: '1080',
  format: 'mp4',
  mode: 'video',
  audioFormat: 'mp3',
  embedThumb: true,
  subtitles: false,
  playlist: false,
  speedLimit: '',
  cookiesBrowser: '',
  template: '%(title).150B [%(id)s].%(ext)s',
});

function loadSettings() {
  try { return { ...defaults(), ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return defaults(); }
}

// ---------- binaries ----------
function ytdlpName() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return 'yt-dlp_linux';
}
const ytdlpPath = () => path.join(binDir(), ytdlpName());
function ffmpegPath() {
  let p = require('ffmpeg-static');
  return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

function download(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 8) return reject(new Error('Too many redirects'));
    https.get(url, { headers: { 'User-Agent': 'Bucket' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(download(res.headers.location, dest, onProgress, redirects + 1));
      }
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      const total = +res.headers['content-length'] || 0;
      let got = 0;
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.on('data', (c) => { got += c.length; if (total && onProgress) onProgress(got / total); });
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(tmp, dest); resolve(); }));
      out.on('error', reject);
    }).on('error', reject);
  });
}

async function ensureYtdlp(force = false) {
  fs.mkdirSync(binDir(), { recursive: true });
  const p = ytdlpPath();
  if (fs.existsSync(p) && !force) return;
  send('engine', { state: 'downloading', progress: 0 });
  const url = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + ytdlpName();
  await download(url, p, (f) => send('engine', { state: 'downloading', progress: f }));
  if (process.platform !== 'win32') fs.chmodSync(p, 0o755);
  send('engine', { state: 'ready' });
}

function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }

// ---------- yt-dlp args ----------
function buildArgs(url, o) {
  const a = ['--newline', '--no-colors', '--ffmpeg-location', ffmpegPath(),
    '--progress-template', 'download:BKT|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '-P', o.folder, '-o', o.template || defaults().template,
    o.playlist ? '--yes-playlist' : '--no-playlist',
    '--print', 'after_move:BKTFILE|%(filepath)s'];
  if (o.mode === 'audio') {
    a.push('-f', 'ba/b', '-x', '--audio-format', o.audioFormat, '--audio-quality', '0');
  } else {
    const h = o.quality === 'best' ? '' : `[height<=${o.quality}]`;
    a.push('-f', `bv*${h}+ba/b${h}`, '--merge-output-format', o.format);
    if (o.format === 'mp4') a.push('-S', 'vcodec:h264,acodec:aac');
  }
  if (o.embedThumb && (o.mode === 'audio' || o.format !== 'webm')) a.push('--embed-thumbnail');
  a.push('--embed-metadata');
  if (o.subtitles && o.mode !== 'audio') a.push('--write-subs', '--write-auto-subs', '--sub-langs', 'en.*,tr', '--embed-subs');
  if (o.speedLimit) a.push('--limit-rate', o.speedLimit);
  if (o.cookiesBrowser) a.push('--cookies-from-browser', o.cookiesBrowser);
  a.push(url);
  return a;
}

// ---------- IPC ----------
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_, s) => {
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
  return true;
});
ipcMain.handle('folder:choose', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('open:folder', (_, p) => shell.openPath(p));
ipcMain.handle('open:file', (_, p) => shell.showItemInFolder(p));
ipcMain.handle('engine:update', async () => { await ensureYtdlp(true); return true; });
ipcMain.handle('engine:version', () => new Promise((res) => {
  execFile(ytdlpPath(), ['--version'], (e, out) => res(e ? 'not installed' : out.trim()));
}));

ipcMain.handle('info', async (_, url) => {
  await ensureYtdlp();
  return new Promise((resolve, reject) => {
    execFile(ytdlpPath(), ['-J', '--no-playlist', '--no-warnings', url],
      { maxBuffer: 1024 * 1024 * 64 }, (err, out, stderr) => {
        if (err) return reject(new Error((stderr || err.message).split('\n').filter(Boolean).pop()));
        try {
          const j = JSON.parse(out);
          resolve({ title: j.title, uploader: j.uploader || j.channel, duration: j.duration,
            thumbnail: j.thumbnail, site: j.extractor_key });
        } catch (e) { reject(e); }
      });
  });
});

ipcMain.handle('download:start', async (_, { id, url, options }) => {
  await ensureYtdlp();
  const proc = spawn(ytdlpPath(), buildArgs(url, options), { windowsHide: true });
  jobs.set(id, proc);
  let file = '', lastErr = '';
  const onLine = (line) => {
    if (line.startsWith('BKT|')) {
      const [, pct, speed, eta] = line.split('|');
      send('download:progress', { id, percent: parseFloat(pct) || 0, speed: speed.trim(), eta: eta.trim() });
    } else if (line.startsWith('BKTFILE|')) file = line.slice(8).trim();
    else if (/^\[(Merger|ExtractAudio|EmbedThumbnail|Metadata|EmbedSubtitle)/.test(line)) send('download:progress', { id, status: 'Processing…' });
    else if (line.startsWith('ERROR')) lastErr = line;
  };
  const buf = (s) => { let t = ''; return (d) => { t += d; const l = t.split(/\r?\n/); t = l.pop(); l.forEach(onLine); }; };
  proc.stdout.on('data', buf());
  proc.stderr.on('data', buf());
  proc.on('close', (code) => {
    const cancelled = !jobs.has(id);
    jobs.delete(id);
    send('download:done', { id, ok: code === 0, cancelled, file, error: lastErr.replace(/^ERROR:\s*/, '') || (code ? 'Download failed' : '') });
  });
  proc.on('error', (e) => send('download:done', { id, ok: false, error: e.message }));
  return true;
});

ipcMain.handle('download:cancel', (_, id) => {
  const p = jobs.get(id);
  if (p) { jobs.delete(id); p.kill(); }
});

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 880, height: 640, minWidth: 700, minHeight: 520,
    backgroundColor: '#0e0f13', title: 'Bucket', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => {
    ensureYtdlp().catch((e) => send('engine', { state: 'error', message: e.message }));
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { jobs.forEach((p) => p.kill()); app.quit(); });
