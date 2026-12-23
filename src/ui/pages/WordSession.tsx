import { useEffect, useMemo, useRef, useState } from 'react';
import { availablePacks, loadCards, loadUsage } from '../../content/wordPacks.ts';
import { dateKey } from '../../engine/progress.ts';
import {
  buildSession,
  checkUsage,
  finishTest,
  gapText,
  mixed,
  nextStep,
  packDone,
  recordAnswer,
  recordUsage,
  requeue,
  TEST_PASS,
  TEST_SIZE,
  testRanks,
  usageNext,
  usageOptions,
  usageParts,
  type Step,
  type UsageItem,
} from '../../engine/wordPath.ts';
import { applyFix } from '../../engine/wordStats.ts';
import { checkWritten, keySentence, KNOWN, packRange, PACKS, type WordCard } from '../../engine/words.ts';
import { go, href } from '../../lib/router.ts';
import { useApp } from '../../lib/store.tsx';
import { Icon } from '../components/Icon.tsx';
import { useElapsed, useSpeak } from '../components/speaking.tsx';
import { CardBody, SpellButton, usePacks, useWords } from './Words.tsx';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const packName = (pack: number) => packRange(pack).map((n) => n.toLocaleString()).join('-');

export function useUsage(): UsageItem[] | null {
  const [u, setU] = useState<UsageItem[] | null>(null);
  useEffect(() => {
    loadUsage().then(setU);
  }, []);
  return u;
}

/** What the Continue button does next, in words. */
export function stepText(s: Step): string {
  if (s.kind === 'learn') {
    const parts = [s.reviews ? plural(s.reviews, 'review') : '', s.fresh ? plural(s.fresh, 'new word') : ''].filter(Boolean);
    return parts.join(' and ');
  }
  if (s.kind === 'usage') return `Use the words: ${plural(s.count, 'quick exercise')}`;
  if (s.kind === 'test') return `Test for words ${packName(s.pack)}`;
  return 'All 5,000 words are finished';
}

/** The one button that always knows the next step. `onLearn` restarts a session that is already open. */
export function ContinueButton({ onLearn }: { onLearn?: () => void }) {
  const [w] = useWords();
  const packs = usePacks();
  const usage = useUsage();
  if (!packs || !usage) {
    return (
      <button className="btn primary big" disabled>
        Loading…
      </button>
    );
  }
  const step = nextStep(w, packs, usage);
  function run() {
    if (step.kind === 'learn') onLearn ? onLearn() : go('/words/learn');
    else if (step.kind === 'usage') go('/words/usage');
    else if (step.kind === 'test') go(`/words/test/${step.pack}`);
  }
  return (
    <div style={{ display: 'grid', gap: 8, justifyItems: 'start' }}>
      <button className="btn primary big" onClick={run} disabled={step.kind === 'done'} autoFocus={Boolean(onLearn)}>
        Continue <Icon name="next" size={16} />
      </button>
      <span className="small muted">{stepText(step)}</span>
    </div>
  );
}

/**
 * One word: its text with a gap, the meaning in English and Arabic, and the answer typed straight
 * into the gap. A spelling slip gets one more try; after a miss the word must be typed once.
 */
function GapCard({ card: raw, isNew = false, test = false, onAnswer, onNext, onKnown }: { card: WordCard; isNew?: boolean; test?: boolean; onAnswer: (right: boolean) => void; onNext: () => void; onKnown?: () => void }) {
  const [w] = useWords();
  const { speak, speaking, stop } = useSpeak();
  const card = useMemo(() => applyFix(raw, w.fixes), [raw, w.fixes]);
  const gap = useMemo(() => gapText(card), [card]);
  const [typed, setTyped] = useState('');
  const [phase, setPhase] = useState<'ask' | 'retype' | 'done'>('ask');
  const [slip, setSlip] = useState(false);
  const [right, setRight] = useState(false);
  const [base, setBase] = useState(false);
  const [more, setMore] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => input.current?.focus(), [phase]);
  useEffect(() => stop, [stop]);

  function done(ok: boolean) {
    setRight(ok);
    setPhase('done');
    if (!w.quiet) speak(keySentence(card.paragraph), 1);
  }
  function miss() {
    onAnswer(false);
    setTyped('');
    if (test) done(false);
    else setPhase('retype');
  }
  function submit() {
    if (!typed.trim()) return;
    const r = checkWritten(typed, gap.answer, card.word);
    const ok = r === 'right' || r === 'base';
    if (phase === 'retype') {
      if (ok) done(false);
      else setTyped('');
      return;
    }
    if (ok) {
      setBase(r === 'base');
      onAnswer(true);
      done(true);
    } else if (r === 'almost' && !slip) setSlip(true);
    else miss();
  }

  const letter = gap.answer.length > 1 ? gap.answer[0] : '';
  const color = phase === 'done' ? (right ? 'var(--good)' : 'var(--bad)') : phase === 'retype' ? 'var(--bad)' : 'var(--brand)';
  return (
    <div className="stack fade-in">
      <div className="row small">
        {isNew && <span className="chip brand">New word</span>}
        <span className="muted">Word {card.rank.toLocaleString()}</span>
      </div>
      <div style={{ lineHeight: 2.1, fontSize: '1.2rem' }}>
        {gap.before}
        {phase === 'done' ? (
          <b style={{ color }}>{gap.answer}</b>
        ) : (
          <form
            style={{ display: 'inline' }}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              ref={input}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={phase === 'retype' ? gap.answer : letter && `${letter}…`}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-label="Type the missing word"
              className="gap-input"
              style={{ width: `${Math.max(4, gap.answer.length + 2)}ch`, borderBottomColor: color }}
            />
          </form>
        )}
        {gap.after.map((p, k) => (p.hidden ? phase === 'done' ? <b key={k}>{p.text}</b> : <span key={k}>____</span> : <span key={k}>{p.text}</span>))}
      </div>
      {!more && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div>
            {phase === 'done' && (
              <div>
                <b>{card.word}</b> <span className="small muted">{card.pos}</span>
              </div>
            )}
            {card.english}
          </div>
          {card.arabic && (
            <div dir="rtl" lang="ar" style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{card.arabic}</div>
              {phase === 'done' && card.arabicDesc && <div className="small">{card.arabicDesc}</div>}
            </div>
          )}
        </div>
      )}
      {phase === 'ask' && slip && <div className="banner">Almost. Check the spelling and try once more.</div>}
      {phase === 'retype' && <div className="banner error">The word is “{gap.answer}”. Type it once; you will see it again in a moment.</div>}
      {phase === 'done' && base && <div className="banner info">Right word. In this sentence it is “{gap.answer}”.</div>}
      {phase === 'done' && test && !right && <div className="banner error">The word is “{gap.answer}”.</div>}
      {phase === 'done' && more && <CardBody card={raw} />}
      <div className="row">
        {phase !== 'done' ? (
          <>
            <button className="btn primary" onClick={submit} disabled={!typed.trim()}>
              Check
            </button>
            {phase === 'ask' && (
              <button className="btn ghost" onClick={miss}>
                {test ? "I don't know" : 'Show me'}
              </button>
            )}
            {phase === 'ask' && onKnown && !slip && (
              <button className="btn ghost" onClick={onKnown}>
                <Icon name="check" size={14} /> I know this
              </button>
            )}
          </>
        ) : (
          <>
            <button className="btn primary" onClick={onNext} autoFocus>
              Next <Icon name="next" size={14} />
            </button>
            {!test && (
              <>
                <button className="btn small" onClick={() => speak(keySentence(card.paragraph), 0.9)} disabled={speaking} aria-label="Hear the sentence">
                  <Icon name="volume" size={14} />
                </button>
                {!more && <SpellButton word={gap.answer} />}
                <button className="btn small ghost" onClick={() => setMore(!more)}>
                  {more ? 'Less' : 'More about this word'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="spread small muted">
        <a href={href('/words')}>← Words</a>
        <span>{label}</span>
      </div>
      <div className="bar">
        <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}

function MissedList({ cards }: { cards: WordCard[] }) {
  if (!cards.length) return null;
  return (
    <div>
      <div className="section-title">To practice again</div>
      {cards.map((c) => (
        <div key={c.rank} className="spread small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
          <span>
            <b>{c.word}</b> <span className="muted">{c.english}</span>
          </span>
          <span dir="rtl" lang="ar" style={{ whiteSpace: 'nowrap' }}>
            {c.arabic}
          </span>
        </div>
      ))}
    </div>
  );
}

interface SessionProps {
  pack?: number;
  reviewOnly?: boolean;
}

/** A short session of reviews and new words. Each answer is saved at once, so leaving early loses nothing. */
export function WordsSession(props: SessionProps) {
  const [run, setRun] = useState(0);
  // A finished pack or review session goes on with the normal mix.
  return <SessionRun key={run} {...(run ? {} : props)} onAgain={() => setRun(run + 1)} />;
}

function SessionRun({ pack, reviewOnly, onAgain }: SessionProps & { onAgain: () => void }) {
  const app = useApp();
  const [w, set] = useWords();
  const elapsed = useElapsed();
  const start = useRef(w);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [total, setTotal] = useState<number | null>(null);
  const [queue, setQueue] = useState<WordCard[]>([]);
  const [turn, setTurn] = useState(0);
  const [first, setFirst] = useState<Map<number, boolean>>(new Map());
  const [known, setKnown] = useState(0);
  const [missed, setMissed] = useState<WordCard[]>([]);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastRight = useRef(true);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const s = buildSession(start.current, await availablePacks(), { pack, reviewOnly });
        const cards = await loadCards(mixed(s));
        if (!live) return;
        setFresh(new Set(s.fresh));
        setQueue(cards);
        setTotal(cards.length);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [pack, reviewOnly]);

  const card = queue[0];
  const finished = total != null && (ended || !card);
  const logged = useRef(false);
  useEffect(() => {
    if (!finished || logged.current || !first.size) return;
    logged.current = true;
    app.logAttempt({ at: Date.now(), kind: 'vocab', title: `Words: ${first.size} practiced`, seconds: elapsed(), scores: {}, detail: { words: first.size } });
  }, [finished]);

  function answer(right: boolean) {
    lastRight.current = right;
    if (first.has(card.rank)) return;
    setFirst(new Map(first).set(card.rank, right));
    if (!right) setMissed([...missed, card]);
    set((x) => void recordAnswer(x, card.rank, right));
  }
  function next() {
    const rest = queue.slice(1);
    setQueue(lastRight.current ? rest : requeue(rest, card));
    setTurn(turn + 1);
    window.scrollTo(0, 0);
  }
  function knowIt() {
    set((x) => void (x.items[card.rank] = [KNOWN, 0]));
    setKnown(known + 1);
    setQueue(queue.slice(1));
    setTurn(turn + 1);
  }

  if (error) return <div className="banner error">{error}</div>;
  if (total == null) return <div className="muted">Loading…</div>;
  if (finished) {
    const right = [...first.values()].filter(Boolean).length;
    const newOnes = [...first.keys()].filter((r) => fresh.has(r)).length;
    return (
      <div className="stack">
        <h1>{total ? 'Well done' : reviewOnly ? 'Nothing to review today' : 'No new words here'}</h1>
        <div className="card stack">
          {first.size > 0 && (
            <p style={{ margin: 0 }}>
              {right} of {plural(first.size, 'word')} right the first time. {newOnes ? `${plural(newOnes, 'new word')} added to your reviews. ` : ''}
              {known ? `${plural(known, 'word')} marked as known.` : ''}
            </p>
          )}
          <MissedList cards={missed} />
          <ContinueButton onLearn={onAgain} />
          <a className="small" href={href('/words')}>
            Back to words
          </a>
        </div>
      </div>
    );
  }
  const left = new Set(queue.map((c) => c.rank)).size;
  return (
    <div className="stack">
      <Progress done={total - left} total={total} label={`${total - left} of ${total}`} />
      <div className="card">
        <GapCard key={`${card.rank}-${turn}`} card={card} isNew={fresh.has(card.rank) && !first.has(card.rank)} onAnswer={answer} onNext={next} onKnown={fresh.has(card.rank) && !first.has(card.rank) ? knowIt : undefined} />
      </div>
      <div className="spread small">
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={!w.quiet} onChange={(e) => set((x) => void (x.quiet = !e.target.checked))} />
          <span className="muted">Read the sentence aloud</span>
        </label>
        {first.size > 0 && (
          <button className="btn small ghost" onClick={() => setEnded(true)}>
            Finish now
          </button>
        )}
      </div>
    </div>
  );
}

/** 25 words from a pack, typed. 80% finishes the pack; it can be taken at any time to skip ahead. */
export function PackTest({ pack }: { pack: number }) {
  const app = useApp();
  const [w, set] = useWords();
  const elapsed = useElapsed();
  const [cards, setCards] = useState<WordCard[] | null>(null);
  const [i, setI] = useState(0);
  const results = useRef(new Map<number, boolean>());
  const [end, setEnd] = useState<{ passed: boolean; right: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const need = Math.ceil(TEST_SIZE * TEST_PASS);

  function begin() {
    results.current = new Map();
    setEnd(null);
    setI(0);
    setError(null);
    loadCards(testRanks(pack))
      .then(setCards)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }
  function next() {
    window.scrollTo(0, 0);
    if (!cards || i + 1 < cards.length) return setI(i + 1);
    const all = [...results.current.values()];
    const right = all.filter(Boolean).length;
    set((x) => void finishTest(x, pack, results.current));
    app.logAttempt({ at: Date.now(), kind: 'vocab', title: `Test: words ${packName(pack)}`, seconds: elapsed(), scores: {}, detail: { words: all.length } });
    setEnd({ passed: right / all.length >= TEST_PASS, right, total: all.length });
  }

  if (!Number.isInteger(pack) || pack < 1 || pack > PACKS) return <div className="banner error">There is no such pack.</div>;
  if (end) {
    return (
      <div className="stack">
        <h1>{end.passed ? `Words ${packName(pack)} finished` : 'Not yet'}</h1>
        <div className="card stack">
          <div style={{ fontSize: '1.9rem', fontWeight: 800, color: end.passed ? 'var(--good)' : undefined }}>
            {end.right} / {end.total}
          </div>
          <p style={{ margin: 0 }}>
            {end.passed
              ? `${pack < PACKS ? `Words ${packName(pack + 1)} are open. ` : ''}The test asks ${TEST_SIZE} of the 100 words, so words you had not studied now count as known. If you find one you don't know, open it in the pack and choose “Study this again”.`
              : `You need ${need} of ${TEST_SIZE}. Practice the words below, then try again whenever you like; the test picks different words each time.`}
          </p>
          <MissedList cards={(cards ?? []).filter((c) => results.current.get(c.rank) === false)} />
          <ContinueButton />
          {!end.passed && (
            <button className="btn small" onClick={begin} style={{ alignSelf: 'flex-start' }}>
              Try the test again
            </button>
          )}
        </div>
      </div>
    );
  }
  if (!cards) {
    return (
      <div className="stack">
        <a className="small" href={href('/words')}>
          ← Words
        </a>
        <h1>Test: words {packName(pack)}</h1>
        {error && <div className="banner error">{error}</div>}
        <div className="card stack">
          <p style={{ margin: 0 }}>
            Type the missing word in {TEST_SIZE} sentences. {need} right finishes this pack{pack < PACKS ? ` and opens words ${packName(pack + 1)}` : ''}.
          </p>
          <p className="muted" style={{ margin: 0 }}>
            Already know these words? Take it now and skip ahead. If you don't pass, nothing is lost.
          </p>
          {packDone(w, pack) && <div className="banner info">You have already finished this pack.</div>}
          <button className="btn primary" onClick={begin} style={{ alignSelf: 'flex-start' }}>
            Start the test
          </button>
        </div>
      </div>
    );
  }
  const card = cards[i];
  return (
    <div className="stack">
      <Progress done={i} total={cards.length} label={`${i + 1} of ${cards.length}`} />
      <div className="card">
        <GapCard key={card.rank} card={card} test onAnswer={(ok) => void results.current.set(card.rank, ok)} onNext={next} />
      </div>
    </div>
  );
}

/** Fix the mistake, and choose the right word: short exercises on using the words you have met. */
export function UsagePractice() {
  const app = useApp();
  const [w, set] = useWords();
  const elapsed = useElapsed();
  const start = useRef(w);
  const [queue, setQueue] = useState<UsageItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [turn, setTurn] = useState(0);
  const first = useRef(new Map<UsageItem, boolean>());
  useEffect(() => {
    loadUsage().then((all) => {
      const items = usageNext(all, start.current);
      setQueue(items);
      setTotal(items.length);
    });
  }, []);
  if (!queue) return <div className="muted">Loading…</div>;
  const u = queue[0];
  if (!u) {
    const right = [...first.current.values()].filter(Boolean).length;
    return (
      <div className="stack">
        <h1>{total ? 'Practice done' : 'Nothing to practice yet'}</h1>
        <div className="card stack">
          <p style={{ margin: 0 }}>
            {total ? `${right} of ${total} right the first time. The ones you missed come back tomorrow.` : 'These exercises use the first 1,800 words, once you have met them. Learn a few more words first.'}
          </p>
          <ContinueButton />
        </div>
      </div>
    );
  }
  function answer(right: boolean) {
    if (first.current.has(u)) return;
    first.current.set(u, right);
    set((x) => recordUsage(x, u, right));
  }
  function next(right: boolean) {
    const rest = queue!.slice(1);
    const after = right ? rest : [...rest, u];
    if (!after.length) {
      set((x) => void (x.usageDay = dateKey()));
      app.logAttempt({ at: Date.now(), kind: 'vocab', title: `Using words: ${total} exercises`, seconds: elapsed(), scores: {}, detail: { words: total } });
    }
    setQueue(after);
    setTurn(turn + 1);
    window.scrollTo(0, 0);
  }
  const left = new Set(queue).size;
  return (
    <div className="stack">
      <Progress done={total - left} total={total} label={`${total - left} of ${total}`} />
      <div className="card">
        <UsageCard key={turn} item={u} onAnswer={answer} onNext={next} />
      </div>
    </div>
  );
}

function UsageCard({ item, onAnswer, onNext }: { item: UsageItem; onAnswer: (right: boolean) => void; onNext: (right: boolean) => void }) {
  const { before, marked, after } = usageParts(item);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [right, setRight] = useState<boolean | null>(null);
  const fix = item.kind === 'fix';
  const shown = right != null;
  const best = item.answers[0];
  function finish(ok: boolean) {
    setRight(ok);
    onAnswer(ok);
  }
  return (
    <div className="stack fade-in">
      <div className="section-title">{fix ? 'Fix the red part' : 'Choose the right word'}</div>
      <div style={{ fontSize: '1.2rem', lineHeight: 1.9 }}>
        {before}
        {shown ? (
          <>
            {fix && (
              <>
                <s style={{ color: 'var(--bad)' }}>{marked}</s>{' '}
              </>
            )}
            <b style={{ color: 'var(--good)' }}>{best}</b>
          </>
        ) : fix ? (
          <b style={{ color: 'var(--bad)', textDecoration: 'underline' }}>{marked}</b>
        ) : (
          '____'
        )}
        {after}
      </div>
      {!shown && fix && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) finish(checkUsage(item, typed));
          }}
        >
          <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Write only the red part, corrected" aria-label="Corrected words" autoFocus autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} style={{ flex: 1, minWidth: 180 }} />
          <button className="btn primary" type="submit" disabled={!typed.trim()}>
            Check
          </button>
          <button className="btn ghost" type="button" onClick={() => finish(false)}>
            Show me
          </button>
        </form>
      )}
      {!fix && (
        <div className="row">
          {usageOptions(item).map((o) => (
            <button
              key={o}
              className={`btn ${shown && o === best ? 'usage-right' : shown && o === picked ? 'usage-wrong' : ''}`}
              disabled={shown}
              onClick={() => {
                setPicked(o);
                finish(o === best);
              }}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      {shown && (
        <>
          <div className={`banner ${right ? 'info' : 'error'}`}>
            <b>{right ? 'Correct.' : fix && typed ? `Not “${typed.trim()}”.` : 'Not quite.'}</b> {item.why}
          </div>
          <div dir="rtl" lang="ar" style={{ textAlign: 'right' }}>
            {item.arabic}
          </div>
          {fix && item.answers.length > 1 && <div className="small muted">Also right: {item.answers.slice(1).join(' · ')}</div>}
          <button className="btn primary" onClick={() => onNext(right)} autoFocus style={{ alignSelf: 'flex-start' }}>
            Next <Icon name="next" size={14} />
          </button>
        </>
      )}
    </div>
  );
}
