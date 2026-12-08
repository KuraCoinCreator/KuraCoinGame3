'use strict';
/* Кура-Кликер: сервер (онлайн, чат, таблица лидеров, защита от накрутки).
   Зависимостей нет, нужен только Node.js 18+.
   Запуск: BOT_TOKEN=123:ABC ADMIN_KEY=секрет node server/server.js          */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const DEV = process.env.DEV === '1';              // DEV=1: разрешить гостей вне Telegram (только для тестов!)
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const ALLOW_GUESTS = process.env.ALLOW_GUESTS !== '0';   // гости вне Telegram (по умолчанию да)
const TRUST_PROXY = process.env.TRUST_PROXY !== '0';     // брать IP из X-Forwarded-For (хостинги за прокси)
const FIRST_MAX = +process.env.FIRST_MAX || 1e9;  // макс. счёт при ПЕРВОМ входе игрока на сервер
const DATA_DIR = path.join(__dirname, 'data');
const ROOT = path.join(__dirname, '..');
fs.mkdirSync(DATA_DIR, { recursive: true });

if (!BOT_TOKEN && !DEV && !ALLOW_GUESTS) { console.error('Нужен BOT_TOKEN (или разреши гостей: ALLOW_GUESTS=1)'); process.exit(1); }
if (!BOT_TOKEN) console.warn('BOT_TOKEN не задан: вход через Telegram отключён, работают только гости');

/* ---------- секретный ключ (для шифрования и токенов) ---------- */
let SECRET;
const keyFile = path.join(DATA_DIR, 'secret.key');
if (process.env.SECRET) SECRET = Buffer.from(process.env.SECRET, 'utf8');
else if (fs.existsSync(keyFile)) SECRET = Buffer.from(fs.readFileSync(keyFile, 'utf8'), 'hex');
else { SECRET = crypto.randomBytes(32); fs.writeFileSync(keyFile, SECRET.toString('hex'), { mode: 0o600 }); }
const ENC_KEY = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('enc'), SECRET])).digest();
const TOK_KEY = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('tok'), SECRET])).digest();

/* ---------- база (json-файл) ---------- */
const dbFile = path.join(DATA_DIR, 'db.json');
let DB = { users: {}, chat: [], guests: {} };
try { DB = Object.assign(DB, JSON.parse(fs.readFileSync(dbFile, 'utf8'))); } catch (e) {}
let dirty = false;
const touch = () => { dirty = true; };
setInterval(() => { if (!dirty) return; dirty = false; fs.writeFile(dbFile + '.tmp', JSON.stringify(DB), err => { if (!err) fs.rename(dbFile + '.tmp', dbFile, () => {}); }); }, 10000).unref();
process.on('SIGINT', () => { try { fs.writeFileSync(dbFile, JSON.stringify(DB)); } catch (e) {} process.exit(0); });
process.on('SIGTERM', () => { try { fs.writeFileSync(dbFile, JSON.stringify(DB)); } catch (e) {} process.exit(0); });

/* ---------- проверка личности (Telegram initData) ---------- */
function verifyInitData(initData) {
  try {
    const p = new URLSearchParams(initData), hash = p.get('hash');
    if (!hash) return null;
    p.delete('hash');
    const str = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
    const sk = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const calc = crypto.createHmac('sha256', sk).update(str).digest('hex');
    const a = Buffer.from(calc, 'hex'), b = Buffer.from(hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    if (Date.now() / 1000 - (+p.get('auth_date') || 0) > 3 * 86400) return null;
    const u = JSON.parse(p.get('user') || 'null');
    if (!u || !u.id) return null;
    return { uid: 't' + u.id, name: String(u.username || u.first_name || 'Игрок').slice(0, 24) };
  } catch (e) { return null; }
}
const clientIp = req => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
const guestHits = new Map();
setInterval(() => guestHits.clear(), 3600e3).unref();
const guestOk = ip => { const n = (guestHits.get(ip) || 0) + 1; guestHits.set(ip, n); return n <= 30; };   // не больше 30 новых гостей в час с одного IP
function guestIdent(body, ip) {
  const g = body.guest || {};
  if (!/^[a-z0-9]{8,24}$/.test(String(g.id)) || !/^[a-z0-9]{16,64}$/.test(String(g.key))) return null;
  const uid = 'g' + g.id, h = crypto.createHash('sha256').update(String(g.key)).digest('hex');
  DB.guests = DB.guests || {};
  if (DB.guests[uid]) { if (DB.guests[uid] !== h) return null; }          // чужой id без своего ключа не подойдёт
  else { if (!guestOk(ip)) return null; DB.guests[uid] = h; touch(); }
  const nm = String(body.gname || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 16) || 'Гость' + g.id.slice(0, 4);
  return { uid, name: nm };
}
function identify(body, ip) {
  if (body.token) return verifyToken(body.token);
  if (body.initData && BOT_TOKEN) return verifyInitData(body.initData);
  if (body.guest && (ALLOW_GUESTS || DEV)) return guestIdent(body, ip);
  if (DEV && body.dev && /^[\w-]{3,24}$/.test(String(body.dev.id))) return { uid: 'd' + body.dev.id, name: String(body.dev.name || 'Гость').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 24) || 'Гость' };
  return null;
}
const b64u = b => Buffer.from(b).toString('base64url');
function makeToken(u) {
  const p = b64u(JSON.stringify({ uid: u.uid, name: u.name, exp: Date.now() + 12 * 3600e3 }));
  return p + '.' + crypto.createHmac('sha256', TOK_KEY).update(p).digest('base64url');
}
function verifyToken(t) {
  try {
    const [p, s] = String(t).split('.');
    const c = crypto.createHmac('sha256', TOK_KEY).update(p).digest('base64url');
    if (s.length !== c.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(c))) return null;
    const o = JSON.parse(Buffer.from(p, 'base64url').toString());
    return o.exp > Date.now() ? { uid: o.uid, name: o.name } : null;
  } catch (e) { return null; }
}

/* ---------- шифрование сохранений (AES-256-GCM, привязка к игроку) ---------- */
function seal(uid, save) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  c.setAAD(Buffer.from(uid));
  const ct = Buffer.concat([c.update(JSON.stringify({ v: 1, t: Date.now(), s: save })), c.final()]);
  return 'K1.' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}
function unseal(uid, code) {
  try {
    if (!String(code).startsWith('K1.')) return null;
    const raw = Buffer.from(String(code).slice(3), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, raw.subarray(0, 12));
    d.setAAD(Buffer.from(uid)); d.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString()).s;
  } catch (e) { return null; }
}

/* ---------- антиклик-чит: проверка правдоподобности ---------- */
const UP = { power: [15, 1.5, 200], auto: [50, 1.55, 200], ac: [2000, 1.85, 10], crit: [120, 1.7, 10], mult: [400, 1.9, 30], afk: [250, 1.8, 10] };
const ITEM_COST = { cap: 5e4, cowboy: 2.5e5, top: 1.5e6, shades: 3e4, avi: 4e5, scarf: 2e4, bow: 7e5, chain: 4e6, tee: 1.5e4, stripe: 1.5e5, hoodie: 9e5, sneak: 6e4, boots: 2e6 };
const HARD_MAX = 1e18;
function growthOk(rec, total, now) {
  if (!Number.isFinite(total) || total < 0 || total > HARD_MAX) return false;
  if (!rec) return total <= FIRST_MAX;
  if (total <= rec.total) return true;
  const dt = Math.min(Math.max((now - rec.t) / 1000, 1), 6 * 3600);    // не больше 6 ч «оффлайна»
  const allowed = Math.max(5000, rec.total * 0.1) + dt * Math.max(60, rec.total / 3600);
  return total - rec.total <= allowed;
}
function validateSave(s) {
  if (!s || typeof s !== 'object' || !s.lv || typeof s.lv !== 'object') return false;
  const total = Number(s.total) || 0, coins = Number(s.coins);
  if (!Number.isFinite(coins) || coins < 0 || coins > total * 1.5 + 1e5) return false;
  let spent = 0;
  for (const k in UP) {
    const lv = s.lv[k] || 0;
    if (!Number.isInteger(lv) || lv < 0 || lv > UP[k][2]) return false;
    for (let i = 0; i < lv; i++) spent += Math.floor(UP[k][0] * Math.pow(UP[k][1], i));
  }
  for (const id of (Array.isArray(s.owned_i) ? s.owned_i : [])) { if (!(id in ITEM_COST)) return false; spent += ITEM_COST[id]; }
  if (spent > total * 1.2 + 1000) return false;                      // потрачено больше, чем заработано
  if (JSON.stringify(s).length > 60000) return false;
  return true;
}
function userRec(u) { return DB.users[u.uid]; }
function submitScore(u, total, level, skin) {
  const now = Date.now(); let r = DB.users[u.uid];
  if (r && r.banned) return { ok: false, reason: 'banned' };
  if (!growthOk(r, total, now)) {
    if (!r) r = DB.users[u.uid] = { name: u.name, total: 0, level: 1, skin: 0, t: now, strikes: 0 };
    r.strikes = (r.strikes || 0) + 1; r.name = u.name; touch();
    console.log('[cheat?]', u.uid, u.name, 'тотал', total, 'было', r.total, 'страйк', r.strikes);
    return { ok: false, reason: 'implausible' };
  }
  if (!r) r = DB.users[u.uid] = { strikes: 0 };
  Object.assign(r, { name: u.name, total: Math.floor(total), level: Math.max(1, Math.min(999, level | 0)), skin: Math.max(0, Math.min(200, skin | 0)), t: now });
  touch(); return { ok: true };
}
const hidden = r => r.banned || (r.strikes || 0) >= 10;

/* ---------- онлайн и чат (SSE) ---------- */
const clients = new Set();           // {res, uid}
const onlineCount = () => new Set([...clients].map(c => c.uid)).size;
const send = (res, ev, data) => res.write('event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n');
const broadcast = (ev, data) => { for (const c of clients) { try { send(c.res, ev, data); } catch (e) {} } };
let lastOnline = -1;
const pushOnline = () => { const n = onlineCount(); if (n !== lastOnline) { lastOnline = n; broadcast('online', { n }); } };
setInterval(() => { for (const c of clients) { try { c.res.write(': ping\n\n'); } catch (e) {} } pushOnline(); }, 15000).unref();

const chatState = new Map();         // uid -> {last, viol, muteUntil}
function postChat(u, textRaw) {
  const r = DB.users[u.uid];
  if (r && r.banned) return { ok: false, error: 'Вы заблокированы' };
  const st = chatState.get(u.uid) || { last: 0, viol: 0, muteUntil: 0 }; chatState.set(u.uid, st);
  const now = Date.now();
  if (now < st.muteUntil) return { ok: false, error: 'Мут на ' + Math.ceil((st.muteUntil - now) / 1000) + ' с' };
  const text = String(textRaw || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return { ok: false, error: 'Пустое сообщение' };
  if (now - st.last < 1500) { if (++st.viol >= 5) { st.muteUntil = now + 60000; st.viol = 0; } return { ok: false, error: 'Не так быстро' }; }
  st.last = now;
  const m = { id: now + '-' + crypto.randomBytes(3).toString('hex'), uid: u.uid, name: u.name, text, t: now };
  DB.chat.push(m); if (DB.chat.length > 100) DB.chat.splice(0, DB.chat.length - 100); touch();
  broadcast('chat', m);
  return { ok: true };
}

/* ---------- HTTP ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
const json = (res, code, o) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS)); res.end(JSON.stringify(o)); };
function readBody(req) {
  return new Promise((ok, no) => {
    let n = 0; const ch = [];
    req.on('data', d => { n += d.length; if (n > 200000) { no(new Error('big')); req.destroy(); } else ch.push(d); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(ch).toString() || '{}')); } catch (e) { no(e); } });
    req.on('error', no);
  });
}
const ipHits = new Map();
setInterval(() => ipHits.clear(), 60000).unref();
const limited = req => { const ip = clientIp(req); const n = (ipHits.get(ip) || 0) + 1; ipHits.set(ip, n); return n > 600; };

async function api(req, res, url) {
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/health') return json(res, 200, { ok: true, online: onlineCount(), guests: ALLOW_GUESTS || DEV, telegram: !!BOT_TOKEN });
  if (req.method === 'GET' && p === '/api/stream') {
    const u = verifyToken(url.searchParams.get('token'));
    if (!u) return json(res, 401, { error: 'auth' });
    if ([...clients].filter(c => c.uid === u.uid).length >= 5) return json(res, 429, { error: 'too many' });
    res.writeHead(200, Object.assign({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }, CORS));
    const c = { res, uid: u.uid }; clients.add(c);
    send(res, 'hello', { online: onlineCount(), history: DB.chat.slice(-50), me: u.uid });
    lastOnline = -1; pushOnline();
    req.on('close', () => { clients.delete(c); pushOnline(); });
    return;
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'not found' });
  let body; try { body = await readBody(req); } catch (e) { return json(res, 400, { error: 'bad body' }); }

  if (p === '/api/admin') {
    if (!ADMIN_KEY || body.key !== ADMIN_KEY) return json(res, 403, { error: 'forbidden' });
    const r = DB.users[body.uid]; if (!r) return json(res, 404, { error: 'no user' });
    if (body.action === 'ban') r.banned = true; else if (body.action === 'unban') { r.banned = false; r.strikes = 0; }
    else if (body.action === 'setTotal') { r.total = +body.total || 0; r.t = Date.now(); } else return json(res, 400, { error: 'action' });
    touch(); return json(res, 200, { ok: true });
  }

  const u = identify(body, clientIp(req));
  if (!u) return json(res, 401, { error: 'auth' });

  if (p === '/api/auth') return json(res, 200, { token: makeToken(u), uid: u.uid, name: u.name });
  if (p === '/api/chat') return json(res, 200, postChat(u, body.text));
  if (p === '/api/score') return json(res, 200, submitScore(u, Number(body.total), Number(body.level), Number(body.skin)));
  if (p === '/api/top') {
    const all = Object.entries(DB.users).filter(([, r]) => !hidden(r)).sort((a, b) => b[1].total - a[1].total);
    const rows = all.slice(0, 20).map(([id, r]) => ({ name: r.name, level: r.level, total: r.total, skin: r.skin, me: id === u.uid }));
    const idx = all.findIndex(([id]) => id === u.uid);
    return json(res, 200, { rows, myRank: idx < 0 ? 0 : idx + 1, players: all.length });
  }
  // шифрование сохранения: проверяем -> шифруем
  if (p === '/api/save/seal') {
    const s = body.save;
    if (!validateSave(s)) return json(res, 200, { ok: false, reason: 'invalid' });
    const sc = submitScore(u, Number(s.total) || 0, Number(s.level) || 1, Number(s.skin) || 0);
    if (!sc.ok) return json(res, 200, { ok: false, reason: sc.reason });
    return json(res, 200, { ok: true, code: seal(u.uid, s) });
  }
  // расшифровка. Старые (нешифрованные) данные принимаются только если пройдут проверку на правдоподобие
  if (p === '/api/save/open') {
    let s = unseal(u.uid, body.code);
    if (!s && body.legacy && validateSave(body.legacy)) {
      const r = DB.users[u.uid], t = Number(body.legacy.total) || 0;
      if (growthOk(r, t, Date.now())) s = body.legacy;
    }
    if (!s || !validateSave(s)) return json(res, 200, { ok: false, reason: 'invalid' });
    return json(res, 200, { ok: true, save: s });
  }
  return json(res, 404, { error: 'not found' });
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname); if (rel === '/') rel = '/index.html';
  const f = path.normalize(path.join(ROOT, rel));
  if (!f.startsWith(ROOT + path.sep) || f.startsWith(path.join(ROOT, 'server') + path.sep) || path.basename(f).startsWith('.')) { res.writeHead(404); return res.end('Not found'); }
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const type = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      let a = m[1] ? +m[1] : 0, b = m[2] ? +m[2] : st.size - 1; if (!m[1] && m[2]) { a = st.size - +m[2]; b = st.size - 1; }
      if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1 });
      return fs.createReadStream(f, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': type.startsWith('text/html') ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(f).pipe(res);
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (limited(req)) return json(res, 429, { error: 'slow down' });
  if (url.pathname.startsWith('/api/')) return api(req, res, url).catch(e => { console.error(e); try { json(res, 500, { error: 'server' }); } catch (_) {} });
  serveStatic(req, res, url);
}).listen(PORT, () => console.log('Кура-Кликер: http://localhost:' + PORT + (DEV ? '  [DEV: гости разрешены]' : '')));
