// Afgør, om et ord fra auktionen findes i talen.
const SUFFIX = new Set(['s','e','en','et','er','ene','erne','ens','ets','ers','enes','ernes',
  'n','ns','r','rs','ne','nes','rne','rnes','t','ts','ere','est','este']);
const norm = s => s.normalize('NFC').toLowerCase();

function tokens(text) {
  // Saml ord, der er delt med bindestreg ved linjeskift (typisk i PDF-filer).
  const clean = text.normalize('NFC').replace(/\u00ad/g, '').replace(/(\p{Ll})-\s*\n\s*(\p{Ll})/gu, '$1$2');
  const list = [];
  for (const m of clean.matchAll(/[\p{L}\p{N}]+/gu)) list.push({ t: norm(m[0]), i: m.index, end: m.index + m[0].length });
  return { clean, list };
}

function same(token, word) {
  if (token === word) return true;
  if (word.length < 3 || !token.startsWith(word)) return false;
  const rest = token.slice(word.length);
  if (SUFFIX.has(rest)) return true;
  // ven -> venner, håb -> håbbet osv.: dobbelt slutkonsonant.
  return rest[0] === word.at(-1) && !/[aeiouyæøå]/.test(rest[0]) && rest.length > 1 && SUFFIX.has(rest.slice(1));
}

function find(entry, speech) {
  const { clean, list } = speech;
  const variants = entry.split('/').map(v => (norm(v).match(/[\p{L}\p{N}]+/gu) || [])).filter(v => v.length);
  let count = 0, quote = '';
  for (let i = 0; i < list.length; i++) {
    const v = variants.find(v => v.every((w, k) => list[i + k] && same(list[i + k].t, w)));
    if (!v) continue;
    count++;
    if (!quote) {
      const a = list[Math.max(0, i - 6)].i, b = list[Math.min(list.length - 1, i + v.length + 5)].end;
      quote = clean.slice(a, b).replace(/\s+/g, ' ');
    }
  }
  return { count, quote };
}
module.exports = { tokens, find, same };
