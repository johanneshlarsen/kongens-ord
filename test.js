const test = require('node:test'), assert = require('node:assert');
const { tokens, find } = require('./match'), { server } = require('./server');
const has = (w, t) => find(w, tokens(t)).count;
test('ord findes med danske bøjninger', () => {
  assert.equal(has('Danmark', 'Hele Danmarks fremtid'), 1);
  assert.equal(has('ven', 'Gode venner og en ven, men ikke vente'), 2);
  assert.equal(has('Barn/børn', 'Børnene og et barn'), 2);
  assert.equal(has('Gud bevare Danmark', 'GUD BEVARE DANMARK.'), 1);
  assert.equal(has('Grønland', 'Grøn-\nland er smukt'), 1);
  assert.equal(has('fred', 'fredag og fredelig'), 0);
  assert.equal(has('mod', 'modig'), 0);
});
test('et helt spil', async t => {
  await new Promise(r => server.listen(0, r)); const u = `http://localhost:${server.address().port}/api/`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const post = async (p, b = {}) => { const r = await fetch(u + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json()) }; };
  const g = await post('create'), c = g.code, h = (a, b) => post(`${c}/host/${a}`, { token: g.host, ...b });
  let S; const es = await fetch(`${u}${c}/events?token=${g.host}`); const rd = es.body.getReader();
  (async () => { let buf = ''; for (;;) { const { value, done } = await rd.read().catch(() => ({ done: 1 })); if (done) return; buf += Buffer.from(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = buf.slice(0, i); buf = buf.slice(i + 2); if (m.startsWith('data: ')) S = JSON.parse(m.slice(6)); } } })();
  const wait = () => new Promise(r => setTimeout(r, 60));
  const a = await post(`${c}/join`, { name: 'Anna' }), b = await post(`${c}/join`, { name: 'Bo' }); await post(`${c}/join`, { name: 'Carl' });
  assert.equal((await post(`${c}/host/start`, { token: a.token })).s, 403);
  await h('setup', { words: ['Danmark', 'Drage'], set: { money: 10000, max: 1, secs: 20 } });
  assert.equal((await h('start')).s, 200); await wait();
  const bid = (p, amount) => post(`${c}/bid`, { token: p.token, amount, word: S.lot.word });
  assert.equal(S.players[0].money, 10000);
  assert.equal((await bid(a, 50)).s, 400); assert.equal((await bid(a, 10100)).s, 400); assert.equal((await bid(a, 1.5e3 + .5)).s, 400);
  assert.equal((await bid(a, 1000)).s, 200); assert.equal((await bid(b, 1050)).s, 400); assert.equal((await bid(a, 2000)).s, 400);
  assert.equal((await bid(b, 1100)).s, 200); await wait(); const first = S.lot.word;
  await h('hammer'); await wait(); assert.equal(S.players[1].money, 8900); assert.equal(S.players[0].money, 10000);
  await h('hammer'); await wait(); assert.notEqual(S.lot.word, first);
  assert.equal((await bid(b, 500)).s, 400, 'fuld plade'); assert.equal((await bid(a, 200)).s, 200);
  await h('hammer'); await h('hammer'); await wait(); assert.equal(S.phase, 'speech');
  await h('speech', { text: 'Kære alle sammen. ' + 'Vi ser tilbage på året der gik i Danmark. '.repeat(4) }); await wait();
  assert.equal(S.phase, 'done');
  const win = S.sold.find(s => s.word === 'Danmark').by; assert.deepEqual(S.results.rank.map(r => [r.id === win, r.hits, r.place]), [[true, 1, 1], [false, 0, 2], [false, 0, 3]]);
  assert.equal((await post('constructor')).s, 404); assert.equal((await h('constructor')).s, 404);
});

test('auktionen slutter på tid og på penge', async t => {
  const { server } = require('./server'); await new Promise(r => server.listen(0, r)); const u = `http://localhost:${server.address().port}/api/`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  const post = async (p, b = {}) => { const r = await fetch(u + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json()) }; };
  const state = async (c, tok) => { const r = await fetch(`${u}${c}/events?token=${tok}`), rd = r.body.getReader(); const { value } = await rd.read(); await rd.cancel(); return JSON.parse(Buffer.from(value).toString().match(/data: (.*)/)[1]); };
  const start = async set => { const g = await post('create'), a = await post(`${g.code}/join`, { name: 'A' }), b = await post(`${g.code}/join`, { name: 'B' }); const h = (x, y) => post(`${g.code}/host/${x}`, { token: g.host, ...y });
    await h('setup', { words: ['Et', 'To', 'Tre', 'Fire'], set }); await h('start'); return { c: g.code, h, a, b, get: () => state(g.code, g.host) }; };
  // Penge: når A har brugt alt, kan kun B byde.
  const m = await start({ money: 1000, max: 10, secs: 20 }); let S = await m.get(); assert.equal(S.deadline, 0);
  await post(`${m.c}/bid`, { token: m.a.token, amount: 1000, word: S.lot.word }); await m.h('hammer'); assert.equal((await m.get()).lot.state, 'sold');
  await m.h('hammer'); S = await m.get(); assert.equal(S.phase, 'speech'); assert.equal(S.over, 'money');
  // Tid: gendan et spil med få sekunder tilbage, og lad uret løbe ud.
  const q = await start({ money: 10000, max: 10, secs: 60, mins: 5 }); S = await q.get(); assert.ok(S.deadline - S.now > 299000 && S.deadline - S.now <= 300000);
  await q.h('pause'); S = await q.get(); assert.equal(S.deadline, 0); assert.ok(S.clockLeft > 299000);
  const k = { ...S.backup, code: 'ZZZZ', clockLeft: 1500 }; await post('restore', { backup: k }); const z = (x, y) => post(`ZZZZ/host/${x}`, { token: k.host, ...y });
  await z('pause'); S = await state('ZZZZ', k.host); assert.ok(S.lot.ends <= S.deadline); assert.equal((await post('ZZZZ/bid', { token: q.a.token, amount: 300, word: S.lot.word })).s, 200);
  await new Promise(r => setTimeout(r, 1700)); S = await state('ZZZZ', k.host); assert.equal(S.lot.state, 'sold'); assert.equal(S.sold.length, 1);
  await new Promise(r => setTimeout(r, 4100)); S = await state('ZZZZ', k.host); assert.equal(S.phase, 'speech'); assert.equal(S.over, 'time');
});
