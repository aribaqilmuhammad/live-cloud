'use strict';

/*
 * Live Cloud Relay dashboard.
 *
 * This process is intentionally only the control/auth companion for MediaMTX.
 * It does not switch, transcode, record, or publish to YouTube/social media.
 * Daily settings live in data/settings.json and are edited from the web UI.
 * Environment variables are bootstrap-only (bind address, port, data dir,
 * and the local MediaMTX API URL).
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const HOST = process.env.RELAY_HOST || '127.0.0.1';
const PORT = Number(process.env.RELAY_PORT || 8899);
const DATA_DIR = process.env.RELAY_DATA_DIR || path.join(__dirname, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const MEDIAMTX_API_URL = (process.env.MEDIAMTX_API_URL || 'http://127.0.0.1:9997').replace(/\/+$/, '');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const HOST_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/;

const sessions = new Map(); // session id -> { username, csrf, expiresAt }
const loginAttempts = new Map(); // ip -> { count, resetAt }

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function makeCredential(slug, kind) {
  return {
    user: `${kind === 'publish' ? 'pub' : 'read'}_${slug}`,
    pass: randomToken(24),
  };
}

function defaultSettings() {
  const cameras = [];
  for (let i = 1; i <= 10; i += 1) {
    const slug = `cam${i}`;
    cameras.push({
      slug,
      label: `Kamera ${i}`,
      custom: false,
      publish: makeCredential(slug, 'publish'),
      read: makeCredential(slug, 'read'),
    });
  }
  return {
    version: 1,
    admin: null,
    publicHost: 'localhost',
    useHttps: false,
    cameras,
  };
}

function normalizeCredential(value, slug, kind) {
  if (value && typeof value.user === 'string' && typeof value.pass === 'string' && value.pass) {
    return { user: value.user, pass: value.pass };
  }
  return makeCredential(slug, kind);
}

function normalizeSettings(input) {
  const base = defaultSettings();
  const settings = { ...base, ...(input && typeof input === 'object' ? input : {}) };
  settings.publicHost = typeof settings.publicHost === 'string' && HOST_RE.test(settings.publicHost)
    ? settings.publicHost
    : 'localhost';
  settings.useHttps = Boolean(settings.useHttps);
  if (!settings.admin || typeof settings.admin.username !== 'string' || typeof settings.admin.passwordHash !== 'string') {
    settings.admin = null;
  }

  const seen = new Set();
  const cameras = [];
  const source = Array.isArray(settings.cameras) ? settings.cameras : base.cameras;
  for (const item of source) {
    if (!item || typeof item.slug !== 'string' || !SLUG_RE.test(item.slug) || seen.has(item.slug)) continue;
    seen.add(item.slug);
    cameras.push({
      slug: item.slug,
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 60) : item.slug,
      custom: Boolean(item.custom),
      publish: normalizeCredential(item.publish, item.slug, 'publish'),
      read: normalizeCredential(item.read, item.slug, 'read'),
    });
  }
  for (const camera of base.cameras) {
    if (!seen.has(camera.slug)) cameras.push(camera);
  }
  cameras.sort((a, b) => {
    const am = /^cam(\d+)$/.exec(a.slug);
    const bm = /^cam(\d+)$/.exec(b.slug);
    if (am && bm) return Number(am[1]) - Number(bm[1]);
    if (am) return -1;
    if (bm) return 1;
    return a.slug.localeCompare(b.slug);
  });
  settings.cameras = cameras;
  return settings;
}

function saveSettings() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${SETTINGS_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, SETTINGS_FILE);
  fs.chmodSync(SETTINGS_FILE, 0o600);
}

function loadSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return normalizeSettings(parsed);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`Settings tidak bisa dibaca (${error.message}); memakai settings baru.`);
    }
    return defaultSettings();
  }
}

let settings = loadSettings();
saveSettings();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64url');
  return `scrypt$16384$8$1$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, n, r, p, salt, expected] = String(stored).split('$');
    if (scheme !== 'scrypt' || !salt || !expected) return false;
    const actual = crypto.scryptSync(password, salt, 64, {
      N: Number(n), r: Number(r), p: Number(p),
    });
    const expectedBuffer = Buffer.from(expected, 'base64url');
    return actual.length === expectedBuffer.length && crypto.timingSafeEqual(actual, expectedBuffer);
  } catch (_) {
    return false;
  }
}

function safeEqual(a, b) {
  const aa = crypto.createHash('sha256').update(String(a || '')).digest();
  const bb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(aa, bb);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

function getSession(req) {
  const id = parseCookies(req).relay_session;
  if (!id) return null;
  const session = sessions.get(id);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(id);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { id, ...session };
}

function isHttpsRequest(req) {
  return settings.useHttps || req.headers['x-forwarded-proto'] === 'https';
}

function setSessionCookie(req, res, id) {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `relay_session=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
}

function clearSessionCookie(req, res) {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `relay_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

function createSession(req, res, username) {
  const id = randomToken(32);
  const csrf = randomToken(24);
  sessions.set(id, { username, csrf, expiresAt: Date.now() + SESSION_TTL_MS });
  setSessionCookie(req, res, id);
  return { id, username, csrf };
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self' http: https:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
}

function send(res, status, body, contentType = 'text/html; charset=utf-8') {
  securityHeaders(res);
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
}

function redirect(res, location) {
  securityHeaders(res);
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('Body terlalu besar');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  const type = String(req.headers['content-type'] || '');
  if (type.includes('application/json')) return text ? JSON.parse(text) : {};
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
  return text ? JSON.parse(text) : {};
}

function requireAdmin(req, res) {
  if (!settings.admin) {
    redirect(res, '/setup');
    return null;
  }
  const session = getSession(req);
  if (!session) {
    redirect(res, '/login');
    return null;
  }
  return session;
}

function requireAdminApi(req, res) {
  const session = getSession(req);
  if (!settings.admin || !session) {
    sendJson(res, 401, { ok: false, error: 'Login diperlukan' });
    return null;
  }
  return session;
}

function checkCsrf(req, res, session) {
  if (!safeEqual(req.headers['x-csrf-token'], session.csrf)) {
    sendJson(res, 403, { ok: false, error: 'CSRF token tidak valid' });
    return false;
  }
  return true;
}

function cameraBySlug(slug) {
  return settings.cameras.find((camera) => camera.slug === slug) || null;
}

function linksFor(camera) {
  const host = settings.publicHost;
  const slug = encodeURIComponent(camera.slug);
  const pubUser = encodeURIComponent(camera.publish.user);
  const pubPass = encodeURIComponent(camera.publish.pass);
  const readUser = encodeURIComponent(camera.read.user);
  const readPass = encodeURIComponent(camera.read.pass);
  const webBase = settings.useHttps ? `https://${host}` : `http://${host}`;
  const whip = settings.useHttps
    ? `${webBase}/webrtc/${slug}/whip?user=${pubUser}&pass=${pubPass}`
    : `${webBase}:8889/${slug}/whip?user=${pubUser}&pass=${pubPass}`;
  const whep = settings.useHttps
    ? `${webBase}/webrtc/${slug}/whep?user=${readUser}&pass=${readPass}`
    : `${webBase}:8889/${slug}/whep?user=${readUser}&pass=${readPass}`;
  const hls = settings.useHttps
    ? `${webBase}/hls/${slug}/index.m3u8?user=${readUser}&pass=${readPass}`
    : `${webBase}:8888/${slug}/index.m3u8?user=${readUser}&pass=${readPass}`;

  return [
    { group: 'Publish — masuk ke relay', label: 'WHIP (browser / encoder WebRTC)', value: whip },
    { group: 'Publish — masuk ke relay', label: 'SRT publish', value: `srt://${host}:8890?streamid=publish:${camera.slug}:${camera.publish.user}:${camera.publish.pass}` },
    { group: 'Publish — masuk ke relay', label: 'SRTLA publish (profile srtla aktif)', value: `srtla://${host}:5000?streamid=publish:${camera.slug}:${camera.publish.user}:${camera.publish.pass}` },
    { group: 'Publish — masuk ke relay', label: 'RTMP publish', value: `rtmp://${host}:1935/${slug}?user=${pubUser}&pass=${pubPass}` },
    { group: 'Read — ambil dari relay', label: 'WHEP (switcher WebRTC)', value: whep },
    { group: 'Read — ambil dari relay', label: 'SRT read (OBS / switcher)', value: `srt://${host}:8890?streamid=read:${camera.slug}:${camera.read.user}:${camera.read.pass}` },
    { group: 'Read — ambil dari relay', label: 'RTMP read', value: `rtmp://${host}:1935/${slug}?user=${readUser}&pass=${readPass}` },
    { group: 'Read — ambil dari relay', label: 'RTSP read', value: `rtsp://${readUser}:${readPass}@${host}:8554/${slug}` },
    { group: 'Read — ambil dari relay', label: 'HLS read', value: hls },
  ];
}

async function mediaMtxStatus() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const response = await fetch(`${MEDIAMTX_API_URL}/v3/paths/list?itemsPerPage=1000`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`MediaMTX API ${response.status}`);
    const body = await response.json();
    const paths = new Map();
    for (const item of Array.isArray(body.items) ? body.items : []) {
      paths.set(item.name, {
        online: Boolean(item.ready),
        sourceType: item.source?.type || null,
        tracks: Array.isArray(item.tracks) ? item.tracks : [],
        readers: Array.isArray(item.readers) ? item.readers.length : 0,
        bytesReceived: Number(item.bytesReceived || 0),
        bytesSent: Number(item.bytesSent || 0),
        readyTime: item.readyTime || null,
      });
    }
    return { ok: true, paths };
  } catch (error) {
    return { ok: false, error: error.message, paths: new Map() };
  } finally {
    clearTimeout(timer);
  }
}

function layout(title, body, session) {
  const csrf = session ? `<meta name="csrf-token" content="${escapeHtml(session.csrf)}">` : '';
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — Live Cloud Relay</title>
${csrf}
<style>
  :root{color-scheme:dark;--bg:#0b0f16;--panel:#121925;--panel2:#0f1622;--line:#263244;--text:#eef3f8;--muted:#9fb0c3;--accent:#38bdf8;--green:#4ade80;--red:#fb7185;--yellow:#fbbf24}
  *{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
  a{color:var(--accent)} header{position:sticky;top:0;z-index:5;background:rgba(11,15,22,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
  .bar{max-width:1240px;margin:auto;padding:12px 18px;display:flex;align-items:center;gap:14px}.bar strong{font-size:18px}.bar .spacer{flex:1}
  main{max-width:1240px;margin:auto;padding:22px 18px 48px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px}.card h2,.card h3{margin:0 0 8px}.muted{color:var(--muted)}
  .row{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.spacer{flex:1}.badge{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:12px;color:var(--muted)}
  .dot{width:8px;height:8px;border-radius:50%;background:#64748b}.online .dot{background:var(--green)}.offline .dot{background:var(--red)}.unknown .dot{background:var(--yellow)}
  label{display:block;margin:12px 0 5px;color:var(--muted);font-size:13px} input,select{width:100%;background:#0a101a;color:var(--text);border:1px solid var(--line);border-radius:10px;padding:9px 11px}
  button,.button{display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);background:#182335;color:var(--text);border-radius:10px;padding:8px 12px;cursor:pointer;text-decoration:none;font:inherit}
  button:hover,.button:hover{border-color:var(--accent)} button.primary{background:#075985;border-color:#0284c7} button.danger{background:#3b1220;border-color:#7f1d2d}
  button.small{padding:5px 9px;font-size:13px}.linkrow{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;margin:8px 0}
  code{display:block;overflow:auto;white-space:nowrap;background:#080d15;border:1px solid #1d293a;border-radius:9px;padding:8px 10px;color:#c7e7ff;font-size:12px}
  details{margin-top:12px}summary{cursor:pointer;color:var(--accent)}.notice{border:1px solid #155e75;background:#082f3d;border-radius:12px;padding:12px 14px;margin:14px 0}
  .error{border-color:#7f1d2d;background:#2b0d16}.auth{max-width:440px;margin:8vh auto}.check{display:flex;gap:9px;align-items:center;margin-top:14px}.check input{width:auto}
  .quick{border:1px solid #155e75;background:#082f3d;border-radius:12px;padding:12px;margin:12px 0}.quick h4{margin:0 0 6px}.quick .row{margin-top:8px}.toolbar{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-bottom:14px}.statusline{min-height:24px;color:var(--muted);font-size:13px}
  video{width:100%;aspect-ratio:16/9;background:#000;border-radius:14px;object-fit:cover}.camera-shell{max-width:980px;margin:auto}
  @media(max-width:640px){main{padding:16px 12px 36px}.grid{grid-template-columns:1fr}.linkrow{grid-template-columns:1fr}}
</style>
</head>
<body>${body}</body>
</html>`;
}

function header(session) {
  return `<header><div class="bar"><strong>Live Cloud Relay</strong><span class="muted">VPS hanya jembatan kamera</span><span class="spacer"></span>
  <a class="button small" href="/kamera">Kamera HP</a>
  ${session ? `<span class="muted">${escapeHtml(session.username)}</span><button class="small" id="logout">Keluar</button>` : '<a class="button small" href="/login">Login</a>'}
  </div></header>`;
}

function authPage(mode, error = '') {
  const setup = mode === 'setup';
  const body = `${header(null)}<main><section class="card auth">
    <h2>${setup ? 'Setup pertama' : 'Login relay'}</h2>
    <p class="muted">${setup ? 'Buat akun admin dashboard. Pengaturan berikutnya dilakukan dari aplikasi ini, bukan .env.' : 'Masuk untuk melihat link kamera dan mengatur relay.'}</p>
    ${error ? `<div class="notice error">${escapeHtml(error)}</div>` : ''}
    <form method="post" action="${setup ? '/setup' : '/login'}">
      <label for="username">Username</label>
      <input id="username" name="username" autocomplete="username" value="admin" required>
      <label for="password">Password ${setup ? '(minimal 10 karakter)' : ''}</label>
      <input id="password" name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required>
      ${setup ? `<label for="publicHost">Public host / domain VPS (tanpa https:// dan tanpa port)</label>
      <input id="publicHost" name="publicHost" placeholder="relay.example.com" value="${escapeHtml(settings.publicHost)}">
      <label class="check"><input type="checkbox" name="useHttps" value="1"> Dashboard & WHIP/WHEP/HLS lewat HTTPS Caddy</label>` : ''}
      <p><button class="primary" type="submit">${setup ? 'Buat admin & masuk' : 'Masuk'}</button></p>
    </form>
  </section></main>`;
  return layout(setup ? 'Setup' : 'Login', body, null);
}

function dashboardPage(session) {
  const cards = settings.cameras.map((camera) => {
    const links = linksFor(camera);
    let lastGroup = '';
    const linkHtml = links.map((link) => {
      const group = link.group !== lastGroup ? `<h4 class="muted">${escapeHtml(link.group)}</h4>` : '';
      lastGroup = link.group;
      return `${group}<div class="muted">${escapeHtml(link.label)}</div><div class="linkrow"><code>${escapeHtml(link.value)}</code><button class="small copy" data-copy="${escapeHtml(link.value)}">Salin</button></div>`;
    }).join('');
    return `<article class="card" data-camera="${escapeHtml(camera.slug)}">
      <div class="row"><h3>${escapeHtml(camera.label)}</h3><code style="display:inline-block;padding:2px 8px">${escapeHtml(camera.slug)}</code><span class="spacer"></span>
      <span class="badge unknown" data-status><span class="dot"></span><span>cek status…</span></span></div>
      <div class="statusline" data-detail>Menunggu MediaMTX API…</div>
      <div class="row">
        <a class="button small" href="/kamera?cam=${encodeURIComponent(camera.slug)}">Buka kamera HP</a>
        <button class="small rotate" data-slug="${escapeHtml(camera.slug)}" data-kind="publish">Rotate publish</button>
        <button class="small rotate" data-slug="${escapeHtml(camera.slug)}" data-kind="read">Rotate read</button>
        ${camera.custom ? `<button class="small danger delete-camera" data-slug="${escapeHtml(camera.slug)}">Hapus</button>` : ''}
      </div>
      <section class="quick">
        <h4>Sambungkan cepat</h4>
        <div class="muted">HP: salin link kamera, buka di HP, lalu tempel password HP. OBS/Switcher: salin link OBS atau password read.</div>
        <div class="row">
          <button class="small primary copy" data-copy-path="/kamera?cam=${encodeURIComponent(camera.slug)}">Salin link kamera HP</button>
          <button class="small primary copy" data-copy="${escapeHtml(camera.publish.pass)}">Salin password HP</button>
          <button class="small copy" data-copy="${escapeHtml(links.find((link) => link.label.startsWith('RTSP read')).value)}">Salin link OBS (RTSP)</button>
          <button class="small copy" data-copy="${escapeHtml(links.find((link) => link.label.startsWith('HLS read')).value)}">Salin link OBS (HLS)</button>
          <button class="small copy" data-copy="${escapeHtml(camera.read.pass)}">Salin password OBS/Switcher</button>
        </div>
      </section>
      <details><summary>Link publish & read lengkap</summary>${linkHtml}</details>
    </article>`;
  }).join('');

  const body = `${header(session)}<main>
    <div class="notice"><strong>Relay saja.</strong> Switcher/OBS mengambil link read tiap kamera dan memegang layout, ornamen, tujuan live, serta stream key platform. VPS ini tidak mengirim ke YouTube/medsos.</div>
    <section class="toolbar">
      <form class="card" id="settings-form">
        <h3>Pengaturan relay</h3>
        <label for="publicHost">Public host / domain (tanpa scheme & port)</label>
        <input id="publicHost" name="publicHost" value="${escapeHtml(settings.publicHost)}" required>
        <label class="check"><input id="useHttps" type="checkbox" ${settings.useHttps ? 'checked' : ''}> HTTPS via Caddy untuk dashboard, WHIP/WHEP, HLS</label>
        <p class="muted">SRT, RTMP, dan RTSP tetap memakai port masing-masing pada host yang sama.</p>
        <button class="primary" type="submit">Simpan pengaturan</button>
        <span class="muted" id="settings-result"></span>
      </form>
      <form class="card" id="add-camera-form">
        <h3>Tambah kamera custom</h3>
        <label for="slug">Slug</label>
        <input id="slug" name="slug" placeholder="panggung" pattern="[a-z0-9][a-z0-9_-]{0,31}" required>
        <label for="label">Nama tampil</label>
        <input id="label" name="label" placeholder="Kamera panggung">
        <p><button class="primary" type="submit">Tambah kamera</button></p>
        <span class="muted" id="add-result"></span>
      </form>
      <form class="card" id="password-form">
        <h3>Ganti password admin</h3>
        <label for="currentPassword">Password sekarang</label>
        <input id="currentPassword" type="password" autocomplete="current-password" required>
        <label for="newPassword">Password baru (minimal 10 karakter)</label>
        <input id="newPassword" type="password" autocomplete="new-password" required>
        <p><button type="submit">Ganti password</button></p>
        <span class="muted" id="password-result"></span>
      </form>
    </section>
    <div class="row"><h2>Kamera</h2><span class="spacer"></span><span class="muted" id="api-status">Status MediaMTX: cek…</span><button class="small" id="refresh">Refresh</button></div>
    <section class="grid">${cards}</section>
  </main>
  <script>
    const csrf = document.querySelector('meta[name="csrf-token"]').content;
    async function api(url, options) {
      const response = await fetch(url, Object.assign({headers:{'Content-Type':'application/json','X-CSRF-Token':csrf}}, options || {}));
      const data = await response.json().catch(function(){ return {}; });
      if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));
      return data;
    }
    async function refreshStatus() {
      try {
        const data = await api('/api/status');
        document.getElementById('api-status').textContent = data.mediaMtxOk ? 'Status MediaMTX: terhubung' : 'Status MediaMTX: API tidak terjangkau';
        data.cameras.forEach(function(camera) {
          const card = document.querySelector('[data-camera="' + camera.slug + '"]');
          if (!card) return;
          const badge = card.querySelector('[data-status]');
          badge.className = 'badge ' + (!data.mediaMtxOk ? 'unknown' : camera.online ? 'online' : 'offline');
          badge.innerHTML = '<span class="dot"></span><span>' + (!data.mediaMtxOk ? 'tidak diketahui' : camera.online ? 'online' : 'offline') + '</span>';
          card.querySelector('[data-detail]').textContent = camera.online
            ? ('Sumber: ' + (camera.sourceType || '-') + ' · Track: ' + (camera.tracks.join(', ') || '-') + ' · Reader: ' + camera.readers)
            : 'Belum ada publisher aktif.';
        });
      } catch (error) {
        document.getElementById('api-status').textContent = 'Status gagal: ' + error.message;
      }
    }
    document.getElementById('refresh').addEventListener('click', refreshStatus);
    document.getElementById('logout').addEventListener('click', async function() {
      await api('/logout', {method:'POST', body:'{}'});
      location.href = '/login';
    });
    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
      }
    }
    document.querySelectorAll('.copy').forEach(function(button) {
      button.addEventListener('click', async function() {
        const text = button.dataset.copyPath ? (location.origin + button.dataset.copyPath) : button.dataset.copy;
        const ok = await copyText(text);
        const old = button.textContent; button.textContent = ok ? 'Tersalin' : 'Gagal menyalin';
        setTimeout(function(){ button.textContent = old; }, 1400);
      });
    });
    document.querySelectorAll('.rotate').forEach(function(button) {
      button.addEventListener('click', async function() {
        if (!confirm('Rotate kredensial ' + button.dataset.kind + ' untuk ' + button.dataset.slug + '? Link lama langsung tidak berlaku.')) return;
        await api('/api/cameras/' + encodeURIComponent(button.dataset.slug) + '/rotate', {method:'POST', body:JSON.stringify({kind:button.dataset.kind})});
        location.reload();
      });
    });
    document.querySelectorAll('.delete-camera').forEach(function(button) {
      button.addEventListener('click', async function() {
        if (!confirm('Hapus kamera custom ' + button.dataset.slug + '?')) return;
        await api('/api/cameras/' + encodeURIComponent(button.dataset.slug) + '/delete', {method:'POST', body:'{}'});
        location.reload();
      });
    });
    document.getElementById('settings-form').addEventListener('submit', async function(event) {
      event.preventDefault();
      const result = document.getElementById('settings-result');
      try {
        await api('/api/settings', {method:'POST', body:JSON.stringify({
          publicHost: document.getElementById('publicHost').value.trim(),
          useHttps: document.getElementById('useHttps').checked
        })});
        result.textContent = 'Tersimpan, memuat ulang…'; location.reload();
      } catch (error) { result.textContent = error.message; }
    });
    document.getElementById('add-camera-form').addEventListener('submit', async function(event) {
      event.preventDefault();
      const result = document.getElementById('add-result');
      try {
        await api('/api/cameras', {method:'POST', body:JSON.stringify({
          slug: document.getElementById('slug').value.trim().toLowerCase(),
          label: document.getElementById('label').value.trim()
        })});
        location.reload();
      } catch (error) { result.textContent = error.message; }
    });
    document.getElementById('password-form').addEventListener('submit', async function(event) {
      event.preventDefault();
      const result = document.getElementById('password-result');
      try {
        await api('/api/admin/password', {method:'POST', body:JSON.stringify({
          currentPassword: document.getElementById('currentPassword').value,
          newPassword: document.getElementById('newPassword').value
        })});
        result.textContent = 'Password diganti.';
        event.target.reset();
      } catch (error) { result.textContent = error.message; }
    });
    refreshStatus();
    setInterval(refreshStatus, 5000);
  </script>`;
  return layout('Dashboard', body, session);
}

function cameraPage(session, selected) {
  const options = settings.cameras.map((camera) => (
    `<option value="${escapeHtml(camera.slug)}" ${camera.slug === selected ? 'selected' : ''}>${escapeHtml(camera.label)} (${escapeHtml(camera.slug)})</option>`
  )).join('');
  const body = `${header(session)}<main><section class="camera-shell">
    <div class="row"><h2>Kamera HP → Relay</h2><span class="spacer"></span><span class="badge unknown" id="state"><span class="dot"></span><span>belum mulai</span></span></div>
    <p class="muted">Putar HP landscape. Halaman ini hanya publish gambar ke relay lewat WHIP; switcher/OBS mengambil link read-nya.</p>
    <video id="preview" autoplay muted playsinline></video>
    <div class="notice" id="hint">Tekan “Nyalakan kamera”, izinkan kamera + mic, lalu “Mulai publish”.</div>
    <section class="card">
      <label for="camera">Slot kamera</label>
      <select id="camera">${options}</select>
      <label for="customSlug">Slug custom (opsional, mengalahkan pilihan di atas)</label>
      <input id="customSlug" placeholder="panggung" pattern="[a-z0-9][a-z0-9_-]{0,31}">
      <label for="publishPass">Password HP ${session ? '(boleh kosong bila login admin; diambil otomatis)' : '(tempel dari tombol Salin password HP di dashboard)'}</label>
      <input id="publishPass" type="password" autocomplete="off" placeholder="Tempel password HP di sini">
      <div class="row" style="margin-top:14px">
        <button id="enable" class="primary">Nyalakan kamera</button>
        <button id="flip">Balik kamera</button>
        <button id="mute">Mute mic</button>
        <button id="fullscreen">Landscape full</button>
        <span class="spacer"></span>
        <button id="start" class="primary" disabled>Mulai publish</button>
        <button id="stop" class="danger" disabled>Stop</button>
      </div>
      <p class="muted" id="stats"></p>
    </section>
  </section></main>
  <script>
    const loggedIn = ${session ? 'true' : 'false'};
    let stream = null;
    let pc = null;
    let whipLocation = null;
    let facingMode = 'environment';
    let muted = false;
    let statsTimer = null;
    const preview = document.getElementById('preview');
    const hint = document.getElementById('hint');
    const state = document.getElementById('state');

    function slug() {
      return (document.getElementById('customSlug').value.trim() || document.getElementById('camera').value).toLowerCase();
    }
    function setState(text, kind) {
      state.className = 'badge ' + (kind || 'unknown');
      state.innerHTML = '<span class="dot"></span><span>' + text + '</span>';
    }
    function setHint(text) { hint.textContent = text; }
    async function enableCamera() {
      if (stream) stream.getTracks().forEach(function(track){ track.stop(); });
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          aspectRatio: { ideal: 16 / 9 },
          frameRate: { ideal: 30, max: 30 }
        },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      stream.getAudioTracks().forEach(function(track){ track.enabled = !muted; });
      preview.srcObject = stream;
      document.getElementById('start').disabled = false;
      const track = stream.getVideoTracks()[0];
      const settings = track && track.getSettings ? track.getSettings() : {};
      setHint('Kamera siap: ' + (settings.width || '?') + 'x' + (settings.height || '?') + '. Pastikan HP landscape, lalu mulai publish.');
      setState('kamera siap', 'unknown');
      if (pc) await replaceTracks();
    }
    async function replaceTracks() {
      if (!pc || !stream) return;
      const senders = pc.getSenders();
      const video = stream.getVideoTracks()[0];
      const audio = stream.getAudioTracks()[0];
      for (const sender of senders) {
        if (sender.track && sender.track.kind === 'video' && video) await sender.replaceTrack(video);
        if (sender.track && sender.track.kind === 'audio' && audio) await sender.replaceTrack(audio);
      }
    }
    function manualWhipUrl(cameraSlug, user, pass) {
      let base;
      if (location.port === '8899') base = location.protocol + '//' + location.hostname + ':8889';
      else base = location.origin + '/webrtc';
      return base + '/' + encodeURIComponent(cameraSlug) + '/whip?user=' + encodeURIComponent(user) + '&pass=' + encodeURIComponent(pass);
    }
    async function publishConfig(cameraSlug) {
      const manualPass = document.getElementById('publishPass').value.trim();
      if (loggedIn && !manualPass) {
        const response = await fetch('/api/cameras/' + encodeURIComponent(cameraSlug) + '/publish-config');
        const data = await response.json().catch(function(){ return {}; });
        if (!response.ok) throw new Error(data.error || 'Gagal mengambil konfigurasi publish');
        return data;
      }
      if (!manualPass) throw new Error('Isi publish password dari dashboard relay.');
      const user = 'pub_' + cameraSlug;
      return { whipUrl: manualWhipUrl(cameraSlug, user, manualPass), user: user, pass: manualPass };
    }
    function waitIce(pc) {
      if (pc.iceGatheringState === 'complete') return Promise.resolve();
      return new Promise(function(resolve) {
        const timer = setTimeout(resolve, 3500);
        pc.addEventListener('icegatheringstatechange', function() {
          if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
        });
      });
    }
    async function startPublish() {
      const cameraSlug = slug();
      if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(cameraSlug)) throw new Error('Slug kamera tidak valid.');
      if (!stream) await enableCamera();
      const config = await publishConfig(cameraSlug);
      pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pc.onconnectionstatechange = function() {
        setState(pc.connectionState, pc.connectionState === 'connected' ? 'online' : pc.connectionState === 'failed' ? 'offline' : 'unknown');
        if (pc.connectionState === 'connected') setHint('Publish jalan ke slot ' + cameraSlug + '. Switcher/OBS sekarang bisa mengambil link read kamera ini.');
        if (pc.connectionState === 'failed') setHint('Gagal menyambungkan gambar WebRTC. Pastikan HP dan laptop satu Wi-Fi, lalu coba publish lagi. Bila tetap gagal, Wi-Fi mungkin memblokir UDP antar-device.');
      };
      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];
      const videoTransceiver = pc.addTransceiver(videoTrack, { direction: 'sendonly', streams: [stream] });
      if (audioTrack) pc.addTransceiver(audioTrack, { direction: 'sendonly', streams: [stream] });
      try {
        const caps = RTCRtpSender.getCapabilities && RTCRtpSender.getCapabilities('video');
        if (caps && videoTransceiver.setCodecPreferences) {
          const h264 = caps.codecs.filter(function(codec){ return /h264/i.test(codec.mimeType); });
          const rest = caps.codecs.filter(function(codec){ return !/h264/i.test(codec.mimeType); });
          if (h264.length) videoTransceiver.setCodecPreferences(h264.concat(rest));
        }
      } catch (_) {}
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitIce(pc);
      setState('menghubungkan…', 'unknown');
      const response = await fetch(config.whipUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          'Authorization': 'Basic ' + btoa(config.user + ':' + config.pass)
        },
        body: pc.localDescription.sdp
      });
      if (!response.ok) throw new Error('WHIP ditolak HTTP ' + response.status + '. Cek slot, publish password, HTTPS, dan port WebRTC.');
      whipLocation = response.headers.get('Location');
      const answer = await response.text();
      await pc.setRemoteDescription({ type: 'answer', sdp: answer });
      document.getElementById('start').disabled = true;
      document.getElementById('stop').disabled = false;
      document.getElementById('camera').disabled = true;
      document.getElementById('customSlug').disabled = true;
      statsTimer = setInterval(showStats, 2000);
      showStats();
    }
    async function showStats() {
      if (!pc) return;
      let bytes = 0;
      const report = await pc.getStats();
      report.forEach(function(item){ if (item.type === 'outbound-rtp') bytes += item.bytesSent || 0; });
      document.getElementById('stats').textContent = 'Terkirim dari HP: ' + (bytes / 1024 / 1024).toFixed(2) + ' MB · Mic: ' + (muted ? 'mute' : 'nyala');
    }
    async function stopPublish(errorMessage) {
      if (statsTimer) clearInterval(statsTimer);
      statsTimer = null;
      if (whipLocation) {
        try {
          let deleteUrl = new URL(whipLocation, location.href);
          // Di belakang Caddy, MediaMTX mengembalikan Location tanpa prefix /webrtc.
          if (location.port !== '8899' && deleteUrl.origin === location.origin && !deleteUrl.pathname.startsWith('/webrtc/')) {
            deleteUrl.pathname = '/webrtc' + deleteUrl.pathname;
          }
          await fetch(deleteUrl, { method: 'DELETE' });
        } catch (_) {}
      }
      whipLocation = null;
      if (pc) pc.close();
      pc = null;
      document.getElementById('start').disabled = !stream;
      document.getElementById('stop').disabled = true;
      document.getElementById('camera').disabled = false;
      document.getElementById('customSlug').disabled = false;
      document.getElementById('stats').textContent = '';
      setState('berhenti', 'offline');
      setHint(errorMessage ? ('Gagal publish: ' + errorMessage + ' Kamera masih menyala untuk pratinjau.') : 'Publish berhenti. Kamera masih menyala untuk pratinjau.');
    }
    document.getElementById('enable').addEventListener('click', function(){ enableCamera().catch(function(e){ setHint(e.message); setState('gagal kamera', 'offline'); }); });
    document.getElementById('flip').addEventListener('click', function() {
      facingMode = facingMode === 'environment' ? 'user' : 'environment';
      enableCamera().catch(function(e){ setHint(e.message); });
    });
    document.getElementById('mute').addEventListener('click', function() {
      muted = !muted;
      if (stream) stream.getAudioTracks().forEach(function(track){ track.enabled = !muted; });
      this.textContent = muted ? 'Nyalakan mic' : 'Mute mic';
      showStats();
    });
    document.getElementById('fullscreen').addEventListener('click', async function() {
      try {
        await document.documentElement.requestFullscreen();
        if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
      } catch (_) { setHint('Putar HP ke landscape secara manual.'); }
    });
    document.getElementById('start').addEventListener('click', function(){ startPublish().catch(function(e){ setState('gagal publish', 'offline'); stopPublish(e.message); }); });
    document.getElementById('stop').addEventListener('click', function(){ stopPublish(); });
    window.addEventListener('beforeunload', function(){ if (pc) pc.close(); });
  </script>`;
  return layout('Kamera HP', body, session);
}

function isLoopback(req) {
  const ip = String(req.socket.remoteAddress || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function handleMediaAuth(req, res, body) {
  if (!isLoopback(req)) {
    sendJson(res, 403, { ok: false, error: 'Auth relay hanya dari localhost' });
    return;
  }
  const action = String(body.action || '');
  if (['api', 'metrics', 'pprof'].includes(action)) {
    sendJson(res, 200, { ok: true });
    return;
  }
  const slug = String(body.path || '').replace(/^\/+/, '');
  const camera = cameraBySlug(slug);
  if (!camera || !['publish', 'read'].includes(action)) {
    sendJson(res, 401, { ok: false });
    return;
  }
  let user = String(body.user || '');
  let password = String(body.password || '');
  const token = String(body.token || '');
  if ((!user || !password) && typeof body.query === 'string' && body.query) {
    const query = new URLSearchParams(body.query.replace(/^\?/, ''));
    user = user || query.get('user') || '';
    password = password || query.get('pass') || query.get('password') || '';
  }
  const expected = action === 'publish' ? camera.publish : camera.read;
  const ok = (safeEqual(user, expected.user) && safeEqual(password, expected.pass)) || safeEqual(token, expected.pass);
  if (!ok) console.log(`Auth relay ditolak: action=${action} path=${slug} protocol=${String(body.protocol || '-')} user=${user || '-'}`);
  sendJson(res, ok ? 200 : 401, { ok });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { ok: true, setupRequired: !settings.admin, service: 'live-cloud-relay' });
      return;
    }

    if (req.method === 'POST' && pathname === '/auth') {
      handleMediaAuth(req, res, await readBody(req));
      return;
    }

    if (pathname === '/setup') {
      if (settings.admin) { redirect(res, '/login'); return; }
      if (req.method === 'GET') { send(res, 200, authPage('setup')); return; }
      if (req.method === 'POST') {
        const body = await readBody(req);
        const username = String(body.username || 'admin').trim();
        const password = String(body.password || '');
        const publicHost = String(body.publicHost || '').trim();
        if (!username || password.length < 10) {
          send(res, 400, authPage('setup', 'Username wajib diisi dan password minimal 10 karakter.'));
          return;
        }
        if (publicHost && !HOST_RE.test(publicHost)) {
          send(res, 400, authPage('setup', 'Public host tidak valid. Isi domain/IP saja, tanpa https:// dan tanpa port.'));
          return;
        }
        settings.admin = { username, passwordHash: hashPassword(password) };
        if (publicHost) settings.publicHost = publicHost;
        settings.useHttps = body.useHttps === '1' || body.useHttps === true;
        saveSettings();
        createSession(req, res, username);
        redirect(res, '/');
        return;
      }
    }

    if (pathname === '/login') {
      if (!settings.admin) { redirect(res, '/setup'); return; }
      if (req.method === 'GET') {
        if (getSession(req)) redirect(res, '/');
        else send(res, 200, authPage('login'));
        return;
      }
      if (req.method === 'POST') {
        const ip = String(req.socket.remoteAddress || 'unknown');
        const now = Date.now();
        const attempt = loginAttempts.get(ip);
        if (attempt && attempt.resetAt > now && attempt.count >= 10) {
          send(res, 429, authPage('login', 'Terlalu banyak percobaan. Tunggu beberapa menit.'));
          return;
        }
        const body = await readBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (username === settings.admin.username && verifyPassword(password, settings.admin.passwordHash)) {
          loginAttempts.delete(ip);
          createSession(req, res, username);
          redirect(res, '/');
        } else {
          const current = attempt && attempt.resetAt > now ? attempt : { count: 0, resetAt: now + 10 * 60 * 1000 };
          current.count += 1;
          loginAttempts.set(ip, current);
          send(res, 401, authPage('login', 'Username atau password salah.'));
        }
        return;
      }
    }

    if (req.method === 'POST' && pathname === '/logout') {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      sessions.delete(session.id);
      clearSessionCookie(req, res);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && pathname === '/kamera') {
      const selected = SLUG_RE.test(url.searchParams.get('cam') || '') ? url.searchParams.get('cam') : 'cam1';
      send(res, 200, cameraPage(getSession(req), selected));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/session') {
      const session = getSession(req);
      sendJson(res, 200, { ok: true, setupRequired: !settings.admin, authenticated: Boolean(session), username: session?.username || null });
      return;
    }

    if (req.method === 'GET' && pathname === '/') {
      const session = requireAdmin(req, res);
      if (session) send(res, 200, dashboardPage(session));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/status') {
      const session = requireAdminApi(req, res);
      if (!session) return;
      const status = await mediaMtxStatus();
      sendJson(res, 200, {
        ok: true,
        mediaMtxOk: status.ok,
        mediaMtxError: status.ok ? null : status.error,
        cameras: settings.cameras.map((camera) => ({
          slug: camera.slug,
          label: camera.label,
          ...(status.paths.get(camera.slug) || {
            online: false, sourceType: null, tracks: [], readers: 0, bytesReceived: 0, bytesSent: 0, readyTime: null,
          }),
        })),
      });
      return;
    }

    const publishConfigMatch = /^\/api\/cameras\/([^/]+)\/publish-config$/.exec(pathname);
    if (req.method === 'GET' && publishConfigMatch) {
      const session = requireAdminApi(req, res);
      if (!session) return;
      const camera = cameraBySlug(decodeURIComponent(publishConfigMatch[1]));
      if (!camera) { sendJson(res, 404, { ok: false, error: 'Kamera tidak ditemukan' }); return; }
      const whip = linksFor(camera).find((link) => link.label.startsWith('WHIP'));
      sendJson(res, 200, { ok: true, slug: camera.slug, whipUrl: whip.value, user: camera.publish.user, pass: camera.publish.pass });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/settings') {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      const body = await readBody(req);
      const publicHost = String(body.publicHost || '').trim();
      if (!HOST_RE.test(publicHost)) {
        sendJson(res, 400, { ok: false, error: 'Public host tidak valid. Isi domain/IP saja, tanpa scheme dan port.' });
        return;
      }
      settings.publicHost = publicHost;
      settings.useHttps = Boolean(body.useHttps);
      saveSettings();
      sendJson(res, 200, { ok: true, publicHost: settings.publicHost, useHttps: settings.useHttps });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/cameras') {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      const body = await readBody(req);
      const slug = String(body.slug || '').trim().toLowerCase();
      const label = String(body.label || slug).trim().slice(0, 60) || slug;
      if (!SLUG_RE.test(slug)) {
        sendJson(res, 400, { ok: false, error: 'Slug harus huruf kecil/angka, boleh - dan _, maksimal 32 karakter.' });
        return;
      }
      if (cameraBySlug(slug)) {
        sendJson(res, 409, { ok: false, error: 'Slug sudah dipakai.' });
        return;
      }
      settings.cameras.push({
        slug, label, custom: true,
        publish: makeCredential(slug, 'publish'),
        read: makeCredential(slug, 'read'),
      });
      settings = normalizeSettings(settings);
      saveSettings();
      sendJson(res, 201, { ok: true, slug });
      return;
    }

    const rotateMatch = /^\/api\/cameras\/([^/]+)\/rotate$/.exec(pathname);
    if (req.method === 'POST' && rotateMatch) {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      const camera = cameraBySlug(decodeURIComponent(rotateMatch[1]));
      if (!camera) { sendJson(res, 404, { ok: false, error: 'Kamera tidak ditemukan' }); return; }
      const body = await readBody(req);
      const kind = String(body.kind || '');
      if (!['publish', 'read'].includes(kind)) {
        sendJson(res, 400, { ok: false, error: 'kind harus publish atau read' });
        return;
      }
      camera[kind] = makeCredential(camera.slug, kind);
      saveSettings();
      sendJson(res, 200, { ok: true, slug: camera.slug, kind });
      return;
    }

    const deleteMatch = /^\/api\/cameras\/([^/]+)\/delete$/.exec(pathname);
    if (req.method === 'POST' && deleteMatch) {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      const slug = decodeURIComponent(deleteMatch[1]);
      const camera = cameraBySlug(slug);
      if (!camera) { sendJson(res, 404, { ok: false, error: 'Kamera tidak ditemukan' }); return; }
      if (!camera.custom) {
        sendJson(res, 400, { ok: false, error: 'Kamera bawaan cam1-cam10 tidak bisa dihapus.' });
        return;
      }
      settings.cameras = settings.cameras.filter((item) => item.slug !== slug);
      saveSettings();
      sendJson(res, 200, { ok: true, slug });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/admin/password') {
      const session = requireAdminApi(req, res);
      if (!session || !checkCsrf(req, res, session)) return;
      const body = await readBody(req);
      if (!verifyPassword(String(body.currentPassword || ''), settings.admin.passwordHash)) {
        sendJson(res, 401, { ok: false, error: 'Password sekarang salah.' });
        return;
      }
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 10) {
        sendJson(res, 400, { ok: false, error: 'Password baru minimal 10 karakter.' });
        return;
      }
      settings.admin.passwordHash = hashPassword(newPassword);
      saveSettings();
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Tidak ditemukan' });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Kesalahan server relay' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Live Cloud Relay dashboard: http://${HOST}:${PORT}`);
  console.log(`Settings: ${SETTINGS_FILE} (mode 600)`);
  console.log(`MediaMTX API: ${MEDIAMTX_API_URL}`);
});
