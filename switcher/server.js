'use strict';
/*
 * Switcher live cloud — aplikasi produksi terpisah dari VPS relay.
 * VPS relay hanya menyediakan link kamera; semua pengaturan (sumber,
 * layout, ornamen, efek, iklan, tujuan live + stream key) diatur dari
 * UI aplikasi ini dan disimpan di data/settings.json (mode 600).
 * Tanpa dependency eksternal: hanya Node.js + ffmpeg/ffprobe.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const PORT = Number(process.env.PORT || 8790);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const QUALITIES = {
  smooth: { label: 'Smooth 720p', w: 1280, h: 720, preset: 'ultrafast', tune: 'zerolatency', bitrate: '3000k' },
  ramai: { label: 'Ramai 720p', w: 1280, h: 720, preset: 'ultrafast', bitrate: '3000k' },
  normal: { label: 'Normal 720p', w: 1280, h: 720, preset: 'superfast', bitrate: '4500k' },
  ringan: { label: 'Ringan 540p', w: 960, h: 540, preset: 'ultrafast', bitrate: '1800k' },
  hd: { label: 'HD 1080p', w: 1920, h: 1080, preset: 'superfast', bitrate: '6000k' }
};
const EFFECTS = {
  normal: '',
  cerah: 'eq=brightness=0.06:saturation=1.15',
  kontras: 'eq=contrast=1.18:saturation=1.1',
  bw: 'hue=s=0',
  sepia: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131',
  dingin: 'colorbalance=bs=0.25:bm=0.15',
  hangat: 'colorbalance=rs=0.25:rm=0.15'
};
const LAYOUTS = ['full', 'pip', 'side', 'grid', 'scene', 'ad'];
const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'
];
const FONT_FILE = FONT_CANDIDATES.find(f => fs.existsSync(f)) || '';

function defaultSettings() {
  return {
    admin: null, // {username, salt, hash}
    sources: [], // {id,name,kind,inputUrl,previewUrl,whepUrl,relay:{host,cam,user,pass}}
    destinations: [], // {id,name,url,key}
    program: {
      layout: 'full', mainId: null, previewId: null, micId: null,
      quality: 'ramai', effect: 'normal',
      destinationIds: [], allDestinations: true,
      ornaments: [], // {id,kind:'text'|'image',text,file,x,y,size,opacity,hidden}
      ad: { file: null, auto: true, autoActive: false, before: null }
    }
  };
}
let settings = defaultSettings();
function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const base = defaultSettings();
    settings = Object.assign(base, raw);
    settings.program = Object.assign(base.program, raw.program || {});
    settings.program.ad = Object.assign(base.program.ad, (raw.program || {}).ad || {});
    if (!Array.isArray(settings.sources)) settings.sources = [];
    if (!Array.isArray(settings.destinations)) settings.destinations = [];
    if (!Array.isArray(settings.program.ornaments)) settings.program.ornaments = [];
  } catch (_) { settings = defaultSettings(); }
}
function saveSettings() {
  const tmp = SETTINGS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, SETTINGS_FILE);
  try { fs.chmodSync(SETTINGS_FILE, 0o600); } catch (_) {}
}
loadSettings();

// ---------- status runtime (tidak persisten) ----------
const sourceStatus = new Map(); // id -> {online, hasAudio, checkedAt}
let live = { running: false, desired: false, startedAt: null, error: null, restarts: 0 };
let ffmpegProc = null;
let restartTimer = null;
let intentionalStop = false;
const logLines = [];
function secrets() {
  const list = [];
  for (const d of settings.destinations) if (d.key) list.push(d.key);
  for (const s of settings.sources) {
    if (s.relay && s.relay.pass) list.push(s.relay.pass);
    const m = String(s.inputUrl || '').match(/:\/\/[^:/@]+:([^@]+)@/);
    if (m) list.push(decodeURIComponent(m[1]));
  }
  return list.filter(x => x && x.length >= 3);
}
function maskText(text) {
  let out = String(text);
  for (const sec of secrets()) out = out.split(sec).join('***');
  out = out.replace(/(\w+:\/\/[^:/@\s]+:)[^@\s]+@/g, '$1***@');
  return out;
}
function log(msg) {
  const line = new Date().toISOString() + ' ' + maskText(msg);
  logLines.push(line);
  if (logLines.length > 80) logLines.shift();
  console.log(line);
}

// ---------- auth ----------
const sessions = new Map(); // token -> {username, expires}
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function makeSession(username) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { username, expires: Date.now() + 7 * 24 * 3600 * 1000 });
  return token;
}
function sessionUser(req) {
  const cookie = String(req.headers.cookie || '');
  const m = cookie.match(/(?:^|;\s*)sw_session=([a-f0-9]+)/);
  if (!m) return null;
  const s = sessions.get(m[1]);
  if (!s || s.expires < Date.now()) { sessions.delete(m[1]); return null; }
  return s.username;
}
function sessionCookie(token) {
  return 'sw_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (7 * 24 * 3600);
}

// ---------- helper HTTP ----------
function sendJson(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders || {}));
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('Body terlalu besar')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, 1024 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}
const clamp = (v, min, max, dflt) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
const cleanStr = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 500);

// ---------- masking untuk API ----------
function maskUrl(url) {
  return String(url || '').replace(/(\w+:\/\/[^:/@]+:)[^@]+@/, '$1••••@');
}
function publicSource(s) {
  const st = sourceStatus.get(s.id) || {};
  return {
    id: s.id, name: s.name, kind: s.kind || 'manual',
    inputUrl: maskUrl(s.inputUrl), hasInputUrl: !!s.inputUrl,
    previewUrl: maskUrl(s.previewUrl || ''), whepUrl: s.whepUrl || '',
    relay: s.relay ? { host: s.relay.host, cam: s.relay.cam, user: s.relay.user, hasPass: !!s.relay.pass } : null,
    online: st.online === undefined ? null : st.online,
    hasAudio: st.hasAudio === undefined ? null : st.hasAudio,
    checkedAt: st.checkedAt || null
  };
}
function publicDestination(d) {
  return { id: d.id, name: d.name, url: d.url, hasKey: !!d.key, keyMasked: d.key ? '••••••••' : '' };
}
function publicState() {
  return {
    needsSetup: !settings.admin,
    sources: settings.sources.map(publicSource),
    destinations: settings.destinations.map(publicDestination),
    program: settings.program,
    qualities: Object.keys(QUALITIES).map(k => ({ id: k, label: QUALITIES[k].label })),
    effects: Object.keys(EFFECTS),
    layouts: LAYOUTS,
    live: { running: live.running, startedAt: live.startedAt, error: live.error },
    log: logLines.slice(-20)
  };
}

// ---------- preset relay (MediaMTX-style) ----------
function relayLinks(hostRaw, cam, user, pass) {
  let host = cleanStr(hostRaw, 300).replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  const slug = cleanStr(cam, 100).replace(/^\/+|\/+$/g, '');
  const auth = user ? encodeURIComponent(user) + (pass ? ':' + encodeURIComponent(pass) : '') + '@' : '';
  const authPlain = user ? encodeURIComponent(user) + (pass ? ':' + encodeURIComponent(pass) : '') + '@' : '';
  return {
    host, slug,
    inputUrl: 'rtsp://' + auth + host + ':8554/' + slug,
    previewUrl: 'http://' + authPlain + host + ':8888/' + slug + '/index.m3u8',
    whepUrl: 'http://' + host + ':8889/' + slug + '/whep'
  };
}

// ---------- probe sumber ----------
function inputArgsFor(url) {
  const args = [];
  if (/^rtsp:/i.test(url)) args.push('-rtsp_transport', 'tcp');
  if (/^https?:/i.test(url)) args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
  if (!/^\w+:\/\//.test(url) && !/^srt:/i.test(url)) args.push('-re', '-stream_loop', '-1'); // file lokal, realtime
  return args;
}
function probeUrl(url, timeoutMs) {
  return new Promise(resolve => {
    const args = ['-v', 'error', '-rw_timeout', '3000000'];
    if (/^rtsp:/i.test(url)) args.push('-rtsp_transport', 'tcp');
    args.push('-show_entries', 'stream=codec_type', '-of', 'csv=p=0', url);
    execFile('ffprobe', args, { timeout: timeoutMs || 6000 }, (err, stdout) => {
      if (err) return resolve({ online: false, hasAudio: null });
      const types = String(stdout).split(/\s+/).filter(Boolean);
      resolve({ online: types.length > 0, hasAudio: types.includes('audio') });
    });
  });
}
let probing = false;
async function probeAll() {
  if (probing) return;
  probing = true;
  try {
    for (const s of settings.sources) {
      const r = await probeUrl(s.inputUrl);
      const prev = sourceStatus.get(s.id) || {};
      sourceStatus.set(s.id, { online: r.online, hasAudio: r.hasAudio === null ? prev.hasAudio : r.hasAudio, checkedAt: Date.now() });
    }
    handleFallback();
  } finally { probing = false; }
}
function isOnline(id) {
  const st = sourceStatus.get(id);
  return !st || st.online !== false; // belum terprobe = anggap online
}
function onlineSources() { return settings.sources.filter(s => isOnline(s.id)); }

function handleFallback() {
  if (!live.desired) return;
  const p = settings.program;
  const online = onlineSources();
  // Iklan otomatis: semua sumber offline -> iklan; ada yang online -> kembali.
  if (p.layout === 'ad' && p.ad.autoActive) {
    if (online.length && p.ad.before) {
      const before = p.ad.before;
      p.layout = before.layout; p.mainId = before.mainId; p.micId = before.micId;
      p.ad.autoActive = false; p.ad.before = null;
      if (!isOnline(p.mainId)) p.mainId = online[0].id;
      saveSettings(); log('Kamera kembali online, keluar dari iklan otomatis.');
      restartProgram();
    }
    return;
  }
  if (p.layout === 'scene' || p.layout === 'ad') return;
  if (!online.length) {
    if (p.ad.auto && p.ad.file) {
      p.ad.before = { layout: p.layout, mainId: p.mainId, micId: p.micId };
      p.layout = 'ad'; p.ad.autoActive = true;
      saveSettings(); log('Semua sumber offline, pindah ke iklan otomatis.');
      restartProgram();
    }
    return;
  }
  let changed = false;
  if (!p.mainId || !isOnline(p.mainId)) { p.mainId = online[0].id; changed = true; }
  if (p.micId && !isOnline(p.micId)) { p.micId = p.mainId; changed = true; }
  if ((p.layout === 'pip' || p.layout === 'side') && (!p.previewId || !isOnline(p.previewId) || p.previewId === p.mainId)) {
    const other = online.find(s => s.id !== p.mainId);
    if (other) { p.previewId = other.id; changed = true; }
    else { p.layout = 'full'; changed = true; }
  }
  if (p.layout === 'grid' && online.length < 2) { p.layout = 'full'; changed = true; }
  if (changed) { saveSettings(); log('Fallback: kamera putus, program disesuaikan.'); restartProgram(); }
}

// ---------- ffmpeg program ----------
function selectedSourceIds() {
  const p = settings.program;
  const online = onlineSources();
  if (p.layout === 'scene' || p.layout === 'ad') return [];
  const main = settings.sources.find(s => s.id === p.mainId) || online[0] || settings.sources[0];
  if (!main) return [];
  if (p.layout === 'full') return [main.id];
  if (p.layout === 'pip' || p.layout === 'side') {
    const second = settings.sources.find(s => s.id === p.previewId && s.id !== main.id) ||
      online.find(s => s.id !== main.id);
    return second ? [main.id, second.id] : [main.id];
  }
  if (p.layout === 'grid') {
    const rest = online.filter(s => s.id !== main.id).slice(0, 3);
    return [main.id].concat(rest.map(s => s.id));
  }
  return [main.id];
}
function destinationOutput(d) {
  const url = cleanStr(d.url, 1000).replace(/\/+$/, '');
  if (/^file:/i.test(url)) return { target: url.replace(/^file:\/\//i, '').replace(/^file:/i, ''), isFile: true };
  if (!/^\w+:\/\//.test(url)) return { target: url, isFile: true }; // path file lokal (uji)
  return { target: d.key ? url + '/' + d.key : url, isFile: false };
}
function buildFfmpegArgs() {
  const p = settings.program;
  const q = QUALITIES[p.quality] || QUALITIES.ramai;
  const W = q.w, H = q.h;
  const dests = p.allDestinations ? settings.destinations
    : settings.destinations.filter(d => (p.destinationIds || []).includes(d.id));
  if (!dests.length) return { error: 'Belum ada tujuan live dipilih. Tambah tujuan dulu.' };

  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin', '-y'];
  const inputs = []; // {kind:'source'|'scene'|'ad'|'image'|'silence', id?, file?}
  const slotIds = selectedSourceIds();
  let adHasAudio = false;

  if (p.layout === 'ad') {
    if (!p.ad.file) return { error: 'Belum ada video iklan. Upload dulu.' };
    const adPath = path.join(UPLOAD_DIR, p.ad.file);
    if (!fs.existsSync(adPath)) return { error: 'File iklan tidak ditemukan.' };
    args.push('-re', '-stream_loop', '-1', '-i', adPath);
    inputs.push({ kind: 'ad' });
    adHasAudio = p.ad.hasAudio === true;
  } else if (p.layout === 'scene' || !slotIds.length) {
    args.push('-re', '-f', 'lavfi', '-i', 'color=c=0x111827:s=' + W + 'x' + H + ':r=30');
    inputs.push({ kind: 'scene' });
  } else {
    const micId = p.micId && settings.sources.some(s => s.id === p.micId) ? p.micId : slotIds[0];
    const ids = slotIds.slice();
    if (!ids.includes(micId)) ids.push(micId);
    for (const id of ids) {
      const s = settings.sources.find(x => x.id === id);
      args.push.apply(args, inputArgsFor(s.inputUrl));
      args.push('-i', s.inputUrl);
      inputs.push({ kind: 'source', id });
    }
  }
  const slotInputIndex = slotIds.map(id => inputs.findIndex(i => i.kind === 'source' && i.id === id));

  // ornamen gambar sebagai input tambahan
  const imageOrnaments = [];
  for (const orn of p.ornaments) {
    if (orn.kind === 'image' && !orn.hidden && orn.file) {
      const fp = path.join(UPLOAD_DIR, orn.file);
      if (fs.existsSync(fp)) {
        args.push('-loop', '1', '-framerate', '2', '-i', fp);
        imageOrnaments.push({ orn, index: inputs.length });
        inputs.push({ kind: 'image' });
      }
    }
  }

  // audio
  const micId2 = p.micId && settings.sources.some(s => s.id === p.micId) ? p.micId : slotIds[0];
  const micIndex = inputs.findIndex(i => i.kind === 'source' && i.id === micId2);
  const micStatus = sourceStatus.get(micId2) || {};
  const useMic = micIndex >= 0 && micStatus.hasAudio !== false && p.layout !== 'scene' && p.layout !== 'ad';
  const useAdAudio = p.layout === 'ad' && adHasAudio;
  let silenceIndex = -1;
  if (!useMic && !useAdAudio) {
    args.push('-re', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    silenceIndex = inputs.length;
    inputs.push({ kind: 'silence' });
  }

  // filter video
  const parts = [];
  const scalePad = (idx, w, h, label) =>
    '[' + idx + ':v]scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease:force_divisible_by=2,pad=' + w + ':' + h +
    ':(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[' + label + ']';
  if (p.layout === 'scene' || p.layout === 'ad' || !slotIds.length) {
    parts.push(scalePad(0, W, H, 'base'));
    if (p.layout === 'scene') {
      const tf = path.join(DATA_DIR, 'scene-text.txt');
      fs.writeFileSync(tf, 'SEGERA KEMBALI');
      let draw = '[base]drawtext=textfile=' + tf + ':fontsize=' + Math.round(H / 12) +
        ':fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2';
      if (FONT_FILE) draw += ':fontfile=' + FONT_FILE;
      parts.push(draw + '[base2]');
    } else parts.push('[base]null[base2]');
  } else if (p.layout === 'full' || slotIds.length === 1) {
    parts.push(scalePad(slotInputIndex[0], W, H, 'base2'));
  } else if (p.layout === 'pip') {
    const pw = Math.round(W * 0.28 / 2) * 2, ph = Math.round(pw * 9 / 16 / 2) * 2;
    parts.push(scalePad(slotInputIndex[0], W, H, 'mainv'));
    parts.push(scalePad(slotInputIndex[1], pw, ph, 'pipv'));
    parts.push('[mainv][pipv]overlay=W-w-' + Math.round(W * 0.02) + ':H-h-' + Math.round(H * 0.03) + '[base2]');
  } else if (p.layout === 'side') {
    parts.push(scalePad(slotInputIndex[0], W / 2, H, 'leftv'));
    parts.push(scalePad(slotInputIndex[1], W / 2, H, 'rightv'));
    parts.push('[leftv][rightv]hstack=inputs=2[base2]');
  } else if (p.layout === 'grid') {
    const cells = slotInputIndex.slice(0, 4);
    while (cells.length < 4) cells.push(cells[0]);
    cells.forEach((idx, i) => parts.push(scalePad(idx, W / 2, H / 2, 'cell' + i)));
    parts.push('[cell0][cell1][cell2][cell3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[base2]');
  }
  let cur = 'base2';
  const fx = EFFECTS[p.effect] || '';
  if (fx) { parts.push('[' + cur + ']' + fx + '[fx]'); cur = 'fx'; }
  let step = 0;
  for (const orn of p.ornaments) {
    if (orn.hidden) continue;
    const next = 'orn' + (step++);
    const x = Math.round(clamp(orn.x, 0, 1, 0.05) * W);
    const y = Math.round(clamp(orn.y, 0, 1, 0.05) * H);
    const opacity = clamp(orn.opacity, 0.05, 1, 1);
    if (orn.kind === 'image') {
      const found = imageOrnaments.find(i => i.orn === orn);
      if (!found) continue;
      const w = Math.max(16, Math.round(clamp(orn.size, 0.03, 0.9, 0.18) * W));
      parts.push('[' + found.index + ':v]scale=' + w + ':-2,format=rgba,colorchannelmixer=aa=' + opacity + '[' + next + 'img]');
      parts.push('[' + cur + '][' + next + 'img]overlay=' + x + ':' + y + '[' + next + ']');
      cur = next;
    } else if (orn.kind === 'text' && cleanStr(orn.text, 200)) {
      const tf = path.join(DATA_DIR, 'orn-' + orn.id + '.txt');
      fs.writeFileSync(tf, cleanStr(orn.text, 200));
      const size = Math.round(clamp(orn.size, 12, 140, 40) * H / 720);
      let draw = '[' + cur + ']drawtext=textfile=' + tf + ':fontsize=' + size +
        ':fontcolor=white@' + opacity + ':box=1:boxcolor=black@0.45:boxborderw=10:x=' + x + ':y=' + y;
      if (FONT_FILE) draw += ':fontfile=' + FONT_FILE;
      parts.push(draw + '[' + next + ']');
      cur = next;
    }
  }
  parts.push('[' + cur + ']format=yuv420p[vout]');

  args.push('-filter_complex', parts.join(';'), '-map', '[vout]');
  if (useMic) args.push('-map', micIndex + ':a:0');
  else if (useAdAudio) args.push('-map', '0:a:0');
  else args.push('-map', silenceIndex + ':a:0');
  args.push('-c:v', 'libx264', '-preset', q.preset);
  if (q.tune) args.push('-tune', q.tune);
  args.push('-b:v', q.bitrate, '-maxrate', q.bitrate, '-bufsize', q.bitrate,
    '-g', '60', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', '-flush_packets', '1', '-max_muxing_queue_size', '1024');

  const outputs = dests.map(destinationOutput);
  if (outputs.length === 1) {
    const o = outputs[0];
    args.push('-f', o.isFile && /\.mp4$/i.test(o.target) ? 'mp4' : 'flv', o.target);
  } else {
    const tee = outputs.map(o => {
      const fmt = o.isFile && /\.mp4$/i.test(o.target) ? 'mp4' : 'flv';
      const target = o.target.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
      return '[f=' + fmt + ':onfail=ignore]' + target;
    }).join('|');
    args.push('-f', 'tee', tee);
  }
  return { args, destNames: dests.map(d => d.name) };
}

function startProgram() {
  const built = buildFfmpegArgs();
  if (built.error) { live.error = built.error; return { ok: false, error: built.error }; }
  intentionalStop = false;
  log('Mulai live layout=' + settings.program.layout + ' ke ' + built.destNames.join(', '));
  const proc = spawn('ffmpeg', built.args, { stdio: ['ignore', 'pipe', 'pipe'] });
  ffmpegProc = proc;
  live.running = true; live.startedAt = Date.now(); live.error = null;
  let tail = '';
  proc.stderr.on('data', d => { tail = (tail + d.toString()).slice(-4000); });
  proc.on('error', err => { live.error = 'ffmpeg gagal jalan: ' + err.message; });
  proc.on('exit', (code) => {
    if (ffmpegProc === proc) ffmpegProc = null;
    live.running = false;
    if (intentionalStop || !live.desired) { log('Live berhenti.'); return; }
    live.error = 'ffmpeg berhenti (kode ' + code + '). ' + maskText(tail.split('\n').filter(Boolean).slice(-2).join(' '));
    log(live.error);
    live.restarts += 1;
    if (live.restarts <= 5) {
      restartTimer = setTimeout(() => { probeAll().then(() => { if (live.desired && !ffmpegProc) startProgram(); }); }, 3000);
    } else {
      live.desired = false;
      live.error += ' Berhenti mencoba setelah 5 kali gagal.';
    }
  });
  return { ok: true };
}
function stopProgram() {
  intentionalStop = true;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  if (ffmpegProc) { try { ffmpegProc.kill('SIGTERM'); } catch (_) {} ffmpegProc = null; }
  live.running = false;
}
let restartDebounce = null;
function restartProgram() {
  if (!live.desired) return;
  if (restartDebounce) clearTimeout(restartDebounce);
  restartDebounce = setTimeout(() => {
    stopProgram();
    setTimeout(() => { if (live.desired) startProgram(); }, 350);
  }, 250);
}

// ---------- API ----------
function sanitizeOrnament(o, existing) {
  const kind = o.kind === 'image' ? 'image' : 'text';
  return {
    id: existing ? existing.id : crypto.randomUUID(),
    kind,
    text: kind === 'text' ? cleanStr(o.text, 200) : '',
    file: kind === 'image' ? cleanStr(o.file, 200).replace(/[^a-zA-Z0-9._-]/g, '') : '',
    x: clamp(o.x, 0, 1, 0.05), y: clamp(o.y, 0, 1, 0.05),
    size: kind === 'image' ? clamp(o.size, 0.03, 0.9, 0.18) : clamp(o.size, 12, 140, 40),
    opacity: clamp(o.opacity, 0.05, 1, 1),
    hidden: !!o.hidden
  };
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  // setup & login tidak butuh session
  if (pathname === '/api/me') {
    return sendJson(res, 200, { needsSetup: !settings.admin, user: sessionUser(req) });
  }
  if (pathname === '/api/setup' && req.method === 'POST') {
    if (settings.admin) return sendJson(res, 400, { error: 'Admin sudah dibuat. Silakan login.' });
    const body = await readJson(req);
    const username = cleanStr(body.username, 60);
    const password = String(body.password || '');
    if (!username || password.length < 6) return sendJson(res, 400, { error: 'Username wajib diisi, password minimal 6 karakter.' });
    const salt = crypto.randomBytes(16).toString('hex');
    settings.admin = { username, salt, hash: hashPassword(password, salt) };
    saveSettings();
    return sendJson(res, 200, { ok: true, user: username }, { 'Set-Cookie': sessionCookie(makeSession(username)) });
  }
  if (pathname === '/api/login' && req.method === 'POST') {
    const body = await readJson(req);
    const a = settings.admin;
    if (!a) return sendJson(res, 400, { error: 'Belum ada admin. Buat akun dulu.' });
    const ok = cleanStr(body.username, 60) === a.username &&
      crypto.timingSafeEqual(Buffer.from(hashPassword(String(body.password || ''), a.salt)), Buffer.from(a.hash));
    if (!ok) return sendJson(res, 401, { error: 'Username atau password salah.' });
    return sendJson(res, 200, { ok: true, user: a.username }, { 'Set-Cookie': sessionCookie(makeSession(a.username)) });
  }
  if (!sessionUser(req)) return sendJson(res, 401, { error: 'Belum login.' });
  if (pathname === '/api/logout' && req.method === 'POST') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'sw_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }
  if (pathname === '/api/state') return sendJson(res, 200, publicState());

  // Proxy preview HLS: password relay tetap di server, browser cukup session.
  const previewMatch = pathname.match(/^\/api\/preview\/([\w-]+)(\.m3u8)?(\/.*)?$/);
  if (previewMatch && req.method === 'GET') {
    const s = settings.sources.find(x => x.id === previewMatch[1]);
    if (!s || !s.previewUrl) return sendJson(res, 404, { error: 'Preview tidak ada.' });
    let target;
    if (url.searchParams.get('u')) target = url.searchParams.get('u');
    else if (previewMatch[3]) target = new URL(previewMatch[3].replace(/^\//, ''), s.previewUrl).toString();
    else target = s.previewUrl;
    try {
      const upstream = await fetch(target, { headers: req.headers.range ? { range: req.headers.range } : {} });
      const ctype = upstream.headers.get('content-type') || '';
      if (/mpegurl|\.m3u8(\?|$)/i.test(ctype + target)) {
        const text = await upstream.text();
        const rewritten = text.split('\n').map(line => {
          const t = line.trim();
          if (!t || t.startsWith('#')) return line;
          if (/^https?:\/\//i.test(t)) return '/api/preview/' + s.id + '?u=' + encodeURIComponent(t);
          return '/api/preview/' + s.id + '/' + t;
        }).join('\n');
        res.writeHead(upstream.status, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
        return res.end(rewritten);
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, { 'Content-Type': ctype || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return res.end(buf);
    } catch (err) {
      return sendJson(res, 502, { error: 'Preview tidak terjangkau: ' + err.message });
    }
  }

  // ----- sumber -----
  if (pathname === '/api/sources' && req.method === 'POST') {
    const body = await readJson(req);
    const name = cleanStr(body.name, 80);
    if (!name) return sendJson(res, 400, { error: 'Nama sumber wajib diisi.' });
    let source;
    if (body.kind === 'relay') {
      const host = cleanStr(body.host, 300), cam = cleanStr(body.cam, 100);
      if (!host || !cam) return sendJson(res, 400, { error: 'Host relay dan nama kamera (slug) wajib diisi.' });
      const links = relayLinks(host, cam, cleanStr(body.user, 100), String(body.pass || ''));
      source = {
        id: crypto.randomUUID(), name, kind: 'relay',
        inputUrl: links.inputUrl, previewUrl: links.previewUrl, whepUrl: links.whepUrl,
        relay: { host: links.host, cam: links.slug, user: cleanStr(body.user, 100), pass: String(body.pass || '') }
      };
    } else {
      const inputUrl = cleanStr(body.inputUrl, 1000);
      if (!inputUrl) return sendJson(res, 400, { error: 'Input URL wajib diisi (RTSP/SRT/HLS/RTMP).' });
      source = {
        id: crypto.randomUUID(), name, kind: 'manual', inputUrl,
        previewUrl: cleanStr(body.previewUrl, 1000), whepUrl: cleanStr(body.whepUrl, 1000), relay: null
      };
    }
    settings.sources.push(source);
    const p = settings.program;
    if (!p.mainId) p.mainId = source.id;
    if (!p.micId) p.micId = source.id;
    if (!p.previewId && settings.sources.length > 1) p.previewId = source.id;
    saveSettings(); probeAll();
    return sendJson(res, 200, { ok: true, source: publicSource(source) });
  }
  const sourceMatch = pathname.match(/^\/api\/sources\/([\w-]+)$/);
  if (sourceMatch && req.method === 'PUT') {
    const s = settings.sources.find(x => x.id === sourceMatch[1]);
    if (!s) return sendJson(res, 404, { error: 'Sumber tidak ditemukan.' });
    const body = await readJson(req);
    if (body.name) s.name = cleanStr(body.name, 80);
    if (s.kind === 'relay' && (body.host || body.cam || body.user !== undefined || body.pass)) {
      const host = cleanStr(body.host, 300) || s.relay.host;
      const cam = cleanStr(body.cam, 100) || s.relay.cam;
      const user = body.user !== undefined ? cleanStr(body.user, 100) : s.relay.user;
      const pass = body.pass ? String(body.pass) : s.relay.pass;
      const links = relayLinks(host, cam, user, pass);
      s.inputUrl = links.inputUrl; s.previewUrl = links.previewUrl; s.whepUrl = links.whepUrl;
      s.relay = { host: links.host, cam: links.slug, user, pass };
    } else {
      // URL kosong / masih termasking = pertahankan yang tersimpan
      if (body.inputUrl && !String(body.inputUrl).includes('••••')) s.inputUrl = cleanStr(body.inputUrl, 1000);
      if (body.previewUrl !== undefined) s.previewUrl = cleanStr(body.previewUrl, 1000);
      if (body.whepUrl !== undefined) s.whepUrl = cleanStr(body.whepUrl, 1000);
    }
    saveSettings(); probeAll();
    if (live.desired) restartProgram();
    return sendJson(res, 200, { ok: true, source: publicSource(s) });
  }
  if (sourceMatch && req.method === 'DELETE') {
    settings.sources = settings.sources.filter(x => x.id !== sourceMatch[1]);
    sourceStatus.delete(sourceMatch[1]);
    const p = settings.program;
    if (p.mainId === sourceMatch[1]) p.mainId = settings.sources[0] ? settings.sources[0].id : null;
    if (p.previewId === sourceMatch[1]) p.previewId = null;
    if (p.micId === sourceMatch[1]) p.micId = p.mainId;
    saveSettings();
    if (live.desired) restartProgram();
    return sendJson(res, 200, { ok: true });
  }

  // ----- tujuan -----
  if (pathname === '/api/destinations' && req.method === 'POST') {
    const body = await readJson(req);
    const name = cleanStr(body.name, 80), urlDest = cleanStr(body.url, 1000);
    if (!name || !urlDest) return sendJson(res, 400, { error: 'Nama dan RTMP URL tujuan wajib diisi.' });
    const d = { id: crypto.randomUUID(), name, url: urlDest, key: String(body.key || '').trim() };
    settings.destinations.push(d);
    saveSettings();
    return sendJson(res, 200, { ok: true, destination: publicDestination(d) });
  }
  const destMatch = pathname.match(/^\/api\/destinations\/([\w-]+)$/);
  if (destMatch && req.method === 'PUT') {
    const d = settings.destinations.find(x => x.id === destMatch[1]);
    if (!d) return sendJson(res, 404, { error: 'Tujuan tidak ditemukan.' });
    const body = await readJson(req);
    if (body.name) d.name = cleanStr(body.name, 80);
    if (body.url) d.url = cleanStr(body.url, 1000);
    if (body.key) d.key = String(body.key).trim(); // kosong = pertahankan key tersimpan
    saveSettings();
    if (live.desired) restartProgram();
    return sendJson(res, 200, { ok: true, destination: publicDestination(d) });
  }
  if (destMatch && req.method === 'DELETE') {
    settings.destinations = settings.destinations.filter(x => x.id !== destMatch[1]);
    settings.program.destinationIds = (settings.program.destinationIds || []).filter(id => id !== destMatch[1]);
    saveSettings();
    return sendJson(res, 200, { ok: true });
  }

  // ----- program -----
  if (pathname === '/api/program' && req.method === 'POST') {
    const body = await readJson(req);
    const p = settings.program;
    if (body.layout && LAYOUTS.includes(body.layout)) {
      p.layout = body.layout;
      if (body.layout !== 'ad') { p.ad.autoActive = false; p.ad.before = null; }
    }
    if (body.mainId !== undefined) p.mainId = body.mainId;
    if (body.previewId !== undefined) p.previewId = body.previewId;
    if (body.micId !== undefined) p.micId = body.micId;
    if (body.quality && QUALITIES[body.quality]) p.quality = body.quality;
    if (body.effect && EFFECTS[body.effect] !== undefined) p.effect = body.effect;
    if (Array.isArray(body.destinationIds)) p.destinationIds = body.destinationIds;
    if (body.allDestinations !== undefined) p.allDestinations = !!body.allDestinations;
    if (body.adAuto !== undefined) p.ad.auto = !!body.adAuto;
    if (Array.isArray(body.ornaments)) {
      p.ornaments = body.ornaments.slice(0, 20).map(o => {
        const existing = p.ornaments.find(x => x.id === o.id);
        return sanitizeOrnament(o, existing);
      });
    }
    saveSettings();
    if (live.desired) restartProgram();
    return sendJson(res, 200, { ok: true, state: publicState() });
  }
  if (pathname === '/api/live/start' && req.method === 'POST') {
    live.desired = true; live.restarts = 0; live.error = null;
    await probeAll();
    const r = startProgram();
    if (!r.ok) { live.desired = false; return sendJson(res, 400, { error: r.error }); }
    return sendJson(res, 200, { ok: true, state: publicState() });
  }
  if (pathname === '/api/live/stop' && req.method === 'POST') {
    live.desired = false; live.restarts = 0;
    stopProgram();
    return sendJson(res, 200, { ok: true, state: publicState() });
  }

  // ----- upload iklan / gambar ornamen -----
  if (pathname === '/api/upload' && req.method === 'POST') {
    const type = url.searchParams.get('type') === 'image' ? 'image' : 'ad';
    const rawName = cleanStr(url.searchParams.get('name') || '', 200);
    const ext = (rawName.match(/\.([a-zA-Z0-9]+)$/) || [])[1];
    const allowed = type === 'image' ? ['png', 'jpg', 'jpeg', 'webp', 'gif'] : ['mp4', 'webm', 'mov', 'mkv'];
    if (!ext || !allowed.includes(ext.toLowerCase())) {
      return sendJson(res, 400, { error: 'Format file tidak didukung: ' + allowed.join(', ') });
    }
    const limit = type === 'image' ? 5 * 1024 * 1024 : 100 * 1024 * 1024;
    let buf;
    try { buf = await readBody(req, limit); }
    catch (_) { return sendJson(res, 413, { error: 'File terlalu besar.' }); }
    if (!buf.length) return sendJson(res, 400, { error: 'File kosong.' });
    const file = type + '-' + crypto.randomBytes(8).toString('hex') + '.' + ext.toLowerCase();
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    if (type === 'ad') {
      const probe = await probeUrl(path.join(UPLOAD_DIR, file));
      settings.program.ad.file = file;
      settings.program.ad.hasAudio = probe.hasAudio === true;
      saveSettings();
      if (live.desired && settings.program.layout === 'ad') restartProgram();
    }
    return sendJson(res, 200, { ok: true, file });
  }
  return sendJson(res, 404, { error: 'Endpoint tidak ditemukan.' });
}

function serveUpload(req, res, url) {
  if (!sessionUser(req)) { res.writeHead(401); return res.end('Belum login'); }
  const file = path.basename(decodeURIComponent(url.pathname.replace('/uploads/', '')));
  const fp = path.join(UPLOAD_DIR, file);
  if (!/^[\w.-]+$/.test(file) || !fs.existsSync(fp)) { res.writeHead(404); return res.end('Tidak ditemukan'); }
  const ext = path.extname(file).toLowerCase();
  const types = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
  const stat = fs.statSync(fp);
  const range = req.headers.range;
  if (range) {
    const m = String(range).match(/bytes=(\d*)-(\d*)/);
    const start = m && m[1] ? Number(m[1]) : 0;
    const end = m && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    res.writeHead(206, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size,
      'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1
    });
    return fs.createReadStream(fp, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(fp).pipe(res);
}

// ---------- UI ----------
const PAGE = `<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Switcher Live Cloud</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0b0f16;color:#e5eaf1;font:14px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:12px;padding:10px 16px;background:#101725;border-bottom:1px solid #1e293b;position:sticky;top:0;z-index:20}
header h1{font-size:17px;margin:0}.spacer{flex:1}
button,select,input,textarea{background:#1a2436;color:#e5eaf1;border:1px solid #2b3a52;border-radius:8px;padding:7px 10px;font:inherit}
button{cursor:pointer}button:hover{background:#22314a}button.primary{background:#b91c1c;border-color:#dc2626;color:#fff;font-weight:700}
button.on{background:#14532d;border-color:#22c55e}button.small{padding:4px 8px;font-size:12px}
main{padding:14px 16px;max-width:1500px;margin:auto}
.monitors{display:grid;grid-template-columns:2fr 1fr;gap:14px}
@media(max-width:800px){.monitors{grid-template-columns:1fr}}
.monitor{position:relative;background:#000;border:2px solid #334155;border-radius:12px;overflow:hidden;aspect-ratio:16/9}
.monitor.program{border-color:#dc2626}.monitor.preview{border-color:#22c55e}
.monitor video,.monitor img{width:100%;height:100%;object-fit:contain;background:#000}
.monitor .tag{position:absolute;left:10px;top:10px;background:rgba(0,0,0,.65);padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;z-index:5}
.monitor .empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#64748b;text-align:center;padding:20px}
#ornLayer{position:absolute;inset:0;z-index:4}
.orn{position:absolute;cursor:grab;user-select:none;touch-action:none}
.orn.text{background:rgba(0,0,0,.45);color:#fff;padding:4px 10px;border-radius:6px;font-weight:700;white-space:nowrap}
.orn img{width:100%;display:block;pointer-events:none}
.orn.selected{outline:2px dashed #facc15}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0;background:#101725;border:1px solid #1e293b;border-radius:12px;padding:10px}
.bar label{color:#94a3b8;font-size:12px}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;margin:12px 0}
.card{background:#101725;border:1px solid #1e293b;border-radius:12px;overflow:hidden}
.card .thumb{aspect-ratio:16/9;background:#000;position:relative}
.card .thumb video,.card .thumb img{width:100%;height:100%;object-fit:cover}
.card .thumb .empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#475569;font-size:12px;text-align:center;padding:8px}
.card .body{padding:10px}.card .name{font-weight:700;display:flex;gap:8px;align-items:center}
.dot{width:10px;height:10px;border-radius:50%;background:#64748b;display:inline-block}
.dot.on{background:#22c55e}.dot.off{background:#ef4444}
.card .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-top:14px}
.panel{background:#101725;border:1px solid #1e293b;border-radius:12px;padding:14px}
.panel h2{margin:0 0 10px;font-size:15px}
.panel form{display:grid;gap:8px}.panel label{font-size:12px;color:#94a3b8;display:grid;gap:4px}
.item{display:flex;gap:8px;align-items:center;border-top:1px solid #1e293b;padding:8px 0}
.item .grow{flex:1;min-width:0}.item .sub{color:#94a3b8;font-size:12px;word-break:break-all}
.tabs{display:flex;gap:6px}.tabs button.on{background:#1d4ed8;border-color:#3b82f6}
#auth{max-width:380px;margin:12vh auto;background:#101725;border:1px solid #1e293b;border-radius:14px;padding:22px}
#auth form{display:grid;gap:10px}#auth h1{font-size:20px;margin:0 0 4px}
.err{color:#f87171;min-height:20px}.muted{color:#94a3b8;font-size:12px}
pre#log{background:#070b12;border:1px solid #1e293b;border-radius:10px;padding:10px;max-height:160px;overflow:auto;font-size:11px;color:#94a3b8;white-space:pre-wrap}
.hidden{display:none!important}
input[type=range]{padding:0}
</style></head><body>
<div id="auth" class="hidden">
  <h1 id="authTitle">Login Switcher</h1>
  <p class="muted" id="authHint"></p>
  <form id="authForm">
    <input id="authUser" placeholder="Username" autocomplete="username" required>
    <input id="authPass" type="password" placeholder="Password" autocomplete="current-password" required>
    <div class="err" id="authErr"></div>
    <button class="primary" type="submit" id="authBtn">Login</button>
  </form>
</div>

<div id="app" class="hidden">
<header>
  <h1>Switcher Live Cloud</h1>
  <span id="liveBadge" class="muted">Tidak live</span>
  <div class="spacer"></div>
  <span id="who" class="muted"></span>
  <button id="logoutBtn" class="small">Logout</button>
</header>
<main>
  <section class="monitors">
    <div class="monitor program" id="programMon">
      <span class="tag">PROGRAM</span>
      <video id="programVideo" autoplay muted playsinline></video>
      <div class="empty" id="programEmpty">Program</div>
      <div id="ornLayer"></div>
    </div>
    <div class="monitor preview">
      <span class="tag">PREVIEW</span>
      <video id="previewVideo" autoplay muted playsinline></video>
      <div class="empty" id="previewEmpty">Preview</div>
    </div>
  </section>

  <section class="bar">
    <label>Layout <select id="layoutSel">
      <option value="full">Full</option><option value="pip">PiP</option>
      <option value="side">Berdampingan</option><option value="grid">Grid</option>
      <option value="scene">Segera kembali</option><option value="ad">Iklan</option>
    </select></label>
    <button id="cutBtn">CUT</button>
    <label>Mic <select id="micSel"></select></label>
    <label>Kualitas <select id="qualitySel"></select></label>
    <label>Efek <select id="effectSel"></select></label>
    <span id="destPick"></span>
    <div class="spacer"></div>
    <span id="liveErr" class="err"></span>
    <button id="liveBtn" class="primary">Mulai Live</button>
  </section>

  <h2 style="font-size:15px;margin:6px 0">Sumber Kamera</h2>
  <section class="cards" id="sourceCards"></section>

  <section class="panels">
    <div class="panel">
      <h2 id="sourceFormTitle">Tambah Sumber</h2>
      <div class="tabs">
        <button id="tabManual" class="on" type="button">Manual (link)</button>
        <button id="tabRelay" type="button">Preset Kamera Relay</button>
      </div>
      <form id="sourceForm" style="margin-top:10px">
        <input type="hidden" id="srcId">
        <label>Nama sumber <input id="srcName" placeholder="Kamera 1" required></label>
        <div id="manualFields" style="display:grid;gap:8px">
          <label>Input URL (RTSP/SRT/HLS/RTMP) <input id="srcInput" placeholder="rtsp://host:8554/cam1"></label>
          <label>Preview URL HLS (opsional) <input id="srcPreview" placeholder="http://host:8888/cam1/index.m3u8"></label>
          <label>WHEP URL (opsional) <input id="srcWhep" placeholder="http://host:8889/cam1/whep"></label>
        </div>
        <div id="relayFields" class="hidden" style="display:grid;gap:8px">
          <label>Host relay <input id="srcHost" placeholder="live.contoh.com"></label>
          <label>Nama kamera / slug <input id="srcCam" placeholder="cam1"></label>
          <label>User read <input id="srcUser" placeholder="viewer"></label>
          <label>Password read <input id="srcPass" type="password" placeholder="kosong = pertahankan"></label>
          <p class="muted">Menghasilkan RTSP :8554, HLS :8888, WHEP :8889 dari relay.</p>
        </div>
        <div style="display:flex;gap:8px">
          <button class="primary" type="submit" style="background:#1d4ed8;border-color:#3b82f6">Simpan Sumber</button>
          <button type="button" id="srcCancel" class="hidden">Batal edit</button>
        </div>
      </form>
      <div id="sourceList"></div>
    </div>

    <div class="panel">
      <h2 id="destFormTitle">Tujuan Live</h2>
      <form id="destForm">
        <input type="hidden" id="dstId">
        <label>Nama tujuan <input id="dstName" placeholder="YouTube" required></label>
        <label>RTMP URL <input id="dstUrl" placeholder="rtmp://a.rtmp.youtube.com/live2" required></label>
        <label>Stream key <input id="dstKey" type="password" placeholder="kosong = pertahankan yang tersimpan" autocomplete="off"></label>
        <div style="display:flex;gap:8px">
          <button class="primary" type="submit" style="background:#1d4ed8;border-color:#3b82f6">Simpan Tujuan</button>
          <button type="button" id="dstCancel" class="hidden">Batal edit</button>
        </div>
      </form>
      <div id="destList"></div>
      <p class="muted">Stream key disimpan di server switcher ini dan selalu ditampilkan termasking.</p>
    </div>

    <div class="panel">
      <h2>Ornamen</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button id="addTextOrn" type="button">+ Teks</button>
        <label style="display:inline-block"><button type="button" id="addImgBtn">+ Gambar</button>
        <input type="file" id="ornImgFile" accept="image/*" class="hidden"></label>
      </div>
      <p class="muted">Geser ornamen langsung di monitor Program.</p>
      <div id="ornPanel" class="hidden">
        <label style="display:grid;gap:4px;font-size:12px;color:#94a3b8">Teks
          <input id="ornText"></label>
        <label style="display:grid;gap:4px;font-size:12px;color:#94a3b8">Ukuran
          <input type="range" id="ornSize"></label>
        <label style="display:grid;gap:4px;font-size:12px;color:#94a3b8">Opacity
          <input type="range" id="ornOpacity" min="0.05" max="1" step="0.05"></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button id="ornHide" type="button">Sembunyikan</button>
          <button id="ornDelete" type="button">Hapus</button>
        </div>
      </div>
      <div id="ornList"></div>
    </div>

    <div class="panel">
      <h2>Video Iklan</h2>
      <form id="adForm">
        <label>Upload video (mp4/webm/mov, maks 100 MB)
          <input type="file" id="adFile" accept="video/*"></label>
        <button type="submit">Upload Iklan</button>
      </form>
      <p class="muted" id="adInfo">Belum ada video iklan.</p>
      <label style="display:flex;gap:8px;align-items:center">
        <input type="checkbox" id="adAuto"> Iklan otomatis saat semua sumber offline
      </label>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button id="adPlay" type="button">Putar Iklan</button>
        <button id="adBack" type="button">Kembali Kamera</button>
      </div>
    </div>
  </section>

  <h2 style="font-size:15px">Log</h2>
  <pre id="log"></pre>
</main>
</div>
<script>
var state = null;
var sourceKind = 'manual';
var selectedOrn = null;
var dragging = false;
var lastCardsSig = '';
var lastProgramSrc = '', lastPreviewSrc = '';

function el(id){ return document.getElementById(id); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
async function api(path, opts){
  var res = await fetch(path, Object.assign({headers:{'Content-Type':'application/json'}}, opts || {}));
  var data = await res.json().catch(function(){ return {}; });
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}
function postProgram(patch){
  return api('/api/program', {method:'POST', body: JSON.stringify(patch)})
    .then(function(d){ state = d.state; render(); })
    .catch(function(e){ alert(e.message); });
}
function sourceById(id){ return (state.sources || []).find(function(s){ return s.id === id; }); }
function playable(url){
  if (!url) return '';
  if (/\\.m3u8(\\?|$)/i.test(url)) {
    var v = document.createElement('video');
    return v.canPlayType('application/vnd.apple.mpegurl') ? url : '';
  }
  if (/\\.(mp4|webm)(\\?|$)/i.test(url)) return url;
  return '';
}
function previewSrc(src){
  if (!src || !src.previewUrl) return '';
  return '/api/preview/' + src.id + (/\.m3u8/i.test(src.previewUrl) ? '.m3u8' : '');
}
function setMonitor(videoId, emptyId, url, label){
  var video = el(videoId), empty = el(emptyId);
  var key = videoId === 'programVideo' ? 'lastProgramSrc' : 'lastPreviewSrc';
  var src = playable(url);
  if (window[key] !== src) {
    window[key] = src;
    if (src) { video.src = src; video.play().catch(function(){}); }
    else { video.removeAttribute('src'); video.load(); }
  }
  empty.textContent = label || '';
  empty.style.display = src ? 'none' : 'flex';
}

function render(){
  if (!state) return;
  var p = state.program;
  el('liveBadge').textContent = state.live.running ? 'LIVE' : 'Tidak live';
  el('liveBadge').style.color = state.live.running ? '#f87171' : '';
  el('liveBtn').textContent = state.live.running ? 'Stop Live' : 'Mulai Live';
  el('liveErr').textContent = state.live.error || '';
  if (document.activeElement !== el('layoutSel')) el('layoutSel').value = p.layout;
  if (document.activeElement !== el('qualitySel')) el('qualitySel').value = p.quality;
  if (document.activeElement !== el('effectSel')) el('effectSel').value = p.effect;
  el('adAuto').checked = !!p.ad.auto;
  el('adInfo').textContent = p.ad.file ? ('Video iklan: ' + p.ad.file + (p.ad.autoActive ? ' (sedang tayang otomatis)' : '')) : 'Belum ada video iklan.';
  el('log').textContent = (state.log || []).join('\\n');

  // mic select
  var micSel = el('micSel');
  var micSig = state.sources.map(function(s){ return s.id; }).join(',');
  if (micSel.dataset.sig !== micSig) {
    micSel.dataset.sig = micSig;
    micSel.innerHTML = state.sources.map(function(s){
      return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('');
  }
  if (document.activeElement !== micSel) micSel.value = p.micId || '';

  // destination picker
  el('destPick').innerHTML = '<label><input type="checkbox" id="allDest" ' +
    (p.allDestinations ? 'checked' : '') + '> Semua tujuan</label> ' +
    state.destinations.map(function(d){
      var checked = p.allDestinations || (p.destinationIds || []).includes(d.id);
      return '<label><input type="checkbox" class="destCheck" value="' + d.id + '" ' +
        (checked ? 'checked' : '') + (p.allDestinations ? ' disabled' : '') + '> ' + esc(d.name) + '</label>';
    }).join(' ');
  el('allDest').onchange = function(){ postProgram({allDestinations: this.checked}); };
  document.querySelectorAll('.destCheck').forEach(function(c){
    c.onchange = function(){
      var ids = Array.from(document.querySelectorAll('.destCheck:checked')).map(function(x){ return x.value; });
      postProgram({destinationIds: ids, allDestinations: false});
    };
  });

  // monitors
  var main = sourceById(p.mainId), prev = sourceById(p.previewId);
  if (p.layout === 'ad' && p.ad.file) setMonitor('programVideo','programEmpty','/uploads/' + p.ad.file,'IKLAN');
  else if (p.layout === 'scene') setMonitor('programVideo','programEmpty','','SEGERA KEMBALI');
  else setMonitor('programVideo','programEmpty', previewSrc(main), main ? main.name : 'Belum ada sumber');
  setMonitor('previewVideo','previewEmpty', previewSrc(prev), prev ? prev.name : 'Pilih preview');

  renderCards(); renderLists(); renderOrnaments();
}

function renderCards(){
  var p = state.program;
  var sig = state.sources.map(function(s){ return s.id + s.name + s.previewUrl; }).join('|');
  if (sig !== lastCardsSig) {
    lastCardsSig = sig;
    el('sourceCards').innerHTML = state.sources.map(function(s){
      var src = playable(previewSrc(s));
      var thumb = src ? '<video autoplay muted playsinline src="' + esc(src) + '"></video>'
        : '<div class="empty">' + esc(s.previewUrl ? 'Preview HLS tidak didukung browser ini' : 'Tidak ada preview URL') + '</div>';
      return '<div class="card"><div class="thumb">' + thumb + '</div><div class="body">' +
        '<div class="name"><span class="dot" id="dot-' + s.id + '"></span>' + esc(s.name) + '</div>' +
        '<div class="muted">' + esc(s.kind === 'relay' ? 'Relay ' + s.relay.host + '/' + s.relay.cam : s.inputUrl) + '</div>' +
        '<div class="row">' +
        '<button class="small" data-act="preview" data-id="' + s.id + '">Preview</button>' +
        '<button class="small" data-act="cut" data-id="' + s.id + '">CUT ke sini</button>' +
        '<button class="small" data-act="mic" data-id="' + s.id + '">Mic</button>' +
        '</div></div></div>';
    }).join('') || '<p class="muted">Belum ada sumber. Tambah dari panel di bawah.</p>';
    el('sourceCards').querySelectorAll('button').forEach(function(b){
      b.onclick = function(){
        var id = b.dataset.id;
        if (b.dataset.act === 'preview') postProgram({previewId: id});
        else if (b.dataset.act === 'mic') postProgram({micId: id});
        else postProgram({mainId: id, previewId: state.program.mainId, layout: state.program.layout === 'scene' || state.program.layout === 'ad' ? 'full' : state.program.layout});
      };
    });
  }
  state.sources.forEach(function(s){
    var dot = el('dot-' + s.id);
    if (dot) dot.className = 'dot ' + (s.online === true ? 'on' : s.online === false ? 'off' : '');
  });
}

function renderLists(){
  el('sourceList').innerHTML = state.sources.map(function(s){
    return '<div class="item"><div class="grow"><b>' + esc(s.name) + '</b>' +
      '<div class="sub">' + esc(s.inputUrl) + '</div>' +
      (s.whepUrl ? '<div class="sub">WHEP: ' + esc(s.whepUrl) + '</div>' : '') + '</div>' +
      '<button class="small" data-edit-src="' + s.id + '">Edit</button>' +
      '<button class="small" data-del-src="' + s.id + '">Hapus</button></div>';
  }).join('');
  el('destList').innerHTML = state.destinations.map(function(d){
    return '<div class="item"><div class="grow"><b>' + esc(d.name) + '</b>' +
      '<div class="sub">' + esc(d.url) + '</div>' +
      '<div class="sub">Key: ' + (d.hasKey ? esc(d.keyMasked) + ' (tersimpan)' : 'belum diisi') + '</div></div>' +
      '<button class="small" data-edit-dst="' + d.id + '">Edit</button>' +
      '<button class="small" data-del-dst="' + d.id + '">Hapus</button></div>';
  }).join('') || '<p class="muted">Belum ada tujuan live.</p>';
  document.querySelectorAll('[data-edit-src]').forEach(function(b){ b.onclick = function(){ editSource(b.dataset.editSrc); }; });
  document.querySelectorAll('[data-del-src]').forEach(function(b){ b.onclick = async function(){
    if (!confirm('Hapus sumber ini?')) return;
    await api('/api/sources/' + b.dataset.delSrc, {method:'DELETE'}); refresh(); }; });
  document.querySelectorAll('[data-edit-dst]').forEach(function(b){ b.onclick = function(){ editDest(b.dataset.editDst); }; });
  document.querySelectorAll('[data-del-dst]').forEach(function(b){ b.onclick = async function(){
    if (!confirm('Hapus tujuan ini?')) return;
    await api('/api/destinations/' + b.dataset.delDst, {method:'DELETE'}); refresh(); }; });
}
function renderOrnaments(){
  if (dragging) return;
  var layer = el('ornLayer');
  var mon = el('programMon');
  var mw = mon.clientWidth || 1280;
  layer.innerHTML = state.program.ornaments.map(function(o){
    var style = 'left:' + (o.x * 100) + '%;top:' + (o.y * 100) + '%;opacity:' +
      (o.hidden ? 0.3 : o.opacity) + ';';
    if (o.kind === 'image') {
      return '<div class="orn' + (o.id === selectedOrn ? ' selected' : '') + '" data-orn="' + o.id +
        '" style="' + style + 'width:' + (o.size * 100) + '%"><img src="/uploads/' + esc(o.file) + '"></div>';
    }
    var fs = Math.max(10, o.size * mw / 1280);
    return '<div class="orn text' + (o.id === selectedOrn ? ' selected' : '') + '" data-orn="' + o.id +
      '" style="' + style + 'font-size:' + fs + 'px">' + esc(o.text) + '</div>';
  }).join('');
  layer.querySelectorAll('.orn').forEach(function(node){
    node.addEventListener('pointerdown', function(ev){
      ev.preventDefault();
      selectedOrn = node.dataset.orn;
      var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
      var rect = mon.getBoundingClientRect();
      var startX = ev.clientX, startY = ev.clientY, origX = orn.x, origY = orn.y;
      dragging = true;
      function move(e){
        orn.x = Math.min(0.98, Math.max(0, origX + (e.clientX - startX) / rect.width));
        orn.y = Math.min(0.98, Math.max(0, origY + (e.clientY - startY) / rect.height));
        node.style.left = (orn.x * 100) + '%';
        node.style.top = (orn.y * 100) + '%';
      }
      function up(){
        dragging = false;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        saveOrnaments();
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      renderOrnPanel();
    });
  });
  el('ornList').innerHTML = state.program.ornaments.map(function(o){
    return '<div class="item"><div class="grow">' + esc(o.kind === 'text' ? o.text : o.file) +
      (o.hidden ? ' <span class="muted">(sembunyi)</span>' : '') + '</div>' +
      '<button class="small" data-sel-orn="' + o.id + '">Pilih</button></div>';
  }).join('');
  document.querySelectorAll('[data-sel-orn]').forEach(function(b){
    b.onclick = function(){ selectedOrn = b.dataset.selOrn; renderOrnaments(); renderOrnPanel(); };
  });
  renderOrnPanel();
}
function saveOrnaments(){ postProgram({ornaments: state.program.ornaments}); }
function renderOrnPanel(){
  var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
  el('ornPanel').classList.toggle('hidden', !orn);
  if (!orn) return;
  el('ornText').value = orn.kind === 'text' ? orn.text : '';
  el('ornText').disabled = orn.kind !== 'text';
  var size = el('ornSize');
  if (orn.kind === 'image') { size.min = 0.03; size.max = 0.9; size.step = 0.01; }
  else { size.min = 12; size.max = 140; size.step = 1; }
  size.value = orn.size;
  el('ornOpacity').value = orn.opacity;
  el('ornHide').textContent = orn.hidden ? 'Tampilkan' : 'Sembunyikan';
}
el('ornText').onchange = function(){
  var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
  if (orn) { orn.text = this.value; saveOrnaments(); }
};
el('ornSize').onchange = function(){
  var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
  if (orn) { orn.size = Number(this.value); saveOrnaments(); }
};
el('ornOpacity').onchange = function(){
  var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
  if (orn) { orn.opacity = Number(this.value); saveOrnaments(); }
};
el('ornHide').onclick = function(){
  var orn = state.program.ornaments.find(function(o){ return o.id === selectedOrn; });
  if (orn) { orn.hidden = !orn.hidden; saveOrnaments(); }
};
el('ornDelete').onclick = function(){
  state.program.ornaments = state.program.ornaments.filter(function(o){ return o.id !== selectedOrn; });
  selectedOrn = null; saveOrnaments();
};
el('addTextOrn').onclick = function(){
  state.program.ornaments.push({kind:'text', text:'Teks ornamen', x:0.05, y:0.05, size:40, opacity:1, hidden:false});
  saveOrnaments();
};
el('addImgBtn').onclick = function(){ el('ornImgFile').click(); };
el('ornImgFile').onchange = async function(){
  var file = this.files[0]; if (!file) return;
  var res = await fetch('/api/upload?type=image&name=' + encodeURIComponent(file.name),
    {method:'POST', body: await file.arrayBuffer()});
  var data = await res.json();
  if (!res.ok) return alert(data.error || 'Upload gagal');
  state.program.ornaments.push({kind:'image', file:data.file, x:0.7, y:0.05, size:0.18, opacity:1, hidden:false});
  saveOrnaments();
};

// ----- form sumber -----
function setSourceKind(kind){
  sourceKind = kind;
  el('tabManual').classList.toggle('on', kind === 'manual');
  el('tabRelay').classList.toggle('on', kind === 'relay');
  el('manualFields').classList.toggle('hidden', kind !== 'manual');
  el('relayFields').classList.toggle('hidden', kind !== 'relay');
}
el('tabManual').onclick = function(){ setSourceKind('manual'); };
el('tabRelay').onclick = function(){ setSourceKind('relay'); };
function resetSourceForm(){
  el('srcId').value = ''; el('sourceForm').reset();
  el('sourceFormTitle').textContent = 'Tambah Sumber';
  el('srcCancel').classList.add('hidden');
}
el('srcCancel').onclick = resetSourceForm;
function editSource(id){
  var s = sourceById(id); if (!s) return;
  resetSourceForm();
  el('srcId').value = s.id; el('srcName').value = s.name;
  el('sourceFormTitle').textContent = 'Edit Sumber';
  el('srcCancel').classList.remove('hidden');
  setSourceKind(s.kind === 'relay' ? 'relay' : 'manual');
  if (s.kind === 'relay') {
    el('srcHost').value = s.relay.host; el('srcCam').value = s.relay.cam;
    el('srcUser').value = s.relay.user; el('srcPass').value = '';
  } else {
    el('srcInput').value = s.inputUrl; el('srcPreview').value = s.previewUrl; el('srcWhep').value = s.whepUrl;
  }
  el('srcName').focus();
}
el('sourceForm').onsubmit = async function(ev){
  ev.preventDefault();
  var id = el('srcId').value;
  var body = sourceKind === 'relay'
    ? {kind:'relay', name: el('srcName').value, host: el('srcHost').value, cam: el('srcCam').value,
       user: el('srcUser').value, pass: el('srcPass').value}
    : {kind:'manual', name: el('srcName').value, inputUrl: el('srcInput').value,
       previewUrl: el('srcPreview').value, whepUrl: el('srcWhep').value};
  try {
    await api(id ? '/api/sources/' + id : '/api/sources',
      {method: id ? 'PUT' : 'POST', body: JSON.stringify(body)});
    resetSourceForm(); refresh();
  } catch (e) { alert(e.message); }
};

// ----- form tujuan -----
function resetDestForm(){
  el('dstId').value = ''; el('destForm').reset();
  el('destFormTitle').textContent = 'Tujuan Live';
  el('dstCancel').classList.add('hidden');
}
el('dstCancel').onclick = resetDestForm;
function editDest(id){
  var d = state.destinations.find(function(x){ return x.id === id; }); if (!d) return;
  resetDestForm();
  el('dstId').value = d.id; el('dstName').value = d.name; el('dstUrl').value = d.url; el('dstKey').value = '';
  el('destFormTitle').textContent = 'Edit Tujuan';
  el('dstCancel').classList.remove('hidden');
}
el('destForm').onsubmit = async function(ev){
  ev.preventDefault();
  var id = el('dstId').value;
  try {
    await api(id ? '/api/destinations/' + id : '/api/destinations',
      {method: id ? 'PUT' : 'POST', body: JSON.stringify({
        name: el('dstName').value, url: el('dstUrl').value, key: el('dstKey').value})});
    resetDestForm(); refresh();
  } catch (e) { alert(e.message); }
};

// ----- kontrol program -----
el('layoutSel').onchange = function(){ postProgram({layout: this.value}); };
el('qualitySel').onchange = function(){ postProgram({quality: this.value}); };
el('effectSel').onchange = function(){ postProgram({effect: this.value}); };
el('micSel').onchange = function(){ postProgram({micId: this.value}); };
el('cutBtn').onclick = function(){
  var p = state.program;
  if (p.previewId) postProgram({mainId: p.previewId, previewId: p.mainId,
    layout: (p.layout === 'scene' || p.layout === 'ad') ? 'full' : p.layout});
};
el('liveBtn').onclick = async function(){
  try {
    var d = await api(state.live.running ? '/api/live/stop' : '/api/live/start', {method:'POST', body:'{}'});
    state = d.state; render();
  } catch (e) { alert(e.message); refresh(); }
};
el('adAuto').onchange = function(){ postProgram({adAuto: this.checked}); };
el('adPlay').onclick = function(){ postProgram({layout:'ad'}); };
el('adBack').onclick = function(){ postProgram({layout:'full'}); };
el('adForm').onsubmit = async function(ev){
  ev.preventDefault();
  var file = el('adFile').files[0];
  if (!file) return alert('Pilih file video dulu.');
  var res = await fetch('/api/upload?type=ad&name=' + encodeURIComponent(file.name),
    {method:'POST', body: await file.arrayBuffer()});
  var data = await res.json();
  if (!res.ok) return alert(data.error || 'Upload gagal');
  refresh();
};

// ----- auth & init -----
async function refresh(){
  try { state = await api('/api/state'); render(); } catch (e) { /* sesi habis */ showAuth(false); }
}
function showAuth(needsSetup){
  el('app').classList.add('hidden');
  el('auth').classList.remove('hidden');
  el('authTitle').textContent = needsSetup ? 'Buat Akun Admin' : 'Login Switcher';
  el('authHint').textContent = needsSetup
    ? 'Pertama kali jalan: buat akun admin untuk switcher ini.'
    : 'Masuk untuk mengatur switcher.';
  el('authBtn').textContent = needsSetup ? 'Buat Akun & Masuk' : 'Login';
  el('authForm').dataset.mode = needsSetup ? 'setup' : 'login';
}
el('authForm').onsubmit = async function(ev){
  ev.preventDefault();
  var mode = this.dataset.mode;
  try {
    await api(mode === 'setup' ? '/api/setup' : '/api/login', {method:'POST', body: JSON.stringify({
      username: el('authUser').value, password: el('authPass').value})});
    init();
  } catch (e) { el('authErr').textContent = e.message; }
};
el('logoutBtn').onclick = async function(){
  await api('/api/logout', {method:'POST', body:'{}'});
  showAuth(false);
};
async function init(){
  var me = await api('/api/me');
  if (!me.user) return showAuth(me.needsSetup);
  el('auth').classList.add('hidden');
  el('app').classList.remove('hidden');
  el('who').textContent = me.user;
  state = await api('/api/state');
  el('qualitySel').innerHTML = state.qualities.map(function(q){
    return '<option value="' + q.id + '">' + esc(q.label) + '</option>'; }).join('');
  el('effectSel').innerHTML = state.effects.map(function(e){
    return '<option value="' + e + '">' + esc(e) + '</option>'; }).join('');
  render();
}
init();
setInterval(function(){
  if (!el('app').classList.contains('hidden')) refresh();
}, 4000);
</script>
</body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname.startsWith('/uploads/')) return serveUpload(req, res, url);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(PAGE);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Tidak ditemukan');
  } catch (err) {
    log('Error: ' + err.message);
    if (!res.headersSent) sendJson(res, 500, { error: 'Kesalahan server: ' + err.message });
  }
});
server.listen(PORT, HOST, () => {
  log('Switcher jalan di http://' + HOST + ':' + PORT + ' (data: ' + SETTINGS_FILE + ')');
  setTimeout(probeAll, 1000);
  setInterval(probeAll, 15000);
});
process.on('SIGINT', () => { stopProgram(); process.exit(0); });
process.on('SIGTERM', () => { stopProgram(); process.exit(0); });
