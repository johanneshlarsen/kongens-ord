const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { tokens, find } = require('./match');
const WORDS = require('./ord');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
const STEP = 100, GAP = 4000, MAX_PLAYERS = 40, MAX_GAMES = 200;
const games = new Map(); // kode -> spil
const live = new Map();  // kode -> { conns:Set, timer }

const id = n => crypto.randomBytes(n).toString('hex');
const clamp = (v, a, b, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
class Fail extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

function newCode() {
  const abc = 'ABCDEFGHJKLMNPRSTUVXYZ';
  let c; do c = Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join(''); while (games.has(c));
  return c;
}
function cleanWords(list) {
  const seen = new Set(), out = [];
  for (const w of list) {
    const t = String(w).trim().replace(/\s+/g, ' ').slice(0, 40);
    if (/[\p{L}\p{N}]/u.test(t) && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out.slice(0, 200);
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function createGame() {
  const g = { code: newCode(), host: id(16), made: Date.now(), phase: 'lobby', set: { money: 10000, max: 10, secs: 20, mins: 0 },
    words: [...WORDS], queue: [], players: [], lot: null, feed: [], sold: [], results: null, deadline: 0, clockLeft: 0, over: null };
  games.set(g.code, g); live.set(g.code, { conns: new Set(), timer: null });
  return g;
}

const player = (g, pid) => g.players.find(p => p.id === pid);
const owned = (g, pid) => g.sold.filter(s => s.by === pid);
const online = (g, pid) => [...live.get(g.code).conns].some(c => c.pid === pid);
const canBid = (g, p) => p.money >= STEP && owned(g, p.id).length < g.set.max;

function view(g, me) {
  return {
    code: g.code, phase: g.phase, set: g.set, now: Date.now(), step: STEP, me: me ? me.id : null,
    players: g.players.map(p => ({ id: p.id, name: p.name, money: p.money, on: online(g, p.id) })),
    lot: g.lot, feed: g.feed, sold: g.sold, left: g.queue.length, deadline: g.deadline || 0, clockLeft: g.clockLeft || 0, over: g.over || null, wordCount: g.words.length, results: g.results,
  };
}
function push(g) {
  g.stamp = Date.now();
  for (const c of live.get(g.code).conns) {
    const v = view(g, c.pid && player(g, c.pid));
    if (c.host) { v.words = g.words; v.backup = g; }
    c.res.write(`data: ${JSON.stringify(v)}\n\n`);
  }
}
function note(g, n) { g.feed.unshift({ n: (g.feed[0]?.n || 0) + 1, ...n }); g.feed.length = Math.min(g.feed.length, 40); }

// --- Auktion ---
function arm(g) {
  const l = live.get(g.code); clearTimeout(l.timer); l.timer = null;
  if (g.phase !== 'auction' || !g.lot || g.lot.paused) return;
  l.timer = setTimeout(() => { tick(g); push(g); }, Math.max(0, g.lot.ends - Date.now()) + 20);
}
// Når spillets samlede tid er gået, falder hammeren med det samme.
const cap = g => { if (g.deadline && g.lot.ends > g.deadline) g.lot.ends = g.deadline; };
function nextLot(g) {
  if (g.deadline && g.deadline - Date.now() < 3000) return endAuction(g, 'time');
  if (!g.queue.length) return endAuction(g, 'words');
  // Kan kun én byde, er der ingen auktion tilbage.
  if (g.players.filter(p => canBid(g, p)).length < 2) return endAuction(g, 'money');
  g.lot = { word: g.queue.shift(), state: 'open', price: 0, by: null, bids: 0, span: g.set.secs * 1000, ends: Date.now() + g.set.secs * 1000, paused: 0 };
  cap(g); arm(g);
}
function hammer(g) {
  const l = g.lot;
  if (l.by) {
    player(g, l.by).money -= l.price;
    g.sold.push({ word: l.word, by: l.by, price: l.price });
    note(g, { type: 'sold', by: l.by, word: l.word, price: l.price });
  } else note(g, { type: 'unsold', word: l.word });
  l.state = l.by ? 'sold' : 'unsold'; l.span = GAP; l.ends = Date.now() + GAP; l.paused = 0;
  arm(g);
}
function tick(g) { if (g.phase === 'auction' && g.lot) g.lot.state === 'open' ? hammer(g) : nextLot(g); }
function endAuction(g, why) { g.phase = 'speech'; g.lot = null; g.over = why; g.deadline = g.clockLeft = 0; clearTimeout(live.get(g.code).timer); }

// --- Resultat ---
function rank(g) {
  const hit = new Set(g.results.words.filter(w => w.ok).map(w => w.word));
  const rows = g.players.map(p => ({ id: p.id, hits: owned(g, p.id).filter(s => hit.has(s.word)).length, money: p.money }))
    .sort((a, b) => b.hits - a.hits || b.money - a.money);
  rows.forEach((r, i) => { const q = rows[i - 1]; r.place = q && q.hits === r.hits && q.money === r.money ? q.place : i + 1; });
  g.results.rank = rows;
}

const hostActions = {
  setup(g, b) {
    if (g.phase !== 'lobby') throw new Fail('Spillet er allerede i gang.');
    if (Array.isArray(b.words)) g.words = cleanWords(b.words);
    const s = b.set || {};
    g.set = { money: clamp(s.money, 1000, 1000000, g.set.money), max: clamp(s.max, 1, 50, g.set.max), secs: clamp(s.secs, 5, 120, g.set.secs), mins: clamp(s.mins ?? g.set.mins ?? 0, 0, 600, 0) };
    g.players.forEach(p => p.money = g.set.money);
  },
  start(g) {
    if (g.phase !== 'lobby') throw new Fail('Spillet er allerede i gang.');
    if (g.players.length < 2) throw new Fail('Der skal være mindst to spillere.');
    if (!g.words.length) throw new Fail('Ordlisten er tom.');
    g.queue = shuffle([...g.words]); g.phase = 'auction'; g.over = null; g.deadline = g.set.mins ? Date.now() + g.set.mins * 60000 : 0; nextLot(g);
  },
  pause(g) {
    const l = g.lot; if (!l) throw new Fail('Der er ingen auktion i gang.');
    if (l.paused) {
      l.ends = Date.now() + l.paused; l.paused = 0;
      if (g.clockLeft) { g.deadline = Date.now() + g.clockLeft; g.clockLeft = 0; if (l.state === 'open') cap(g); }
    } else {
      l.paused = Math.max(1000, l.ends - Date.now());
      if (g.deadline) { g.clockLeft = Math.max(1000, g.deadline - Date.now()); g.deadline = 0; }
    }
    arm(g);
  },
  hammer(g) { if (!g.lot) throw new Fail('Der er ingen auktion i gang.'); tick(g); },
  end(g) {
    if (g.phase !== 'auction') throw new Fail('Der er ingen auktion i gang.');
    if (g.lot.state === 'open' && g.lot.by) hammer(g);
    endAuction(g, 'host');
  },
  kick(g, b) {
    if (g.phase !== 'lobby') throw new Fail('Man kan kun fjerne spillere før start.');
    g.players = g.players.filter(p => p.id !== b.id);
    for (const c of live.get(g.code).conns) if (c.pid === b.id) c.res.end();
  },
  speech(g, b) {
    if (g.phase !== 'speech' && g.phase !== 'done') throw new Fail('Auktionen skal være slut først.');
    const sp = tokens(String(b.text || ''));
    if (sp.list.length < 20) throw new Fail('Teksten er for kort til at være en tale.');
    g.results = { count: sp.list.length, words: g.sold.map(s => { const f = find(s.word, sp); return { word: s.word, ok: f.count > 0, ...f }; }) };
    rank(g); g.phase = 'done';
  },
  toggle(g, b) {
    const w = g.results?.words.find(w => w.word === b.word); if (!w) throw new Fail('Ukendt ord.');
    w.ok = !w.ok; w.edited = !w.edited; rank(g);
  },
  again(g) {
    if (g.phase !== 'done') throw new Fail('Spillet er ikke slut endnu.');
    Object.assign(g, { phase: 'lobby', queue: [], lot: null, feed: [], sold: [], results: null, over: null, deadline: 0, clockLeft: 0 });
    g.players.forEach(p => p.money = g.set.money);
  },
};

function join(g, b) {
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 16);
  if (!name) throw new Fail('Skriv dit navn.');
  const old = g.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (old) {
    // Har man mistet forbindelsen (ny browser), kan man fortsætte med samme navn.
    if (online(g, old.id)) throw new Fail('Navnet er taget. Vælg et andet.');
    return old;
  }
  if (g.phase !== 'lobby' && g.phase !== 'auction') throw new Fail('Auktionen er slut, så man kan ikke være med længere.');
  if (g.players.length >= MAX_PLAYERS) throw new Fail('Spillet er fuldt.');
  const p = { id: id(4), token: id(16), name, money: g.set.money };
  g.players.push(p); return p;
}
function bid(g, b) {
  const p = g.players.find(p => p.token === b.token), l = g.lot, amount = Number(b.amount);
  if (!p) throw new Fail('Du er ikke med i spillet.', 403);
  if (g.phase !== 'auction' || !l || l.state !== 'open' || l.word !== b.word || (!l.paused && Date.now() > l.ends)) throw new Fail('For sent. Ordet er solgt.');
  if (l.paused) throw new Fail('Auktionen holder pause.');
  if (l.by === p.id) throw new Fail('Du har allerede det højeste bud.');
  if (owned(g, p.id).length >= g.set.max) throw new Fail('Din plade er fuld.');
  if (!Number.isInteger(amount) || amount < l.price + STEP) throw new Fail(`Du skal byde mindst ${(l.price + STEP).toLocaleString('da-DK')} kr.`);
  if (amount > p.money) throw new Fail('Så mange penge har du ikke.');
  l.price = amount; l.by = p.id; l.bids++;
  l.span = Math.min(10, g.set.secs) * 1000;
  l.ends = Math.max(l.ends, Date.now() + l.span);
  if (l.ends - Date.now() > l.span) l.span = g.set.secs * 1000;
  cap(g);
  note(g, { type: 'bid', by: p.id, word: l.word, price: amount }); arm(g);
}
function restore(b) {
  const s = b.backup;
  if (!s || !/^[A-Z]{4}$/.test(s.code) || typeof s.host !== 'string' || s.host.length < 16 || !Array.isArray(s.players) ||
      !Array.isArray(s.sold) || !Array.isArray(s.words) || !Array.isArray(s.queue) || !Array.isArray(s.feed) || !s.set) throw new Fail('Ugyldig kopi.');
  if (games.has(s.code)) return games.get(s.code);
  if (s.deadline) { s.clockLeft = Math.max(1000, s.deadline - (s.stamp || Date.now())); s.deadline = 0; }
  if (s.lot && !s.lot.paused) s.lot.paused = Math.max(5000, Math.min(s.lot.span, 10000));
  if (games.size >= MAX_GAMES) throw new Fail('Der er for mange spil i gang.', 503);
  games.set(s.code, s); live.set(s.code, { conns: new Set(), timer: null });
  return s;
}

// --- HTTP ---
function lan() {
  const all = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => a.filter(x => x.family === 'IPv4' && !x.internal).map(x => ({ n, ip: x.address })));
  const score = x => (/^192\.168\./.test(x.ip) ? 4 : /^10\./.test(x.ip) ? 3 : 1) - (/veth|docker|vEthernet|vbox|vmnet|utun|tun|wsl/i.test(x.n) ? 5 : 0);
  return all.sort((a, b) => score(b) - score(a))[0]?.ip || 'localhost';
}
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.json': 'application/json' };
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
async function body(req) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 2e6) throw new Fail('Filen er for stor.', 413); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') || {}; } catch { throw new Fail('Ugyldig forespørgsel.'); }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), seg = url.pathname.split('/').filter(Boolean);
    if (seg[0] !== 'api') {
      const isFile = /\.(js|css|webp|mp3|json)$/.test(url.pathname), file = path.join(PUB, isFile ? path.normalize(url.pathname) : 'index.html');
      if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Findes ikke'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] + (/\.(webp|mp3)$/.test(file) ? '' : '; charset=utf-8'), 'cache-control': file.endsWith('.mp3') ? 'public, max-age=3600' : 'no-cache' });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) throw new Fail('Ugyldig forespørgsel.', 415);
    if (seg[1] === 'info') return json(res, 200, { lan: process.env.RENDER ? null : `http://${lan()}:${PORT}` });
    if (seg[1] === 'create' && req.method === 'POST') { if (games.size >= MAX_GAMES) throw new Fail('Der er for mange spil i gang.', 503); const g = createGame(); return json(res, 200, { code: g.code, host: g.host }); }
    if (seg[1] === 'restore' && req.method === 'POST') { const g = restore(await body(req)); return json(res, 200, { code: g.code }); }

    const g = games.get((seg[1] || '').toUpperCase());
    if (!g) throw new Fail('Spillet findes ikke. Tjek koden.', 404);
    if (seg[2] === 'events' || seg[2] === 'check') {
      const tok = url.searchParams.get('token') || '', p = g.players.find(p => p.token === tok);
      if (tok && !p && tok !== g.host) throw new Fail('Du er ikke med i spillet længere.', 403);
      if (seg[2] === 'check') return json(res, 200, {});
      const conn = { res, pid: p?.id || null, host: tok === g.host }, l = live.get(g.code);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
      l.conns.add(conn);
      const beat = setInterval(() => res.write(': \n\n'), 15000);
      res.on('close', () => { clearInterval(beat); l.conns.delete(conn); if (games.has(g.code)) push(g); });
      return push(g);
    }
    if (req.method !== 'POST') throw new Fail('Findes ikke.', 404);
    const b = await body(req);
    if (seg[2] === 'join') { const p = join(g, b); push(g); return json(res, 200, { token: p.token, code: g.code }); }
    if (seg[2] === 'bid') { bid(g, b); push(g); return json(res, 200, {}); }
    if (seg[2] === 'host' && Object.hasOwn(hostActions, seg[3])) {
      if (b.token !== g.host) throw new Fail('Kun værten kan gøre det.', 403);
      hostActions[seg[3]](g, b); push(g); return json(res, 200, {});
    }
    throw new Fail('Findes ikke.', 404);
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: e instanceof Fail ? e.message : 'Der skete en fejl.' }); else res.end();
  }
});
setInterval(() => { for (const [c, g] of games) if (Date.now() - g.made > 14 * 864e5) { clearTimeout(live.get(c).timer); live.get(c).conns.forEach(x => x.res.end()); games.delete(c); live.delete(c); } }, 36e5).unref();

if (require.main === module) server.listen(PORT, '0.0.0.0', () => console.log(`\nKongens ord kører.\n\n  Åbn på denne computer:  http://localhost:${PORT}\n  Telefoner på samme wi-fi: http://${lan()}:${PORT}\n`));
module.exports = { server };
