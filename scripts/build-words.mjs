/**
 * Puts the hand-written cards from scripts/words-src/pack-NN.txt into public/words/pack-NN.json.
 *
 *   node scripts/build-words.mjs          checks every source file and writes the packs
 *   node scripts/build-words.mjs --check  only checks
 *
 * One card per line:  word|pos|paragraph|english|arabic|Arabic description|other meanings
 * In the paragraph every use of the word is in [brackets]. Other meanings are "meaning=example=Arabic",
 * separated by ";". The Academic tag and word family stay as they are in the pack.
 * The "Often used with" phrases come from partners.txt:  word|phrase, phrase
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'scripts', 'words-src');
const out = path.join(root, 'public', 'words');
const list = JSON.parse(fs.readFileSync(path.join(out, 'list.json'), 'utf8'));
const ARABIC = /[\u0600-\u06FF]/;
const POS = ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'pronoun', 'determiner', 'number', 'interjection'];
let problems = 0;
const bad = (msg) => {
  problems++;
  console.error(msg);
};

for (const file of fs.readdirSync(src).filter((f) => /^pack-\d\d\.txt$/.test(f)).sort()) {
  const n = Number(file.slice(5, 7));
  const words = list.slice((n - 1) * 100, n * 100);
  const lines = fs.readFileSync(path.join(src, file), 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const cards = new Map();
  for (const line of lines) {
    const f = line.split('|');
    const [word, pos, paragraph, english, arabic, arabicDesc, other = ''] = f;
    const at = `${file} ${word}`;
    if (f.length !== 7) bad(`${at}: ${f.length} fields instead of 7`);
    if (!words.includes(word)) bad(`${at}: not one of this pack's words`);
    if (cards.has(word)) bad(`${at}: written twice`);
    if (!POS.includes(pos)) bad(`${at}: unknown part of speech "${pos}"`);
    if (!/\[[^\]]+\]/.test(paragraph ?? '')) bad(`${at}: the word is not marked`);
    if (((paragraph ?? '').match(/[.!?]"?(\s|$)/g) ?? []).length < 2) bad(`${at}: fewer than two sentences`);
    const forms = new Set([word, ...[...(paragraph ?? '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].toLowerCase())]);
    const unmarked = (paragraph ?? '').replace(/\[[^\]]+\]/g, ' ').toLowerCase().match(/[a-z']+/g) ?? [];
    const leak = unmarked.find((u) => forms.has(u));
    if (leak) bad(`${at}: "${leak}" is also used without brackets, which gives the answer away`);
    if (!english || !ARABIC.test(arabic ?? '') || !ARABIC.test(arabicDesc ?? '')) bad(`${at}: a meaning is missing`);
    const others = other
      .split(';')
      .filter(Boolean)
      .map((o) => {
        const [meaning, example, ar] = o.split('=');
        if (!meaning || !example || !ARABIC.test(ar ?? '')) bad(`${at}: other meaning "${o}" is incomplete`);
        return { meaning, example, arabic: ar };
      });
    cards.set(word, { word, pos, paragraph: (paragraph ?? '').replace(/\[([^\]]+)\]/g, '**$1**'), english, arabic, arabicDesc, other: others });
  }
  const missing = words.filter((w) => !cards.has(w));
  if (missing.length) bad(`${file}: missing ${missing.join(' ')}`);
  if (problems || process.argv.includes('--check')) continue;
  const target = path.join(out, `pack-${String(n).padStart(2, '0')}.json`);
  const old = new Map(JSON.parse(fs.readFileSync(target, 'utf8')).map((c) => [c.word, c]));
  const merged = words.map((w) => {
    const { academic = false, family = [], partners = [] } = old.get(w) ?? {};
    return { ...cards.get(w), academic, family, partners };
  });
  fs.writeFileSync(target, JSON.stringify(merged));
  console.log(`wrote pack ${n}`);
}
// "Often used with": partners.txt -> the partners of every card it lists.
const partners = new Map();
for (const line of fs.readFileSync(path.join(src, 'partners.txt'), 'utf8').split(/\r?\n/)) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [word, phrases, extra] = line.split('|');
  const at = `partners ${word}`;
  if (phrases === undefined || extra !== undefined) bad(`${at}: needs exactly one "|"`);
  if (!list.includes(word)) bad(`${at}: not in the word list`);
  if (partners.has(word)) bad(`${at}: listed twice`);
  partners.set(word, (phrases ?? '').split(',').map((p) => p.trim()).filter(Boolean));
}
if (!problems && !process.argv.includes('--check')) {
  for (const file of fs.readdirSync(out).filter((f) => /^pack-\d\d\.json$/.test(f))) {
    const cards = JSON.parse(fs.readFileSync(path.join(out, file), 'utf8'));
    if (!cards.some((c) => partners.has(c.word))) continue;
    fs.writeFileSync(path.join(out, file), JSON.stringify(cards.map((c) => (partners.has(c.word) ? { ...c, partners: partners.get(c.word) } : c))));
  }
}
/** Usage practice covers the words with hand-written cards. */
const USAGE_WORDS = 1800;
// Word-usage practice: usage.txt -> usage.json, one item per line (the format is at the top of usage.txt).
const usageFile = path.join(src, 'usage.txt');
if (fs.existsSync(usageFile)) {
  const items = [];
  const perPack = {};
  const ids = new Set();
  for (const line of fs.readFileSync(usageFile, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const f = line.split('|');
    const [kind, word, text, answers, why, arabic] = f;
    const at = `usage ${kind} ${word}`;
    const rank = list.indexOf(word) + 1;
    const gap = (text ?? '').match(/\[([^\]]*)\]/g) ?? [];
    if (f.length !== 6) bad(`${at}: ${f.length} fields instead of 6`);
    if (!['fix', 'choose'].includes(kind)) bad(`${at}: unknown kind`);
    if (rank < 1 || rank > USAGE_WORDS) bad(`${at}: not in the first ${USAGE_WORDS} words`);
    if (gap.length !== 1 || (kind === 'fix') !== (gap[0] !== '[]')) bad(`${at}: the marked part is wrong`);
    if (!why || !ARABIC.test(arabic ?? '')) bad(`${at}: the reason is missing`);
    const list2 = (answers ?? '').split('/');
    if (kind === 'choose' && new Set(list2).size !== 3) bad(`${at}: needs three different options`);
    items.push({ rank, kind, text, answers: list2, why, arabic });
    if (ids.has(`${kind}-${rank}`)) bad(`${at}: two items with the same word and kind`);
    ids.add(`${kind}-${rank}`);
    const p = Math.ceil(rank / 100);
    perPack[p] = (perPack[p] ?? 0) + 1;
  }
  console.log(`${items.length} usage items, per pack:`, JSON.stringify(perPack));
  if (!problems && !process.argv.includes('--check')) {
    fs.writeFileSync(path.join(out, 'usage.json'), JSON.stringify(items.sort((a, b) => a.rank - b.rank)));
  }
}
console.log(problems ? `${problems} problems` : 'all cards are complete');
process.exit(problems ? 1 : 0);
