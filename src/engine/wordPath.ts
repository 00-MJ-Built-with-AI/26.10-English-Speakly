/** The path through the 5,000 words: one pack of 100 at a time, a pack test, usage practice and the next step. */
import { dateKey } from './progress.ts';
import { LEARNED_BOX } from './srs.ts';
import { dayNumber, dueRanks, gradeWord, KNOWN, nextNew, packRange, PACKS, sentencesOf, type WordCard, type WordState, type WordsData } from './words.ts';

export const TEST_SIZE = 25;
export const TEST_PASS = 0.8;
/** Known or learned words that finish a pack without its test. */
export const PACK_STRONG = 80;
export const SESSION_NEW = 10;
export const SESSION_REVIEWS = 15;
export const USAGE_SIZE = 10;
/** The Continue button waits until this many usage exercises are ready. */
export const USAGE_MIN = 5;

const isStrong = (s: WordState | undefined) => Boolean(s && (s[0] === KNOWN || s[0] >= LEARNED_BOX));

function countInPack(w: WordsData, pack: number, test: (s: WordState | undefined) => boolean): number {
  const [from, to] = packRange(pack);
  let n = 0;
  for (let r = from; r <= to; r++) if (test(w.items[r])) n++;
  return n;
}

export const packDone = (w: WordsData, pack: number): boolean => Boolean(w.packsDone?.[pack]) || countInPack(w, pack, isStrong) >= PACK_STRONG;

/** The first pack that is not finished; undefined once all are. */
export function currentPack(w: WordsData): number | undefined {
  for (let p = 1; p <= PACKS; p++) if (!packDone(w, p)) return p;
  return undefined;
}

/** New words can be studied in the current pack, in finished packs, and in packs already started. */
export const packOpen = (w: WordsData, pack: number): boolean => pack <= (currentPack(w) ?? PACKS) || packDone(w, pack) || countInPack(w, pack, Boolean) > 0;

export const learnedToday = (w: WordsData, now = Date.now()) => (w.today.date === dateKey(now) ? w.today.n : 0);

export interface Session {
  reviews: number[];
  fresh: number[];
}

/** The next short session: due reviews and new words from the current pack (or only from `pack`). */
export function buildSession(w: WordsData, available: Set<number>, opts: { pack?: number; reviewOnly?: boolean } = {}, now = Date.now()): Session {
  if (opts.reviewOnly) return { reviews: dueRanks(w.items, now).slice(0, 30), fresh: [] };
  if (opts.pack) return { reviews: [], fresh: packOpen(w, opts.pack) ? nextNew(w.items, SESSION_NEW, available, opts.pack) : [] };
  const reviews = dueRanks(w.items, now).slice(0, SESSION_REVIEWS);
  const cur = currentPack(w);
  const left = w.daily - learnedToday(w, now);
  // Once the daily goal is reached, new words are only offered when nothing is waiting for review.
  const count = left > 0 ? Math.min(SESSION_NEW, left) : reviews.length ? 0 : SESSION_NEW;
  return { reviews, fresh: cur && count ? nextNew(w.items, count, available, cur) : [] };
}

/** Reviews and new words mixed evenly, starting with a review. */
export function mixed({ reviews, fresh }: Session): number[] {
  const [long, short] = reviews.length >= fresh.length ? [reviews, fresh] : [fresh, reviews];
  const out: number[] = [];
  let used = 0;
  long.forEach((r, i) => {
    out.push(r);
    const want = Math.round(((i + 1) * short.length) / long.length);
    while (used < want) out.push(short[used++]);
  });
  return out;
}

/** Puts a missed word back a few cards later in the same session. */
export function requeue<T>(rest: T[], item: T, gap = 4): T[] {
  const at = Math.min(gap, rest.length);
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

/**
 * Saves the first answer to a word in a session. A new word that is right at once was half known
 * already, so it waits 3 days instead of 1; a new word that is missed is normal and not a "miss".
 */
export function recordAnswer(w: WordsData, rank: number, right: boolean, now = Date.now()): { isNew: boolean } {
  const isNew = !w.items[rank];
  if (isNew) {
    const day = dateKey(now);
    w.items[rank] = gradeWord(right ? [1, 0] : undefined, right, now);
    w.today = { date: day, n: learnedToday(w, now) + 1 };
    w.history = { ...w.history, [day]: (w.history?.[day] ?? 0) + 1 };
  } else {
    w.items[rank] = gradeWord(w.items[rank], right, now);
    if (!right) w.misses = { ...w.misses, [rank]: (w.misses?.[rank] ?? 0) + 1 };
  }
  return { isNew };
}

// ---- Pack test ----

/** A random sample of the pack's words. */
export function testRanks(pack: number, random: () => number = Math.random, size = TEST_SIZE): number[] {
  const [from, to] = packRange(pack);
  const all = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, size);
}

/**
 * Saves a pack test. Passed: the pack is finished, missed words go to review and the pack's other
 * unseen words count as known. Not passed: missed words already studied come back tomorrow, and
 * unseen ones stay new so they are taught.
 */
export function finishTest(w: WordsData, pack: number, results: Map<number, boolean>, now = Date.now()): { passed: boolean; right: number; total: number } {
  const total = results.size;
  const right = [...results.values()].filter(Boolean).length;
  const passed = total > 0 && right / total >= TEST_PASS;
  for (const [rank, ok] of results) if (!ok && (passed || w.items[rank])) w.items[rank] = [1, dayNumber(now) + 1];
  if (passed) {
    const [from, to] = packRange(pack);
    for (let r = from; r <= to; r++) if (!w.items[r]) w.items[r] = [KNOWN, 0];
    w.packsDone = { ...w.packsDone, [pack]: { date: dateKey(now), score: Math.round((right / total) * 100) } };
  }
  return { passed, right, total };
}

// ---- Usage practice ----

export interface UsageItem {
  rank: number;
  /** fix: correct the [marked part]. choose: fill the gap []; the first answer is the right option. */
  kind: 'fix' | 'choose';
  text: string;
  answers: string[];
  why: string;
  arabic: string;
}

export const usageId = (u: UsageItem) => `${u.kind}-${u.rank}`;

/** Usage items for today: ones due again first, then new ones about words the learner has met. */
export function usageNext(items: UsageItem[], w: WordsData, limit = USAGE_SIZE, now = Date.now()): UsageItem[] {
  const today = dayNumber(now);
  const state = (u: UsageItem) => w.usage?.[usageId(u)];
  const due = items.filter((u) => {
    const s = state(u);
    return s && s[0] < LEARNED_BOX && s[1] <= today;
  });
  const fresh = items.filter((u) => !state(u) && w.items[u.rank]);
  return [...due, ...fresh].slice(0, limit);
}

export function recordUsage(w: WordsData, u: UsageItem, right: boolean, now = Date.now()): void {
  w.usage = { ...w.usage, [usageId(u)]: gradeWord(w.usage?.[usageId(u)], right, now) };
}

const tidy = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.,!?;:"\u201c\u201d]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Splits an item's sentence around its marked part. */
export function usageParts(u: UsageItem): { before: string; marked: string; after: string } {
  const m = u.text.match(/^(.*)\[([^\]]*)\](.*)$/);
  return m ? { before: m[1], marked: m[2], after: m[3] } : { before: u.text, marked: '', after: '' };
}

/** Accepts the corrected part alone or the whole corrected sentence. */
export function checkUsage(u: UsageItem, typed: string): boolean {
  const { before, after } = usageParts(u);
  const t = tidy(typed);
  return u.answers.some((a) => t === tidy(a) || t === tidy(before + a + after));
}

/** The options of a "choose" item in an order that does not give the answer away. */
export function usageOptions(u: UsageItem): string[] {
  const k = u.rank % u.answers.length;
  return [...u.answers.slice(k), ...u.answers.slice(0, k)];
}

// ---- The one Continue button ----

export type Step =
  | { kind: 'learn'; reviews: number; fresh: number; pack?: number }
  | { kind: 'usage'; count: number }
  | { kind: 'test'; pack: number }
  | { kind: 'done' };

/** Reviews and today's new words first, then usage practice once a day, then the pack test. */
export function nextStep(w: WordsData, available: Set<number>, usage: UsageItem[], now = Date.now()): Step {
  const s = buildSession(w, available, {}, now);
  const pack = currentPack(w);
  const learn: Step = { kind: 'learn', reviews: s.reviews.length, fresh: s.fresh.length, pack };
  const underGoal = learnedToday(w, now) < w.daily;
  if (s.reviews.length || (underGoal && s.fresh.length)) return learn;
  const u = usageNext(usage, w, USAGE_SIZE, now);
  if (u.length >= USAGE_MIN && w.usageDay !== dateKey(now)) return { kind: 'usage', count: u.length };
  if (s.fresh.length) return learn;
  if (pack && available.has(pack)) return { kind: 'test', pack };
  return { kind: 'done' };
}

// ---- The gap in the text ----

export type Piece = { text: string; hidden?: boolean };

/**
 * The card's text with the word to type taken out. Hand-written cards show the whole paragraph, with
 * later uses of the word hidden until it is answered; other cards show one sentence.
 */
export function gapText(card: WordCard): { before: string; answer: string; after: Piece[]; full: string } {
  const sentence = sentencesOf(card.paragraph).find((s) => s.includes('**')) ?? card.paragraph;
  const parts = (card.source === 'open' ? sentence : card.paragraph).split('**');
  if (parts.length < 3) return { before: '', answer: card.word, after: [], full: card.word };
  return {
    before: parts[0],
    answer: parts[1],
    after: parts.slice(2).map((text, k) => (k % 2 ? { text, hidden: true } : { text })),
    full: parts.join(''),
  };
}
