import { describe, expect, it } from 'vitest';
import list from '../public/words/list.json';
import usageJson from '../public/words/usage.json';
import {
  buildSession,
  checkUsage,
  currentPack,
  finishTest,
  gapText,
  mixed,
  nextStep,
  packDone,
  packOpen,
  recordAnswer,
  recordUsage,
  requeue,
  testRanks,
  usageNext,
  usageOptions,
  usageParts,
  type UsageItem,
} from '../src/engine/wordPath.ts';
import { checkWritten, dayNumber, emptyWords, gapSentence, keySentence, KNOWN, sentencesOf, type WordCard, type WordsData } from '../src/engine/words.ts';

const now = Date.parse('2026-12-23T12:00:00');
const day = dayNumber(now);
const all = new Set(Array.from({ length: 50 }, (_, k) => k + 1));
const usage = usageJson as UsageItem[];
const files = import.meta.glob<WordCard[]>('../public/words/pack-*.json', { eager: true, import: 'default' });
const pack = (n: number): WordCard[] => files[`../public/words/pack-${String(n).padStart(2, '0')}.json`].map((c, i) => ({ ...c, rank: (n - 1) * 100 + i + 1 }));
const fill = (w: WordsData, from: number, to: number, box: number, due = 0) => {
  for (let r = from; r <= to; r++) w.items[r] = [box, due];
  return w;
};

describe('hand-written cards for words 1-1,800', () => {
  const cards = Array.from({ length: 18 }, (_, k) => pack(k + 1)).flat();
  it('follow the list and are complete', () => {
    expect(cards.map((c) => c.word)).toEqual((list as string[]).slice(0, 1800));
    for (const c of cards) {
      expect(c.source, c.word).toBeUndefined();
      expect(c.arabic, c.word).toMatch(/[\u0600-\u06FF]/);
      expect(c.arabicDesc, c.word).toMatch(/[\u0600-\u06FF]/);
      expect(c.paragraph.split('**').length % 2, c.word).toBe(1);
    }
  });
  it('have a gap whose answer is accepted, and say the word in a whole sentence', () => {
    for (const c of cards) {
      const g = gapText(c);
      expect(g.answer.length, c.word).toBeGreaterThan(0);
      expect(checkWritten(g.answer, g.answer, c.word)).toBe('right');
      expect(keySentence(c.paragraph).split(' ').length, c.word).toBeGreaterThan(1);
    }
  });
});

describe('sentences', () => {
  it('does not stop at Mr. or Dr.', () => {
    expect(sentencesOf('**Mr**. Hassan teaches us. He is kind.')).toEqual(['**Mr**. Hassan teaches us.', 'He is kind.']);
    expect(sentencesOf('It says "Closed." We left.')).toEqual(['It says "Closed."', 'We left.']);
    const mr = pack(2).find((c) => c.word === 'mr')!;
    expect(gapSentence(mr).after).toContain('Hassan');
  });
});

describe('path', () => {
  it('stays on the first unfinished pack and opens the next one', () => {
    const w = emptyWords();
    expect(currentPack(w)).toBe(1);
    expect(packOpen(w, 1)).toBe(true);
    expect(packOpen(w, 2)).toBe(false);
    fill(w, 1, 79, KNOWN);
    expect(packDone(w, 1)).toBe(false);
    fill(w, 80, 80, 6);
    expect(packDone(w, 1)).toBe(true);
    expect(currentPack(w)).toBe(2);
  });
  it('keeps packs open that were already started', () => {
    const w = fill(emptyWords(), 501, 503, 1, day);
    expect(packOpen(w, 6)).toBe(true);
    expect(currentPack(w)).toBe(1);
  });
  it('builds a session of due reviews and new words from the current pack only', () => {
    const w = fill(emptyWords(), 1, 95, 1, day);
    const s = buildSession(w, all, {}, now);
    expect(s.reviews).toHaveLength(15);
    expect(s.fresh).toEqual([96, 97, 98, 99, 100]);
    expect(buildSession(w, all, { reviewOnly: true }, now).reviews).toHaveLength(30);
    expect(buildSession(w, all, { pack: 5 }, now).fresh).toEqual([]);
  });
  it('mixes reviews and new words without losing any', () => {
    const m = mixed({ reviews: [1, 2, 3, 4], fresh: [10, 11] });
    expect(m).toEqual([1, 2, 10, 3, 4, 11].sort((a, b) => m.indexOf(a) - m.indexOf(b)));
    expect(m[0]).toBe(1);
    expect(mixed({ reviews: [], fresh: [5, 6] })).toEqual([5, 6]);
    expect(mixed({ reviews: [], fresh: [] })).toEqual([]);
    expect(requeue([1, 2, 3, 4, 5], 9)).toEqual([1, 2, 3, 4, 9, 5]);
    expect(requeue([], 9)).toEqual([9]);
  });
  it('saves answers at once', () => {
    const w = emptyWords();
    recordAnswer(w, 1, true, now);
    recordAnswer(w, 2, false, now);
    expect(w.items[1]).toEqual([2, day + 3]);
    expect(w.items[2]).toEqual([1, day + 1]);
    expect(w.today).toEqual({ date: '2026-12-23', n: 2 });
    expect(w.misses).toBeUndefined();
    recordAnswer(w, 2, false, now);
    expect(w.misses).toEqual({ 2: 1 });
    expect(w.today.n).toBe(2);
  });
});

describe('pack test', () => {
  it('samples 25 different words from the pack', () => {
    const r = testRanks(3);
    expect(new Set(r).size).toBe(25);
    expect(r.every((x) => x >= 201 && x <= 300)).toBe(true);
  });
  it('finishes the pack at 80% and opens the next', () => {
    const w = emptyWords();
    const res = finishTest(w, 1, new Map(Array.from({ length: 25 }, (_, k) => [k + 1, k < 20] as const)), now);
    expect(res).toEqual({ passed: true, right: 20, total: 25 });
    expect(w.packsDone?.[1].score).toBe(80);
    expect(w.items[25]).toEqual([1, day + 1]);
    expect(w.items[1]).toEqual([KNOWN, 0]);
    expect(w.items[90]).toEqual([KNOWN, 0]);
    expect(currentPack(w)).toBe(2);
  });
  it('leaves new words new when it is not passed', () => {
    const w = fill(emptyWords(), 21, 21, 3, day + 5);
    const res = finishTest(w, 1, new Map(Array.from({ length: 25 }, (_, k) => [k + 1, k < 19] as const)), now);
    expect(res.passed).toBe(false);
    expect(w.items[21]).toEqual([1, day + 1]);
    expect(Object.keys(w.items)).toEqual(['21']);
    expect(currentPack(w)).toBe(1);
  });
});

describe('usage practice', () => {
  it('accepts every listed answer and refuses the mistake', () => {
    expect(usage.length).toBeGreaterThan(400);
    for (const u of usage) {
      const p = usageParts(u);
      if (u.kind === 'fix') {
        expect(checkUsage(u, p.marked), u.text).toBe(false);
        for (const a of u.answers) {
          expect(checkUsage(u, a), a).toBe(true);
          expect(checkUsage(u, `${p.before}${a}${p.after}`), a).toBe(true);
        }
      } else expect([...usageOptions(u)].sort()).toEqual([...u.answers].sort());
    }
  });
  it('covers every pack with hand-written cards', () => {
    for (let p = 1; p <= 18; p++) expect(usage.filter((u) => Math.ceil(u.rank / 100) === p).length, `pack ${p}`).toBeGreaterThan(10);
  });
  it('asks only about words the learner has met, and brings misses back', () => {
    const w = emptyWords();
    expect(usageNext(usage, w, 10, now)).toEqual([]);
    fill(w, 1, 100, 1, day + 1);
    const first = usageNext(usage, w, 10, now);
    expect(first).toHaveLength(10);
    recordUsage(w, first[0], false, now);
    recordUsage(w, first[1], true, now);
    expect(usageNext(usage, w, 200, now)).not.toContain(first[0]);
    expect(usageNext(usage, w, 1, now + 86_400_000)).toEqual([first[0]]);
  });
});

describe('the Continue button', () => {
  it('goes reviews and new words, usage, then the test', () => {
    const w = emptyWords();
    expect(nextStep(w, all, usage, now)).toEqual({ kind: 'learn', reviews: 0, fresh: 10, pack: 1 });
    fill(w, 1, 20, 1, day + 1);
    w.today = { date: '2026-12-23', n: 20 };
    expect(nextStep(w, all, usage, now).kind).toBe('usage');
    w.usageDay = '2026-12-23';
    expect(nextStep(w, all, usage, now)).toMatchObject({ kind: 'learn', fresh: 10 });
    fill(w, 21, 100, 1, day + 1);
    expect(nextStep(w, all, usage, now)).toEqual({ kind: 'test', pack: 1 });
    w.items[4] = [1, day];
    expect(nextStep(w, all, usage, now)).toMatchObject({ kind: 'learn', reviews: 1, fresh: 0 });
  });
  it('is done when every pack is', () => {
    const w = emptyWords();
    fill(w, 1, 5000, KNOWN);
    w.usageDay = '2026-12-23';
    expect(nextStep(w, all, usage, now).kind).toBe('done');
  });
});
