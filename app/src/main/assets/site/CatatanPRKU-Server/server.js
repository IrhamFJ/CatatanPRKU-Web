'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const webpush = require('web-push');

try {
  const envText = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'users.json');
const PORT = Number(process.env.PORT || 3000);
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const rateLimits = new Map();
let users = loadUsers();
let pollBusy = false;

function loadUsers() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function saveUsers() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}
function readBody(req, max = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > max) { reject(new Error('Payload terlalu besar.')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('JSON tidak valid.')); }
    });
    req.on('error', reject);
  });
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function deviceKey(req) {
  const id = String(req.headers['x-device-id'] || '');
  return /^[a-f0-9]{64}$/.test(id) ? crypto.createHash('sha256').update(id).digest('hex') : '';
}
function getUser(req, create = false) {
  const key = deviceKey(req);
  if (!key) return null;
  if (!users[key] && create) users[key] = { settings: { waEnabled: false, waNumber: '', fonnteToken: '', telegramEnabled: false, telegramChatId: '' }, tasks: [], pushSubscriptions: [] };
  return key && users[key] ? users[key] : null;
}
function rateLimit(req, key, limit = 90) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const buckets = ['ip:' + ip, key ? 'device:' + key : ''].filter(Boolean);
  for (const id of buckets) {
    const old = rateLimits.get(id) || { start: now, count: 0 };
    if (now - old.start > 60000) { old.start = now; old.count = 0; }
    old.count++; rateLimits.set(id, old);
    if (old.count > (id.startsWith('ip:') ? 240 : limit)) return false;
  }
  return true;
}
function validPhone(phone) { return typeof phone === 'string' && /^62[1-9]\d{7,12}$/.test(phone); }
function validTask(t) {
  return t && typeof t === 'object' && typeof t.id === 'string' && t.id.length > 0 && t.id.length <= 100 &&
    typeof t.subject === 'string' && t.subject.trim().length > 0 && t.subject.length <= 120 &&
    typeof t.note === 'string' && t.note.length <= 2000 && typeof t.deadline === 'string' && Number.isFinite(Date.parse(t.deadline));
}
function taskMessage(task) {
  const when = new Date(task.deadline).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'short' });
  return `⏰ PENGINGAT CATATANPRKU\n\n📚 Mata pelajaran: ${task.subject}\n🗓️ Tenggat: ${when}\n📝 Keterangan: ${task.note || 'Tanpa keterangan'}\n\nAyo kerjakan PR-mu!`;
}
async function sendTelegram(chatId, task) {
  if (!TELEGRAM_BOT_TOKEN) throw new Error('Bot Telegram belum dikonfigurasi oleh pengelola aplikasi.');
  if (!chatId || !/^-?\d{5,20}$/.test(String(chatId))) throw new Error('Telegram Chat ID tidak valid.');
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: taskMessage(task), disable_web_page_preview: true }), signal: AbortSignal.timeout(12000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram HTTP ${response.status}`);
}
async function sendFonnte(token, target, task) {
  if (!token) throw new Error('Token Fonnte belum diisi.');
  if (!validPhone(target)) throw new Error('Nomor WhatsApp harus diawali 62.');
  const body = new URLSearchParams({ target, message: taskMessage(task), countryCode: '62' });
  const response = await fetch('https://api.fonnte.com/send', {
    method: 'POST', headers: { Authorization: token, 'Content-Type': 'application/x-www-form-urlencoded' },
    body, signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.status === false) throw new Error(data.reason || data.detail || `Fonnte HTTP ${response.status}`);
  return data;
}
async function handleApi(req, res, url) {
  if (!sameOrigin(req)) return send(res, 403, { error: 'Origin tidak diizinkan.' });
  const key = deviceKey(req);
  if (url.pathname !== '/api/push/public-key' && !key) return send(res, 400, { error: 'Identitas perangkat tidak valid. Muat ulang aplikasi.' });
  if (!rateLimit(req, key || (req.socket.remoteAddress || 'unknown'))) return send(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

  if (req.method === 'GET' && url.pathname === '/api/bootstrap') {
    if (!users[key] && Object.keys(users).length >= 10000) return send(res, 503, { error: 'Kapasitas pengguna server penuh.' });
    const user = getUser(req, true); saveUsers();
    return send(res, 200, { ok: true, telegramConfigured: !!TELEGRAM_BOT_TOKEN, fonnteConfigured: !!user.settings?.fonnteToken });
  }
  if (req.method === 'GET' && url.pathname === '/api/push/public-key') {
    return VAPID_PUBLIC_KEY ? send(res, 200, { publicKey: VAPID_PUBLIC_KEY }) : send(res, 503, { error: 'Push notification belum dikonfigurasi di server.' });
  }
  if (req.method === 'POST' && url.pathname === '/api/push/subscribe') {
    const user = getUser(req, true);
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return send(res, 503, { error: 'Kunci push belum diatur di server.' });
    const body = await readBody(req, 16384); const sub = body.subscription;
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 2048 || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return send(res, 400, { error: 'Data subscription tidak valid.' });
    user.pushSubscriptions = Array.isArray(user.pushSubscriptions) ? user.pushSubscriptions.filter(x => x.endpoint !== sub.endpoint) : [];
    user.pushSubscriptions.push(sub); if (user.pushSubscriptions.length > 8) user.pushSubscriptions = user.pushSubscriptions.slice(-8);
    saveUsers(); return send(res, 200, { ok: true });
  }
  if (req.method === 'GET' && url.pathname === '/api/me') {
    const user = getUser(req, true); saveUsers();
    return send(res, 200, { ok: true, telegramConfigured: !!TELEGRAM_BOT_TOKEN, fonnteConfigured: !!user.settings?.fonnteToken });
  }
  if (req.method === 'POST' && url.pathname === '/api/reminders/sync') {
    const body = await readBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.tasks) || body.tasks.length > 1000) return send(res, 400, { error: 'Data sinkronisasi tidak valid.' });
    if (body.waEnabled && !validPhone(String(body.waNumber || ''))) return send(res, 400, { error: 'Nomor WhatsApp harus format 62..., tanpa tanda +.' });
    if (body.telegramEnabled && !/^-?\d{5,20}$/.test(String(body.telegramChatId || ''))) return send(res, 400, { error: 'Telegram Chat ID tidak valid.' });
    if (body.fonnteToken !== undefined && body.fonnteToken !== '' && (typeof body.fonnteToken !== 'string' || body.fonnteToken.length < 8 || body.fonnteToken.length > 500)) return send(res, 400, { error: 'Token Fonnte tidak valid.' });
    if (!body.tasks.every(validTask)) return send(res, 400, { error: 'Ada data PR yang tidak valid.' });
    const user = getUser(req, true); const oldSettings = user.settings || {};
    const token = body.clearFonnteToken ? '' : (body.fonnteToken || oldSettings.fonnteToken || '');
    const previous = new Map((user.tasks || []).map(t => [t.id, t]));
    user.settings = { waNumber: String(body.waNumber || ''), waEnabled: !!body.waEnabled, fonnteToken: token,
      telegramChatId: String(body.telegramChatId || ''), telegramEnabled: !!body.telegramEnabled };
    user.tasks = body.tasks.map(t => {
      const old = previous.get(t.id); const same = old && old.deadline === t.deadline && Number(old.resetAt || 0) === Number(t.resetAt || 0);
      return { ...t, waSent: !!(same && old.waSent), telegramSent: !!(same && old.telegramSent), pushSent: !!(same && old.pushSent), waAttemptAt: same ? Number(old.waAttemptAt || 0) : 0, telegramAttemptAt: same ? Number(old.telegramAttemptAt || 0) : 0, lastError: same ? (old.lastError || '') : '' };
    });
    user.updatedAt = Date.now(); saveUsers();
    return send(res, 200, { ok: true, message: 'Jadwal tersinkron.', telegramConfigured: !!TELEGRAM_BOT_TOKEN, telegramReady: !!(user.settings.telegramEnabled && TELEGRAM_BOT_TOKEN), fonnteConfigured: !!token, fonnteReady: !!(user.settings.waEnabled && token) });
  }
  if (req.method === 'POST' && url.pathname === '/api/fonnte/test') {
    const body = await readBody(req, 8192); const user = getUser(req, true); const token = body.token || user.settings?.fonnteToken;
    const target = String(body.target || user.settings?.waNumber || '');
    if (!token || !validPhone(target)) return send(res, 400, { error: 'Token Fonnte dan nomor WhatsApp valid wajib diisi.' });
    const fakeTask = { subject: 'Tes koneksi CatatanPRKU', deadline: new Date(Date.now() + 60000).toISOString(), note: 'Jika pesan ini diterima, koneksi Fonnte berhasil.' };
    try { await sendFonnte(token, target, fakeTask); if (body.token) { user.settings = { ...(user.settings || {}), fonnteToken: body.token, waNumber: target }; saveUsers(); } return send(res, 200, { ok: true, message: 'Permintaan tes dikirim ke Fonnte.' }); }
    catch (error) { return send(res, 502, { error: String(error.message || error).slice(0, 240) }); }
  }
  return send(res, 404, { error: 'Endpoint tidak ditemukan.' });
}
async function sendPushToUser(user, task) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !Array.isArray(user.pushSubscriptions) || !user.pushSubscriptions.length) return false;
  const payload = JSON.stringify({ title: 'Simulasi panggilan CatatanPRKU', body: `Saatnya mengerjakan ${task.subject}. Ketuk notifikasi untuk membuka pengingat.`, url: '/?reminder=' + encodeURIComponent(task.id) });
  const keep = [];
  for (const sub of user.pushSubscriptions) {
    try { await webpush.sendNotification(sub, payload); keep.push(sub); }
    catch (error) { if (error.statusCode !== 404 && error.statusCode !== 410) { keep.push(sub); console.error('Push gagal:', error.message); } }
  }
  user.pushSubscriptions = keep; return true;
}
async function pollReminders() {
  if (pollBusy) return; pollBusy = true;
  try {
    const now = Date.now(); let changed = false;
    for (const user of Object.values(users)) {
      if (!user || !Array.isArray(user.tasks)) continue;
      for (const task of user.tasks) {
        const dueAt = Date.parse(task.deadline);
        if (task.completed || !Number.isFinite(dueAt) || dueAt > now) continue;
        const settings = user.settings || {};
        if (!task.pushSent) { const attempted = await sendPushToUser(user, task); if (attempted) { task.pushSent = true; changed = true; } }
        if (settings.waEnabled && settings.fonnteToken && settings.waNumber && !task.waSent && (!task.waAttemptAt || now - task.waAttemptAt >= 5 * 60 * 1000)) {
          task.waAttemptAt = now; changed = true;
          try { await sendFonnte(settings.fonnteToken, settings.waNumber, task); task.waSent = true; task.lastError = ''; }
          catch (error) { task.lastError = String(error.message || error).slice(0, 240); console.error('Fonnte reminder failed:', task.lastError); }
          changed = true;
        }
        if (settings.telegramEnabled && !task.telegramSent && (!task.telegramAttemptAt || now - task.telegramAttemptAt >= 5 * 60 * 1000)) {
          task.telegramAttemptAt = now; changed = true;
          try { await sendTelegram(settings.telegramChatId, task); task.telegramSent = true; task.lastError = ''; }
          catch (error) { task.lastError = String(error.message || error).slice(0, 240); console.error('Telegram reminder failed:', task.lastError); }
          changed = true;
        }
      }
    }
    if (changed) saveUsers();
  } finally { pollBusy = false; }
}
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method tidak diizinkan.' });
    let requested; try { requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'URL tidak valid.' }); }
    const file = path.resolve(ROOT, '.' + requested);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'File tidak ditemukan.' });
    const ext = path.extname(file).toLowerCase(); const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' });
    if (req.method === 'HEAD') return res.end(); fs.createReadStream(file).pipe(res);
  } catch (error) { console.error(error); if (!res.headersSent) send(res, 500, { error: error.message || 'Kesalahan server.' }); else res.destroy(); }
});
if (!TELEGRAM_BOT_TOKEN) console.warn('INFO: TELEGRAM_BOT_TOKEN belum diatur. Telegram otomatis belum aktif.');
if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) console.warn('INFO: VAPID keys belum diatur. Push latar belakang belum aktif.');
server.listen(PORT, () => console.log(`CatatanPRKU berjalan di port ${PORT}`));
setInterval(() => pollReminders().catch(err => console.error('Reminder worker:', err)), 15000);
setInterval(() => { const now = Date.now(); for (const [id, state] of rateLimits) if (now - state.start > 10 * 60 * 1000) rateLimits.delete(id); }, 5 * 60 * 1000).unref();
