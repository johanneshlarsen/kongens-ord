'use strict';
{
const $ = s => document.querySelector(s), app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kr = n => Number(n).toLocaleString('da-DK') + ' kr.';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return this[k + '_'] || null; } }, set(k, v) { this[k + '_'] = v; try { localStorage.setItem(k, v); } catch {} }, del(k) { this[k + '_'] = null; try { localStorage.removeItem(k); } catch {} } };
const seg = location.pathname.split('/').filter(Boolean);
const isBoard = seg[0] === 'tavle';
const code = ((isBoard ? seg[1] : seg[0]) || '').toUpperCase();
const key = (isBoard ? 'host-' : 'spiller-') + code;
let token = store.get(key), S = null, mode = '', skew = 0, base = location.origin, results = '';

let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); }
async function api(path, data) {
  let r, j;
  try { r = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {}); j = await r.json(); }
  catch { throw new Error('Ingen forbindelse til spillet.'); }
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j;
}
const host = (what, data = {}) => api(`${code}/host/${what}`, { token, ...data });
const guard = f => async e => { try { await f(e); } catch (x) { toast(x.message); } };
// Opdaterer kun det, der er ændret, så felter og knapper ikke mister fokus.
function put(sel, html) { const el = $(sel); if (el && el._h !== html) { el._h = html; el.innerHTML = html; } }
function text(sel, v) { const el = $(sel); if (el && el.textContent !== v) el.textContent = v; }
const nameOf = id => S.players.find(p => p.id === id)?.name || 'Ukendt';
const wordsOf = id => S.sold.filter(s => s.by === id);
const hitSet = () => new Set((S.results?.words || []).filter(w => w.ok).map(w => w.word));

// --- Forside ---
const art = `<svg viewBox="0 0 900 400" overflow="visible" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
<rect width="900" height="400" fill="#650a1b"/>
<g fill="none" stroke-linecap="round" stroke-width="5">${[[190, 120, 74, '#ffc2b3'], [455, 84, 62, '#fff'], [720, 130, 84, '#ff6a4d']].map(([x, y, r, c]) => Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, q = r * (i % 2 ? .72 : 1); return `<path stroke="${c}" d="M${(x + Math.cos(a) * r * .28).toFixed(1)} ${(y + Math.sin(a) * r * .28).toFixed(1)}L${(x + Math.cos(a) * q).toFixed(1)} ${(y + Math.sin(a) * q).toFixed(1)}"/>`; }).join('')).join('')}</g>
<path d="M-2000 330H0q220-40 450-24t450-8h2000v102H-2000z" fill="#4c0613"/></svg><div class="fig" role="img" aria-label="Tegning af kongen som auktionarius, der slår med hammeren"></div>`;
function home() {
  app.innerHTML = `<div class="home"><div class="sky live">${art}${demoHtml}</div><div class="in wide"><div class="stack"><h1>Kongens ord</h1>
  <p class="lead">Gæt, hvad kongen siger i nytårstalen, og køb ordene på auktion, før dine venner gør det.</p>
  <form id="go" class="stack"><label for="c">Spilkode</label><input id="c" class="code" maxlength="4" autocomplete="off" autocapitalize="characters" required><button style="width:100%">Deltag</button></form>
  <button id="new" class="plain" style="width:100%">Opret nyt spil</button></div>
  <section class="how"><h2 class="serif">Sådan spiller I</h2><ol>${[
    ['Saml vennerne', 'Én opretter spillet på en computer eller et tv. Resten scanner QR-koden med telefonen og skriver deres navn.'],
    ['Byd på ordene', 'Alle får 10.000 kr. i spillepenge. Ordene kommer på auktion ét ad gangen, og højeste bud får ordet, når hammeren falder.'],
    ['Fyld din plade', 'Du kan købe op til 10 ord. Brug pengene klogt: Er du sikker på "Danmark", er de andre det nok også. Auktionen slutter, når ordene, pengene eller tiden er brugt op.'],
    ['Hør talen, og find vinderen', 'Upload talens tekst bagefter. Flest rigtige ord vinder, og står det lige, vinder den med flest penge tilbage.'],
  ].map(([t, d]) => `<li><h3>${t}</h3><p>${d}</p></li>`).join('')}</ol><p class="lead">Der spilles kun om spillepenge.</p></section></div></div>`;
  demo();
  $('#go').onsubmit = e => { e.preventDefault(); location.href = '/' + encodeURIComponent($('#c').value.trim().toUpperCase()); };
  $('#new').onclick = guard(async () => { const g = await api('create', {}); store.set('host-' + g.code, g.host); location.href = '/tavle/' + g.code; });
}
function joinForm() {
  mode = 'join';
  app.innerHTML = `<div class="home"><div class="sky">${art}</div><div class="in stack"><h1>Hvad hedder du?</h1>
  <form id="jf" class="stack"><label for="n">Dit navn</label><input id="n" maxlength="16" autocomplete="given-name" required><button style="width:100%">Kom med i spil ${esc(code)}</button></form></div></div>`;
  parade();
  $('#jf').onsubmit = e => { e.preventDefault(); guard(async () => { const r = await api(code + '/join', { name: $('#n').value }); token = r.token; store.set(key, token); connect(); })(); };
}

// --- Forbindelse ---
let es, retry;
function connect() {
  es?.close(); clearTimeout(retry);
  es = new EventSource(`/api/${code}/events?token=${encodeURIComponent(token || '')}`);
  es.onmessage = e => {
    S = JSON.parse(e.data); skew = S.now - Date.now(); $('#offline').hidden = true;
    if (S.backup) { store.set('kopi-' + code, JSON.stringify(S.backup)); delete S.backup; }
    draw();
  };
  es.onerror = () => { $('#offline').hidden = false; es.close(); clearTimeout(retry); retry = setTimeout(recover, 1500); };
}
async function recover() {
  try { await api(`${code}/check?token=${encodeURIComponent(token || '')}`); }
  catch (e) {
    if (e.status === 403 && !isBoard) { store.del(key); token = null; $('#offline').hidden = true; toast(e.message); return joinForm(); }
    if (e.status === 404) {
      const copy = isBoard && token && store.get('kopi-' + code);
      if (copy) try { await api('restore', { backup: JSON.parse(copy) }); } catch {}
      else if (!S) { $('#offline').hidden = true; toast(e.message); return home(); }
    }
  }
  connect();
}
// Gratis webhoteller lukker ned uden trafik. Et lille kald hvert 5. minut holder spillet vågent.
setInterval(() => { if (S) fetch(`/api/${code}/check`).catch(() => {}); }, 3e5);
document.addEventListener('visibilitychange', () => { if (!document.hidden && es) connect(); });

// --- Fælles ---
function mount(m, html, after) { if (mode === m) return; mode = m; app.innerHTML = html; after?.(); }
function lotInfo() {
  const l = S.lot, box = $('.lot'); if (!l || !box) return;
  box.classList.toggle('sold', l.state !== 'open');
  text('.lot .word', l.word); text('.lot .price', l.by ? kr(l.price) : l.state === 'open' ? 'Bud fra ' + kr(S.step) : 'Ikke solgt');
  text('.lot .who', l.paused ? 'Pause' : l.state === 'sold' ? `Solgt til ${nameOf(l.by)}` : l.state === 'unsold' ? 'Ingen bød på ordet' : l.by ? `${nameOf(l.by)} fører` : 'Hvem byder først?');
}
const overText = { time: 'Tiden er gået.', money: 'Pengene eller pladerne er brugt op.', words: 'Alle ord har været på auktion.' };
function clock() {
  const total = $('.total');
  if (total && S) {
    const ms = S.clockLeft || (S.deadline ? Math.max(0, S.deadline - Date.now() - skew) : 0), sec = Math.ceil(ms / 1000);
    text('.total', S.phase === 'auction' && (S.clockLeft || S.deadline) ? `Spillet slutter om ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
    total.classList.toggle('soon', sec > 0 && sec <= 60);
  }
  const l = S?.lot, bar = $('.time i');
  if (l && bar) {
    const left = l.paused || Math.max(0, l.ends - Date.now() - skew);
    bar.style.transform = `scaleX(${Math.min(1, left / l.span)})`;
    bar.parentNode.classList.toggle('hot', l.state === 'open' && left < 5000);
    countdown(left);
    text('#secs', l.state === 'open' ? Math.ceil(left / 1000) + ' sek.' : '');
  }
  requestAnimationFrame(clock);
}
const king = `<img class="king" src="/auktionarius.webp" alt="">`;

// --- Hammerslag: armen er delt i lag, der drejer om skulder, albue og håndled ---
const layer = n => `<img src="/auk-${n}.webp" alt="">`;
const auctioneer = `<div class="king rig"><img class="still" src="/auktionarius.webp" alt=""><div class="moving">${layer('krop')}<div data-j="0">${layer('overarm')}<div data-j="1"><div data-j="2">${layer('haand')}</div>${layer('underarm')}</div></div>${layer('epaulet')}</div></div>`;
const HIT = 320, LAST = 1200, DOWN = [-136.7, 239.3, -46.6];
const SWING = [[0, 0, 0, 0], [170, 9, -15, -14], [230, -60, 60, -40], [258, -88, 115, -72], [275, -99, 159, -50], [HIT, ...DOWN], [375, -130, 228, -50], [430, ...DOWN],
  [800, ...DOWN], [900, -99, 159, -50], [925, -88, 115, -72], [1000, -55, 50, -35], [LAST, 0, 0, 0]];
let sound, muted = store.get('lyd') === 'fra', seen = null;
function wake() { try { sound ||= new (window.AudioContext || window.webkitAudioContext)(); if (sound.state !== 'running') sound.resume(); } catch {}
  library.then(warm);
}
let warmed = false;
// Hent de faste replikker på forhånd, så de kommer uden forsinkelse.
async function warm() {
  if (warmed || !index || !sound) return; warmed = true;
  for (const k of Object.keys(index).filter(k => !/^(fra |solgt til )/.test(k)).filter(k => /kroner$/.test(k) ? isBoard : index[k] < 100 || /^første/.test(k))) await clip(k);
}
function knock(delay) {
  if (muted || sound?.state !== 'running') return;
  const t = sound.currentTime + delay, out = sound.createGain(), comp = sound.createDynamicsCompressor();
  out.gain.value = .9; out.connect(comp).connect(sound.destination);
  // Træ mod træ: et kort smæld og nogle hurtigt udtonende egentoner.
  const n = sound.createBufferSource(), buf = sound.createBuffer(1, sound.sampleRate * .06, sound.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / d.length * 9);
  const bp = sound.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = .7;
  n.buffer = buf; n.connect(bp).connect(out); n.start(t);
  for (const [f, vol, len] of [[125, 1, .22], [310, .7, .13], [640, .45, .08], [1180, .25, .05]]) {
    const o = sound.createOscillator(), g = sound.createGain();
    o.frequency.setValueAtTime(f * 1.25, t); o.frequency.exponentialRampToValueAtTime(f, t + .03);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .002); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + .02);
  }
}

// --- Auktionariussens stemme: færdige lydfiler, så den er ens på alle enheder ---
// En replik er en liste af stykker, som ligger i /lyd. Navne og ord uden lydfil bliver sprunget over.
let index = null, talking = null, waiting = null, told = {};
const clips = new Map();
const clipKey = t => t.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').trim();
const library = fetch('/lyd/indhold.json').then(r => r.json()).then(j => { index = j; voiceBox(); }).catch(() => {});
const has = t => !!index && Object.hasOwn(index, clipKey(t));
function clip(t) {
  const k = clipKey(t);
  if (!has(t) || !sound) return Promise.resolve(null);
  if (!clips.has(k)) clips.set(k, fetch(`/lyd/${index[k]}.mp3`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => new Promise((ok, no) => sound.decodeAudioData(b, ok, no))).catch(() => { clips.delete(k); return null; }));
  return clips.get(k);
}
// "Mads P" bliver til "Mads", hvis det hele navn ikke er indlæst.
const spoken = name => [name, name.split(/[\s-]+/)[0]].find(n => has(`Solgt til ${n}!`));
const from = id => { const n = spoken(nameOf(id)); return n ? [`fra ${n}.`] : []; };
const soldTo = name => { const n = spoken(name); return [n ? `Solgt til ${n}!` : 'Solgt!']; };
const amount = n => has(`${n} kroner`) ? `${n} kroner` : 'Nyt bud';
async function speak(line) {
  if (muted || !sound) return;
  const me = talking = { nodes: [] };
  if (sound.state !== 'running') await Promise.race([sound.resume().catch(() => {}), new Promise(ok => setTimeout(ok, 500))]);
  if (talking !== me) return;
  if (sound.state !== 'running') { talking = null; return; }
  const parts = (await Promise.race([Promise.all(line.map(clip)), new Promise(ok => setTimeout(ok, 4000, []))])).filter(Boolean);
  if (talking !== me) return;
  let t = sound.currentTime + .03;
  for (const b of parts) { const n = sound.createBufferSource(); n.buffer = b; n.connect(sound.destination); n.start(t); me.nodes.push(n); t += b.duration + .05; }
  setTimeout(() => { if (talking !== me) return; talking = null; const next = waiting; waiting = null; if (next) speak(next); }, (t - sound.currentTime) * 1000);
}
// Er stemmen i gang, venter kun den nyeste melding, så den ikke kommer bagud.
const say = (...line) => { if (talking) waiting = line; else speak(line); };
function hush() { waiting = null; talking?.nodes.forEach(n => { try { n.stop(); } catch {} }); talking = null; }
const aloud = w => w.split('/').map(x => x.trim()).join(' eller ') + '.';
const pick = (list, n) => list[n % list.length];
function announce() {
  const l = S.lot, was = told, phase = S.phase, moved = was.phase && was.phase !== phase;
  told = l ? { phase, word: l.word, state: l.state, bids: l.bids, call: 0 } : { phase };
  if (moved && phase === 'speech') { hush(); setTimeout(() => say('Auktionen er slut. Nu venter vi på nytårstalen.'), 300); }
  if (moved && phase === 'done' && S.sold.length) {
    const best = S.results.rank.filter(x => x.place === 1).map(x => spoken(nameOf(x.id))).filter(Boolean);
    hush(); sfx.win(); setTimeout(() => say('Mine damer og herrer.', ...(best.length ? ['Førstepladsen går til:', ...best.flatMap((n, i) => i ? ['og', `${n}!`] : [`${n}!`])] : []), 'Gud bevare auktionen!'), 1500);
  }
  if (!l) return;
  if (was.word === l.word && was.state === l.state && was.bids === l.bids) { told.call = l.paused ? 0 : was.call; return; }
  if (l.state === 'open') {
    if (was.word !== l.word) { if (!l.bids && !l.paused) {
      sfx.fanfare(); const intro = was.word ? [pick(['Næste ord er:', 'Vi går videre til:', 'Og nu, et fornemt ord:', 'Så er vi nået til:'], S.sold.length)] : ['Mine damer og herrer.', 'Velkommen til auktion!', 'Første ord er:'];
      if (sound) clip(aloud(l.word));
      setTimeout(() => { if (told.word === l.word && told.state === 'open' && !told.bids) say(...intro, aloud(l.word), 'Hvem byder?'); }, 850); } }
    else say(amount(l.price), ...from(l.by));
  } else if (was.word === l.word && was.state === 'open') {
    hush();
    if (l.state === 'sold') setTimeout(() => say(...soldTo(nameOf(l.by))), HIT + 250); else setTimeout(() => say('Ingen bud? Så går vi videre.'), 80);
  }
}
function countdown(left) {
  const l = S.lot; if (!isBoard || !l?.by || l.state !== 'open' || l.paused || told.word !== l.word) return;
  const call = left < 2600 ? 2 : left < 5600 ? 1 : 0;
  if (call > told.call) { told.call = call; say(...(call === 1 ? [amount(l.price), 'Første gang.'] : ['Anden gang.'])); }
}
function voiceBox() {
  if (!$('#voice') || !S) return;
  const mute = index ? S.players.filter(p => !spoken(p.name)).map(p => p.name) : [];
  put('#voice', `<div><button data-try class="plain">Prøv auktionariussens stemme</button></div>${mute.length ? `<p>Stemmen kan ikke sige: ${esc(mute.join(', '))}. Navnet står stadig på tavlen.</p>` : ''}`);
}

const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// Forsiden: kongen slår igen og igen, uden lyd.
function parade() {
  const fig = $('.fig'); fig.innerHTML = auctioneer;
  const rig = fig.firstChild, loop = () => { if (!rig.isConnected) return; if (!document.hidden && !calm()) swing(rig); setTimeout(loop, 3200); };
  Promise.all([...rig.querySelectorAll('img')].map(i => i.decode().catch(() => {}))).then(() => setTimeout(loop, 900));
}

// --- Demo på forsiden: et helt spil, der spiller sig selv ---
const demoHtml = `<div class="demo"><div class="d-king"></div><div class="d-side"><div class="card d-card" id="d-card"></div><div class="d-pl" id="d-pl"></div>
  <div class="row"><button id="d-snd">Se demoen med lyd</button><span>Eksempel med opdigtede spillere og tale</span></div></div></div>`;
function tone(f, at, len, vol, type = 'triangle') {
  if (muted || sound?.state !== 'running') return;
  const t = sound.currentTime + at, o = sound.createOscillator(), g = sound.createGain();
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .01); g.gain.exponentialRampToValueAtTime(.001, t + len);
  o.connect(g).connect(sound.destination); o.start(t); o.stop(t + len + .02);
}
const sfx = {
  fanfare: () => [[392, 0, .14], [523, .15, .14], [659, .3, .14], [784, .45, .5]].forEach(([f, t, n]) => { tone(f, t, n, .13, 'sawtooth'); tone(f / 2, t, n, .16); }),
  join: i => tone([523, 659, 784][i], 0, .25, .25), bid: n => { tone(620 + n * 70, 0, .1, .22); tone(930 + n * 105, .07, .16, .18); },
  hit: () => { tone(880, 0, .5, .2, 'sine'); tone(1320, .05, .5, .12, 'sine'); }, miss: () => { tone(220, 0, .22, .25); tone(165, .16, .35, .25); },
  win: () => [[523, 0], [523, .16], [523, .32], [784, .48], [659, .8], [784, .96]].forEach(([f, t], i) => { tone(f, t, i > 2 ? .6 : .18, .22); tone(f / 2, t, i > 2 ? .6 : .18, .14); }),
};
const SALES = [
  { word: 'Danmark', bids: [[0, 1000], [1, 2500], [2, 3500], [1, 4200]], slow: true },
  { word: 'Drage', bids: [[2, 300]] },
  { word: 'Håb', bids: [[1, 500], [0, 900]] },
  { word: 'Fremtid', bids: [[0, 700]] },
];
const TALE = [['Vi kan være stolte af det, vi har sammen i '], ['Danmark', 1], ['. Lad os gå ind i det nye år med '], ['håb', 0], [' og med tillid til '], ['fremtiden', 0], ['.']];
let demoRun = 0;
function demo() {
  $('.d-king').innerHTML = auctioneer; muted = true;
  const btn = $('#d-snd'), here = $('.demo'), steps = [...document.querySelectorAll('.how li')];
  const play = async () => {
    const run = ++demoRun, loud = !muted, P = ['Anna', 'Bo', 'Carla'].map(n => ({ n, m: 10000, w: [], on: false, ok: 0 }));
    const stop = () => run !== demoRun || !here.isConnected;
    const nap = ms => new Promise((ok, no) => setTimeout(() => stop() ? no('stop') : ok(), ms));
    // Med stemme på venter handlingen, til replikken er sagt.
    const quiet = async () => { for (let i = 0; i < 50 && (talking || waiting); i++) await nap(100); };
    const step = n => steps.forEach((li, i) => li.classList.toggle('on', i === n));
    const card = (html, cls = '') => { $('#d-card').className = 'card d-card ' + cls; put('#d-card', html); };
    const people = lead => put('#d-pl', P.map((p, i) => `<div class="${i === lead ? 'lead' : ''}" style="${p.on ? '' : 'visibility:hidden'}"><b>${p.n}</b><span class="num">${kr(p.m)}</span><ul>${p.w.map(w => `<li class="${w.r === undefined ? '' : w.r ? 'yes' : 'no'}">${w.t}</li>`).join('')}</ul></div>`).join(''));
    const sale = (w, price, who, sold) => card(`<small>${sold ? 'Solgt!' : 'På auktion nu'}</small><div class="serif d-word">${w}</div><div class="num d-price">${price ? kr(price) : 'Hvem byder?'}</div><div>${who || '&nbsp;'}</div>`, sold ? 'sold' : '');
    try {
      hush(); step(0); people();
      card(`<div class="d-qr"><div>${qr(location.origin)}</div><div><div class="serif d-word" style="font-size:30px">Scan, og skriv dit navn</div><p>Telefonen er din budknap.</p></div></div>`);
      say('Mine damer og herrer.', 'Velkommen til auktion!'); await nap(900);
      for (const i of [0, 1, 2]) { P[i].on = true; people(); sfx.join(i); await nap(650); }
      await quiet(); await nap(500);
      for (const x of SALES) {
        step(x.slow ? 1 : 2); sale(x.word); sfx.fanfare(); await nap(loud ? 850 : 300); say(aloud(x.word), 'Hvem byder?'); await nap(x.slow ? 1000 : 700); await quiet();
        let last, n = 0;
        for (const [i, price] of x.bids) { last = [i, price]; sale(x.word, price, `${P[i].n} fører`); people(i); sfx.bid(n++); say(`${price} kroner`, `fra ${P[i].n}.`); await nap(loud ? 750 : 900); }
        await quiet();
        if (x.slow) for (const c of ['Første gang', 'Anden gang']) { sale(x.word, last[1], c + '…'); say(c + '.'); await nap(1000); await quiet(); }
        strike(); await nap(HIT);
        const p = P[last[0]]; p.m -= last[1]; p.w.push({ t: x.word }); sale(x.word, last[1], `Solgt til ${p.n}`, true); people();
        await nap(300); say(...soldTo(p.n)); await nap(1500); await quiet();
      }
      step(3); const said = [];
      const tale = () => card(`<small>Kongens nytårstale (opdigtet eksempel)</small><p class="serif d-tale">${TALE.map(([t, i]) => i === undefined ? t : `<mark class="${said.includes(t) ? 'on' : ''}">${t}</mark>`).join('')}</p>`);
      tale(); say('Så lytter vi til talen.'); await nap(1800); await quiet();
      for (const [t, i] of TALE) if (i !== undefined) { said.push(t); tale(); const w = P[i].w.find(w => t.toLowerCase().startsWith(w.t.toLowerCase())); w.r = true; people(i); sfx.hit(); await nap(1000); }
      P[2].w[0].r = false; people(); sfx.miss(); say('Ingen drage i år.'); await nap(1500); await quiet();
      card('<small>To rigtige ord</small><div class="serif d-word">Anna vinder!</div><div>Bo fik ét, og Carla satsede på en drage.</div>', 'sold'); people(0); sfx.win(); strike(); await nap(1300); say('Førstepladsen går til:', 'Anna!', 'Gud bevare auktionen!'); await nap(4200); await quiet();
      if (loud) { muted = true; btn.textContent = 'Afspil igen med lyd'; await nap(5000); }
      play();
    } catch (e) { if (e !== 'stop') throw e; }
  };
  btn.onclick = () => { muted = !muted; btn.textContent = muted ? 'Se demoen med lyd' : 'Slå lyd fra'; if (muted) hush(); else { wake(); play(); } };
  const pause = () => { if (!here.isConnected) return; if (document.hidden) { demoRun++; hush(); } else { muted = true; btn.textContent = 'Se demoen med lyd'; play(); } };
  document.addEventListener('visibilitychange', pause); play();
}
function strike() {
  const rig = $('.rig');
  if (!rig || calm() || document.hidden) return knock(0);
  swing(rig); knock(HIT / 1000);
}
function swing(rig) {
  rig.classList.add('on');
  const a = [...rig.querySelectorAll('[data-j]')].map(el => el.animate(SWING.map(k => ({ offset: k[0] / LAST, transform: `rotate(${k[1 + Number(el.dataset.j)]}deg)` })), LAST));
  a[0].onfinish = () => rig.classList.remove('on');
}
// Slår én gang, når et ord bliver solgt, men ikke hvis siden åbnes bagefter.
function gavel() {
  const l = S.lot, now = l ? l.word + '|' + l.state : '';
  if (seen === l?.word + '|open' && l?.state === 'sold') strike();
  seen = now;
}
for (const e of ['pointerdown', 'click', 'keydown']) document.addEventListener(e, wake);

const lotHtml = `<div class="lot" aria-live="polite"><div class="time"><i></i></div><div class="word serif"></div><div class="price num"></div><div class="who"></div></div>`;
function rankHtml() {
  const max = Math.max(1, ...S.results.rank.map(r => r.hits));
  return S.results.rank.map(r => `<li><span class="serif">${esc(r.place)}.</span><span>${esc(nameOf(r.id))}${r.id === S.me ? ' (dig)' : ''}</span><span class="num">${esc(r.hits)} ${r.hits === 1 ? "rigtigt" : "rigtige"}, ${kr(r.money)}</span><span class="bar2"><i style="width:${r.hits / max * 100}%"></i></span></li>`).join('');
}
function winners() { return S.results.rank.filter(r => r.place === 1).map(r => nameOf(r.id)).join(' og '); }
function draw() { isBoard ? drawBoard() : drawPhone(); }

// --- Tavle ---
function qr(url) { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
const joinUrl = () => `${base}/${code}`;
const stage = (main, bar = '') => `<div class="board" style="${S.phase === 'auction' ? '' : 'grid-template-columns:minmax(0,1fr)'}">${main}</div>${token && bar ? `<div class="bar">${bar}</div>` : ''}`;
function drawBoard() {
  gavel(); announce();
  const p = S.phase;
  if (p === 'lobby') {
    mount('b-lobby', stage(`<section class="stage"><div class="lobby"><div class="qr"><div id="qr"></div><div class="big serif">${esc(code)}</div><div id="url" style="overflow-wrap:anywhere"></div></div>
      <div class="stack"><h1>Scan koden og skriv dit navn</h1><p id="cnt"></p><div id="names" class="chips"></div>
      ${token ? `<div id="voice" class="stack"></div><details class="card"><summary style="font-weight:800;cursor:pointer">Ord og indstillinger</summary><form id="sf" class="stack" style="margin-top:14px"><div class="set">
        <label>Startbeløb<input id="s-money" type="number" min="1000" step="100"></label><label>Ord pr. plade<input id="s-max" type="number" min="1" max="50"></label><label>Sekunder pr. ord<input id="s-secs" type="number" min="5" max="120"></label><label>Minutter i alt<input id="s-mins" type="number" inputmode="numeric" min="1" max="600" placeholder="Ingen grænse"></label></div>
        <label for="s-words">Ord, ét pr. linje. Brug skråstreg til flere former: barn/børn</label><textarea id="s-words" rows="12"></textarea>
        <label>Adresse i QR-koden<input id="s-url" type="url"></label><button>Gem</button></form></details>` : ''}</div>${king}</div></section>`,
      `<button data-h="start" id="start">Start auktionen</button><span id="hint"></span>`), () => {
      const f = $('#sf'); if (!f) return;
      $('#s-money').value = S.set.money; $('#s-max').value = S.set.max; $('#s-secs').value = S.set.secs; $('#s-mins').value = S.set.mins || ''; $('#s-words').value = S.words.join('\n'); $('#s-url').value = base;
      const save = guard(async () => {
        base = $('#s-url').value.trim().replace(/\/+$/, '') || base; try { sessionStorage.setItem('adresse', base); } catch {}
        await host('setup', { words: $('#s-words').value.split('\n'), set: { money: $('#s-money').value, max: $('#s-max').value, secs: $('#s-secs').value, mins: $('#s-mins').value || 0 } });
        if (S.phase === 'lobby') draw(); toast('Gemt.'); });
      f.onsubmit = e => { e.preventDefault(); save(); };
      f.onchange = save; // Så timeren også gælder, hvis man glemmer at trykke Gem.
    });
    put('#qr', qr(joinUrl())); text('#url', joinUrl().replace(/^https?:\/\//, ''));
    text('#cnt', S.players.length ? `${S.players.length} med. Hver spiller får ${kr(S.set.money)} i spillepenge.` : 'Venter på den første spiller.');
    put('#names', S.players.map(x => token ? `<button class="chip" data-kick="${esc(x.id)}" title="Fjern spiller">${esc(x.name)}</button>` : `<span class="chip">${esc(x.name)}</span>`).join(''));
    voiceBox();
    if (token) { $('#start').disabled = S.players.length < 2; text('#hint', S.players.length < 2 ? 'Mindst to spillere' : `${S.wordCount} ord på auktion${S.set.mins ? `, slutter efter ${S.set.mins} min.` : ''}`); }
  } else if (p === 'auction') {
    mount('b-auction', stage(`<section class="stage"><div class="row"><h2 class="grow" id="left"></h2><h2 class="num total"></h2><h2 id="secs" class="num"></h2></div><div class="sale">${auctioneer}${lotHtml}</div><div id="pls" class="cols"></div></section>
      <aside class="side"><div class="qr"><div>${qr(joinUrl())}</div><div>Kom med<br><b class="serif" style="font-size:28px">${esc(code)}</b></div></div><div><h2>Bud</h2><ol id="feed" class="feed"></ol></div></aside>`,
      `<button data-h="pause" id="pause">Pause</button><button data-h="hammer" class="plain" id="ham"></button><span class="grow"></span><button data-mute class="plain">${muted ? 'Slå lyd til' : 'Slå lyd fra'}</button><button data-end class="plain">Afslut auktionen</button>`));
    lotInfo(); text('#left', `${S.left} ord tilbage efter dette`);
    text('#pause', S.lot.paused ? 'Fortsæt' : 'Pause'); text('#ham', S.lot.state !== 'open' ? 'Næste ord' : S.lot.by ? 'Hammerslag nu' : 'Spring ordet over');
    put('#pls', plates()); put('#feed', S.feed.slice(0, 14).map(f => f.type === 'bid' ? `<li><span>${esc(nameOf(f.by))} byder på ${esc(f.word)}</span><span class="num">${kr(f.price)}</span></li>`
      : `<li class="s"><span>${f.type === 'sold' ? `${esc(f.word)} solgt til ${esc(nameOf(f.by))}` : `${esc(f.word)} blev ikke solgt`}</span><span class="num">${f.price ? kr(f.price) : ''}</span></li>`).join('') || '<li>Ingen bud endnu</li>');
  } else if (p === 'speech') {
    mount('b-speech', stage(`<section class="stage"><div class="hero">${king}<h1>${overText[S.over] || 'Auktionen er slut.'} Nu venter vi på kongen.</h1></div>${token ? upload() : ''}<div id="pls" class="cols"></div></section>`), wireUpload);
    put('#pls', plates());
  } else {
    mount('b-done', stage(`<section class="stage"><div class="hero">${king}<h1 id="win"></h1></div><ol id="rank" class="rank"></ol><div class="card"><h2>Ordene i talen</h2><p class="mute" id="len"></p><table class="res"><tbody id="res"></tbody></table></div>
      ${token ? `<details class="card"><summary style="font-weight:800;cursor:pointer">Upload en anden tekst</summary><div style="margin-top:14px">${upload()}</div></details>` : ''}</section>`, `<button data-again>Spil igen med samme spillere</button>`), wireUpload);
    text('#win', S.sold.length ? `${winners()} vinder` : 'Ingen ord blev solgt'); put('#rank', rankHtml());
    text('#len', `Talen er på ${S.results.count} ord.${token ? ' Tryk på et resultat for at rette det.' : ''}`);
    put('#res', S.results.words.map(w => { const s = S.sold.find(s => s.word === w.word), lab = w.ok ? 'Rigtig' : 'Ikke med';
      return `<tr><td><b>${esc(w.word)}</b><br><span class="mute">${esc(nameOf(s?.by))}, ${kr(s?.price || 0)}</span>${w.quote ? `<div class="quote">Nævnt ${esc(w.count)} ${w.count === 1 ? 'gang' : 'gange'}: “…${esc(w.quote)}…”</div>` : ''}${w.edited ? '<div class="quote">Rettet af værten</div>' : ''}</td><td style="text-align:right">${token ? `<button class="${w.ok ? 'yes' : 'no'}" data-word="${esc(w.word)}">${lab}</button>` : `<b>${lab}</b>`}</td></tr>`; }).join(''));
  }
}
function plates() {
  return S.players.map(p => { const w = wordsOf(p.id);
    return `<div class="pl ${S.lot?.by === p.id ? 'lead' : ''} ${p.on ? '' : 'off'}"><div class="nm">${esc(p.name)}</div><div class="m num">${kr(p.money)}</div><div class="meter"><i style="width:${Math.min(100, p.money / S.set.money * 100)}%"></i></div>
    <ul><li><span>${w.length} af ${esc(S.set.max)} ord</span></li>${w.map(x => `<li><b>${esc(x.word)}</b><span class="num">${kr(x.price)}</span></li>`).join('')}</ul></div>`; }).join('');
}
const upload = () => `<div class="card stack"><h2>Når talen er holdt</h2><p>Upload talen som tekst, Word eller PDF, eller sæt teksten ind. Så finder spillet vinderen.</p>
  <div class="drop"><label for="file">Vælg fil (.txt, .docx, .pdf)</label><input id="file" type="file" accept=".txt,.md,.srt,.vtt,.docx,.pdf"></div>
  <label for="sp">Talens tekst</label><textarea id="sp" rows="9"></textarea><button id="judge">Find vinderen</button></div>`;
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Filen kunne ikke læses.')); document.head.append(s); });
async function readFile(f) {
  const ext = f.name.split('.').pop().toLowerCase();
  if (ext === 'docx') { if (!window.mammoth) await script('/vendor/mammoth.browser.min.js'); return (await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value; }
  if (ext === 'pdf') {
    if (!window.pdfjsLib) await script('/vendor/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.js';
    const d = await pdfjsLib.getDocument({ data: await f.arrayBuffer(), isEvalSupported: false }).promise; let out = '';
    for (let i = 1; i <= d.numPages; i++) out += (await (await d.getPage(i)).getTextContent()).items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('') + '\n';
    return out;
  }
  if (!['txt', 'md', 'srt', 'vtt'].includes(ext)) throw new Error('Filtypen kan ikke læses. Brug .txt, .docx eller .pdf.');
  const b = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
function wireUpload() {
  const f = $('#file'); if (!f) return;
  f.onchange = async () => { if (!f.files[0]) return; try { const t = await readFile(f.files[0]); if (!t.trim()) throw new Error('Der er ingen tekst i filen.'); $('#sp').value = t; toast('Teksten er hentet. Tryk på Find vinderen.'); } catch (e) { toast(/^[A-ZÆØÅ].*\.$/.test(e.message) ? e.message : 'Filen kunne ikke læses.'); } };
  $('#judge').onclick = guard(async () => { await host('speech', { text: $('#sp').value }); scrollTo(0, 0); });
}

// --- Telefon ---
function drawPhone() {
  const me = S.players.find(p => p.id === S.me); if (!me) return joinForm();
  const p = S.phase, mine = wordsOf(me.id);
  const top = `<div class="top"><b>${esc(me.name)}</b><span class="m num" id="money"></span></div>`;
  const plate = `<h2 id="pt"></h2><div class="plate" id="plate"></div>`;
  if (p === 'lobby') mount('p-lobby', `<div class="phone">${top}<div class="center stack" style="margin:auto 0">${king}<h1>Du er med</h1><p>Auktionen starter, når værten er klar.</p><div id="names" class="chips" style="justify-content:center"></div></div></div>`);
  else if (p === 'auction') mount('p-auction', `<div class="phone">${top}<div class="num total"></div>${lotHtml}<div class="bids"><button data-i="0"></button><button data-i="1"></button><button data-i="2"></button></div>
    <form class="own" id="own"><input id="amt" type="number" inputmode="numeric" step="1" placeholder="Eget bud i kr." aria-label="Eget bud i kroner"><button>Byd</button></form><p id="why" class="center" style="min-height:1.5em"></p>${plate}<h2>Seneste bud</h2><ol id="feed" class="feed"></ol></div>`, () => {
    app.querySelectorAll('[data-i]').forEach(b => b.onclick = guard(() => send(Number(b.dataset.a), b.dataset.w)));
    $('#own').onsubmit = e => { e.preventDefault(); guard(async () => { await send(Number($('#amt').value), S.lot?.word); $('#amt').value = ''; $('#amt').blur(); })(); };
  });
  else if (p === 'speech') mount('p-speech', `<div class="phone">${top}${king}<h1>Lyt efter dine ord</h1><p>${overText[S.over] || ''} Vinderen bliver fundet, når talen er uploadet.</p>${plate}</div>`);
  else mount('p-done', `<div class="phone">${top}<h1 id="win"></h1><ol id="rank" class="rank"></ol>${plate}</div>`);

  text('#money', kr(me.money));
  put('#names', S.players.map(x => `<span class="chip">${esc(x.name)}</span>`).join(''));
  text('#pt', `Din plade: ${mine.length} af ${S.set.max} ord`);
  const hits = hitSet();
  put('#plate', Array.from({ length: Math.max(S.set.max, mine.length) }, (_, i) => mine[i] ? `<div class="slot full ${p === 'done' ? hits.has(mine[i].word) ? 'hit' : 'miss' : ''}"><b>${esc(mine[i].word)}</b><small>${p === 'done' ? hits.has(mine[i].word) ? 'Rigtig' : 'Ikke med' : kr(mine[i].price)}</small></div>` : '<div class="slot"></div>').join(''));
  if (p === 'auction') {
    lotInfo(); const l = S.lot, lead = l.by === me.id && l.state === 'open', full = mine.length >= S.set.max;
    const why = full ? 'Din plade er fuld.' : lead ? 'Du har det højeste bud.' : me.money < l.price + S.step ? 'Du har ikke penge nok til at byde over.' : '';
    app.querySelectorAll('[data-i]').forEach((b, i) => { const a = l.price + [S.step, S.step * 5, S.step * 10][i]; b.dataset.a = a; b.dataset.w = l.word; text(`[data-i="${i}"]`, kr(a)); b.disabled = !!why || l.state !== 'open' || !!l.paused || a > me.money; });
    $('#own button').disabled = !!why || l.state !== 'open' || !!l.paused; text('#why', why);
    put('#feed', S.feed.filter(f => f.type === 'bid').slice(0, 5).map(f => `<li><span>${esc(nameOf(f.by))}: ${esc(f.word)}</span><span class="num">${kr(f.price)}</span></li>`).join(''));
  }
  if (p === 'done') { const r = S.results.rank.find(r => r.id === me.id); text('#win', r?.place === 1 && S.sold.length ? 'Du har vundet!' : S.sold.length ? `${winners()} vinder` : 'Ingen ord blev solgt'); put('#rank', rankHtml()); }
}
const send = (amount, word) => api(code + '/bid', { token, amount, word });

app.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('try' in b.dataset) { hush(); setTimeout(() => speak(['Mine damer og herrer.', '1500 kroner', 'Første gang.', 'Anden gang.', ...soldTo(S.players[0]?.name || 'Anna')]), 80); }
  if ('mute' in b.dataset) { muted = !muted; if (muted) hush(); store.set('lyd', muted ? 'fra' : 'til'); b.textContent = muted ? 'Slå lyd til' : 'Slå lyd fra'; }
  if (b.dataset.h) guard(() => host(b.dataset.h))();
  if (b.dataset.word) guard(() => host('toggle', { word: b.dataset.word }))();
  // Handlinger, der ikke kan fortrydes, kræver to tryk.
  const twice = 'kick' in b.dataset ? ['Fjern?', () => host('kick', { id: b.dataset.kick })] : 'end' in b.dataset ? ['Tryk igen for at afslutte', () => host('end')] : 'again' in b.dataset ? ['Tryk igen for at slette resultatet', () => host('again')] : null;
  if (twice) { if (b.dataset.sure) return guard(twice[1])(); const old = b.textContent; b.dataset.sure = 1; b.textContent = twice[0]; setTimeout(() => { delete b.dataset.sure; b.textContent = old; }, 3000); }
});

(async () => {
  requestAnimationFrame(clock);
  if (!code) return home();
  if (isBoard) {
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) { try { base = (await api('info')).lan; } catch {} try { base = sessionStorage.getItem('adresse') || base; } catch {} }
    connect();
  } else token ? connect() : joinForm();
})();
}
