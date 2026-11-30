// Сервер Кура-Кликера: раздаёт игру из ../public и хранит таблицу лидеров.
// Без внешних зависимостей, нужен только Node.js 18+.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim().replace(/^["']|["']$/g, '');
if (!BOT_TOKEN) { console.error('Задай переменную окружения BOT_TOKEN (токен бота из @BotFather)'); process.exit(1); }
const PORT = process.env.PORT || 3000;
console.log('BOT_TOKEN длина:', BOT_TOKEN.length, '(обычно 45-46), двоеточие есть:', BOT_TOKEN.includes(':'));
const DATA = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUB = path.join(__dirname, '..', 'public');
const MAX_AGE = 3 * 24 * 3600; // сколько секунд initData считается свежей

let db = {};
try { db = JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) {}
let dirty = false;
setInterval(() => {
  if (!dirty) return; dirty = false;
  fs.writeFile(DATA + '.tmp', JSON.stringify(db), err => { if (!err) fs.rename(DATA + '.tmp', DATA, () => {}); });
}, 5000);

// Проверка подписи Telegram: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
function verify(initData) {
  if (typeof initData !== 'string' || !initData || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash'); if (!hash) return null;
  p.delete('hash');
  const str = [...p.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(([k, v]) => k + '=' + v).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const h = crypto.createHmac('sha256', secret).update(str).digest('hex');
  if (h.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hash))) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date')) > MAX_AGE) return null;
  try { const u = JSON.parse(p.get('user')); return u && Number.isInteger(u.id) ? u : null; } catch (e) { return null; }
}
const niceName = u => {
  let n = String(u.first_name || 'Игрок').slice(0, 20);
  if (u.last_name) n += ' ' + String(u.last_name).slice(0, 1) + '.';
  return n;
};

let topCache = null, topAt = 0;
function sorted() {
  if (!topCache || Date.now() - topAt > 4000) {
    topCache = Object.entries(db).sort((a, b) => b[1].total - a[1].total || a[1].t - b[1].t);
    topAt = Date.now();
  }
  return topCache;
}

const lastCall = {};
function readBody(req) {
  return new Promise((ok, no) => {
    let s = ''; req.on('data', c => { s += c; if (s.length > 8192) { no(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } });
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(obj)); };

async function api(req, res, url) {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  let b; try { b = await readBody(req); } catch (e) { return send(res, 400, { error: 'body' }); }
  const u = verify(b.initData);
  console.log('[api]', url, u ? 'ok user ' + u.id : 'ОШИБКА ПОДПИСИ, длина initData=' + String(b.initData || '').length);
  if (!u) return send(res, 401, { error: 'auth' });
  const id = String(u.id);
  if (url === '/api/score') {
    const now = Date.now();
    if (now - (lastCall[id] || 0) < 3000) return send(res, 429, { error: 'rate' });
    lastCall[id] = now;
    const total = Math.floor(Number(b.total));
    const level = Math.floor(Number(b.level)), skin = Math.floor(Number(b.skin));
    if (!(total >= 0 && total < 1e18) || !(level >= 1 && level <= 9999) || !(skin >= 0 && skin <= 99)) return send(res, 400, { error: 'values' });
    const prev = db[id];
    if (!prev || total >= prev.total) { db[id] = { name: niceName(u), total, level, skin, t: now }; dirty = true; topCache = null; }
    else if (prev.name !== niceName(u)) { prev.name = niceName(u); dirty = true; }
    return send(res, 200, { ok: true });
  }
  if (url === '/api/top') {
    const all = sorted();
    const rows = all.slice(0, 20).map(([k, v]) => ({ name: v.name, total: v.total, level: v.level, skin: v.skin, me: k === id }));
    const idx = all.findIndex(([k]) => k === id);
    return send(res, 200, { rows, myRank: idx >= 0 ? idx + 1 : null, players: all.length });
  }
  send(res, 404, { error: 'not found' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.json': 'application/json', '.svg': 'image/svg+xml' };
function serve(req, res, url) {
  let rel = decodeURIComponent(url); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUB, rel));
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) { // Range нужен для аудио в Safari/iOS
      let s = m[1] ? +m[1] : st.size - +m[2], e = m[1] && m[2] ? +m[2] : st.size - 1;
      if (s > e || s >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      e = Math.min(e, st.size - 1);
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
      return fs.createReadStream(file, { start: s, end: e }).pipe(res);
    }
    res.writeHead(200, { ...h, 'Content-Length': st.size });
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url.startsWith('/api/')) return api(req, res, url).catch(() => send(res, 500, { error: 'server' }));
  serve(req, res, url);
}).listen(PORT, () => console.log('Кура-Кликер: http://localhost:' + PORT));
