import { useEffect, useMemo, useRef, useState } from 'react';
import { availablePacks, loadPack } from '../../content/wordPacks.ts';
import { wordAccuracy } from '../../engine/text.ts';
import { currentPack, learnedToday, packDone, packOpen } from '../../engine/wordPath.ts';
import {
  checkWritten,
  dayNumber,
  emptyWords,
  gapSentence,
  keySentence,
  KNOWN,
  packRange,
  PACKS,
  PACK_SIZE,
  plainText,
  seenInPack,
  spelled,
  wordCounts,
  type WordCard,
  type WordsData,
  type WriteResult,
} from '../../engine/words.ts';
import { go, href } from '../../lib/router.ts';
import { useApp } from '../../lib/store.tsx';
import { Icon } from '../components/Icon.tsx';
import { MicControl, ScoreChips, useListen, useSpeak, WordScores } from '../components/speaking.tsx';
import type { Assessment } from '../../speech/index.ts';
import type { WordSentence } from '../../../shared/kaust.ts';
import { aiTask } from '../../lib/api.ts';
import { applyFix } from '../../engine/wordStats.ts';
import { ContinueButton, packName } from './WordSession.tsx';

export function useWords(): [WordsData, (fn: (w: WordsData) => void) => void] {
  const { user, update } = useApp();
  return [user.words ?? emptyWords(), (fn) => update((u) => fn((u.words ??= emptyWords())))];
}

export function usePacks(): Set<number> | null {
  const [p, setP] = useState<Set<number> | null>(null);
  useEffect(() => {
    availablePacks().then(setP);
  }, []);
  return p;
}

/** The current pack, one Continue button, and everything else folded away. */
export function WordsHome() {
  const [w, set] = useWords();
  const packs = usePacks();
  const counts = wordCounts(w.items);
  const pack = currentPack(w);
  const finished = Array.from({ length: PACKS }, (_, k) => k + 1).filter((p) => packDone(w, p)).length;
  const today = learnedToday(w);
  const inPack = pack ? seenInPack(w.items, pack) : PACK_SIZE;
  return (
    <div className="stack">
      <h1>5,000 most used words</h1>
      <div className="card stack">
        <div className="spread">
          <h2 style={{ margin: 0 }}>{pack ? `Words ${packName(pack)}` : 'All packs finished'}</h2>
          <span className="small muted">
            Today: {today} of {w.daily} new
          </span>
        </div>
        {pack && (
          <div>
            <div className="bar">
              <span style={{ width: `${(inPack / PACK_SIZE) * 100}%` }} />
            </div>
            <div className="small muted" style={{ marginTop: 6 }}>
              {inPack} of {PACK_SIZE} words studied, then a short test opens the next 100
            </div>
          </div>
        )}
        <ContinueButton />
        {pack && inPack < PACK_SIZE && (
          <a className="small" href={href(`/words/test/${pack}`)}>
            Already know these words? Take the test and skip ahead
          </a>
        )}
      </div>
      <details className="card fold">
        <summary>All packs ({finished} of {PACKS} finished)</summary>
        <p className="small muted">
          {counts.known} known · {counts.learning} in review · {counts.learned} learned
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 8 }}>
          {Array.from({ length: PACKS }, (_, k) => k + 1).map((p) => {
            const done = packDone(w, p);
            const open = packOpen(w, p);
            return (
              <a key={p} className="soft small" href={href(`/words/pack/${p}`)} style={{ textDecoration: 'none', color: 'inherit', padding: 8, opacity: open ? 1 : 0.6, outline: p === pack ? '2px solid var(--brand)' : undefined }}>
                <b>{packName(p)}</b>
                <div className={done ? '' : 'muted'} style={done ? { color: 'var(--good)' } : undefined}>
                  {done ? '✓ finished' : open ? `${seenInPack(w.items, p)}/100` : <Icon name="lock" size={12} />}
                </div>
              </a>
            );
          })}
        </div>
      </details>
      <details className="card fold">
        <summary>More practice</summary>
        <div className="row" style={{ marginTop: 12 }}>
          <a className="btn small" href={href('/words/usage')}>
            <Icon name="check" size={14} /> Using words correctly
          </a>
          <a className="btn small" href={href('/words/scan')}>
            <Icon name="bolt" size={14} /> Quick scan: mark words you know
          </a>
          <a className="btn small" href={href('/words/listen')}>
            <Icon name="ear" size={14} /> Hear it, then write it
          </a>
          <a className="btn small" href={href('/words/stats')}>
            <Icon name="chart" size={14} /> Your words and hardest words
          </a>
        </div>
      </details>
      <details className="card fold">
        <summary>Settings</summary>
        <div className="stack small" style={{ marginTop: 12 }}>
          <label className="row">
            <span>New words a day</span>
            <select value={w.daily} onChange={(e) => set((x) => (x.daily = Number(e.target.value)))} style={{ width: 'auto' }}>
              {[10, 20, 30, 40, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="row">
            <input type="checkbox" checked={!w.quiet} onChange={(e) => set((x) => (x.quiet = !e.target.checked))} />
            <span>Read the sentence aloud after each answer</span>
          </label>
          <label className="row">
            <input type="checkbox" checked={w.tutorWords !== false} onChange={(e) => set((x) => (x.tutorWords = e.target.checked))} />
            <span>The AI tutor uses my new words in conversations (words I use count as reviewed)</span>
          </label>
        </div>
      </details>
      {packs && packs.size < PACKS && <div className="small muted">Some word packs could not be loaded. Check your connection.</div>}
    </div>
  );
}

/** One pack: every word with its status; tap to open the card. */
export function WordPack({ pack }: { pack: number }) {
  const [w, set] = useWords();
  const [cards, setCards] = useState<WordCard[] | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadPack(pack)
      .then(setCards)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [pack]);
  const [from, to] = packRange(pack);
  const left = cards ? cards.filter((c) => !w.items[c.rank]).length : 0;
  const open = packOpen(w, pack);
  const status = (r: number) => {
    const s = w.items[r];
    if (!s) return null;
    return s[0] === KNOWN ? 'known' : s[0] >= 6 ? 'learned' : 'review';
  };
  return (
    <div className="stack">
      <a className="small" href={href('/words')}>
        ← All words
      </a>
      <h1>
        Words {from}-{to}
      </h1>
      {error && <div className="banner error">{error}</div>}
      {cards && (
        <>
          {!open && <div className="banner">Finish the earlier packs first, or pass this pack's test if you already know the words.</div>}
          <div className="row">
            {open && left > 0 && (
              <button className="btn primary" onClick={() => go(`/words/learn?pack=${pack}`)}>
                <Icon name="book" size={16} /> Study new words ({left} left)
              </button>
            )}
            <button className={`btn ${open && left > 0 ? '' : 'primary'}`} onClick={() => go(`/words/test/${pack}`)}>
              <Icon name="check" size={16} /> {packDone(w, pack) ? 'Take the test again' : 'Take the test'}
            </button>
          </div>
          <div className="card">
            {cards.map((c) => (
              <div key={c.rank} style={{ borderBottom: '1px solid var(--line)' }}>
                <button className="list-item" style={{ marginTop: 0, width: '100%', border: 'none', background: 'none', textAlign: 'left' }} onClick={() => setShown(shown === c.rank ? null : c.rank)}>
                  <span className="small faint" style={{ width: 36 }}>
                    {c.rank}
                  </span>
                  <b className="grow">{c.word}</b>
                  <span dir="rtl" lang="ar" className="small muted">
                    {c.arabic}
                  </span>
                  {status(c.rank) && <span className={`chip ${status(c.rank) === 'review' ? 'brand' : 'good'}`}>{status(c.rank)}</span>}
                </button>
                {shown === c.rank && (
                  <div style={{ padding: '4px 4px 12px' }}>
                    <CardBody card={c} />
                    {!w.items[c.rank] && (
                      <button className="btn small" onClick={() => set((x) => (x.items[c.rank] = [KNOWN, 0]))} style={{ marginTop: 8 }}>
                        I know this
                      </button>
                    )}
                    {status(c.rank) && status(c.rank) !== 'review' && (
                      <button className="btn small" onClick={() => set((x) => (x.items[c.rank] = [1, dayNumber()]))} style={{ marginTop: 8 }}>
                        Study this again
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Paragraph({ text }: { text: string }) {
  const parts = text.split('**');
  return (
    <p style={{ margin: 0, lineHeight: 1.8, fontSize: '1.08rem' }}>
      {parts.map((p, k) =>
        k % 2 ? (
          <b key={k} style={{ color: 'var(--brand)' }}>
            {p}
          </b>
        ) : (
          <span key={k}>{p}</span>
        ),
      )}
    </p>
  );
}

function SayIt({ reference, label }: { reference: string; label: string }) {
  const mic = useListen();
  const [a, setA] = useState<Assessment | null>(null);
  const listening = mic.state === 'listening';
  async function say() {
    setA(null);
    const seconds = Math.min(12, 3 + reference.split(/\s+/).length * 0.7);
    setA(await mic.listen({ reference, maxSeconds: seconds, endSilenceMs: 1200, noSpeechMs: seconds * 1000 }));
  }
  return (
    <div className="stack" style={{ gap: 6 }}>
      <button className="btn small" onClick={say} disabled={listening} style={{ alignSelf: 'flex-start' }}>
        <Icon name="mic" size={14} /> {listening ? 'Listening…' : label}
      </button>
      {listening && (
        <>
          <div className="partial">{mic.partial}</div>
          {!mic.canListen && <MicControl {...mic} onStart={() => {}} onStop={mic.stop} onTyped={mic.submitTyped} canListen={false} />}
        </>
      )}
      {mic.error && <div className="banner error">{mic.error}</div>}
      {a && (
        <div className="soft stack" style={{ gap: 6 }}>
          <WordScores a={a} />
          {a.engine === 'typed' ? <span className="small muted">{Math.round(wordAccuracy(reference, a.text) * 100)}% of the words</span> : <ScoreChips a={a} showFluency={false} />}
        </div>
      )}
    </div>
  );
}

/** The word in context, English meaning, Arabic meaning, other meanings, listening and speaking. */
/** Reads the word letter by letter and shows the letters while it does. */
export function SpellButton({ word }: { word: string }) {
  const { speak, speaking } = useSpeak();
  const [on, setOn] = useState(false);
  return (
    <>
      <button
        className="btn small"
        disabled={speaking}
        onClick={async () => {
          setOn(true);
          await speak(spelled(word), 0.75);
          setOn(false);
        }}
      >
        <Icon name="spark" size={14} /> Spell it
      </button>
      {on && (
        <span className="chip brand" style={{ letterSpacing: '0.35em', fontWeight: 700 }}>
          {word.toUpperCase()}
        </span>
      )}
    </>
  );
}

/**
 * Lingvist-style: the meaning in English and Arabic and a sentence with a gap; type the word.
 * A miss shows the answer, and it must be typed correctly once before moving on.
 */
function WriteWord({ card: raw, onDone, onKnown }: { card: WordCard; onDone: (firstTry: boolean) => void; onKnown?: () => void }) {
  const [w] = useWords();
  const card = applyFix(raw, w.fixes);
  const gap = useMemo(() => gapSentence(card), [card]);
  const [typed, setTyped] = useState('');
  const [hint, setHint] = useState(1);
  const [result, setResult] = useState<WriteResult | null>(null);
  const [missed, setMissed] = useState(false);
  const [mustRetype, setMustRetype] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => input.current?.focus(), [mustRetype]);
  const shown = gap.answer.slice(0, Math.min(hint, gap.answer.length));
  function check() {
    if (!typed.trim()) return;
    const r = checkWritten(typed, gap.answer, card.word);
    setResult(r);
    const ok = r === 'right' || r === 'base';
    if (ok) {
      // Using a hint, or a miss earlier, means it was not right on the first try.
      setTimeout(() => onDone(!missed && hint <= 1 && !mustRetype), 700);
      return;
    }
    setMissed(true);
    if (r === 'wrong' || r === 'almost') {
      setMustRetype(true);
      setTyped('');
    }
  }
  function giveUp() {
    setMissed(true);
    setMustRetype(true);
    setResult('wrong');
    setTyped('');
  }
  const ok = result === 'right' || result === 'base';
  return (
    <div className="stack">
      <div className="small muted">Write the word</div>
      <div style={{ fontSize: '1.15rem' }}>{card.english}</div>
      {card.arabic && (
        <div dir="rtl" lang="ar" style={{ textAlign: 'right', fontSize: '1.3rem', fontWeight: 700 }}>
          {card.arabic}
        </div>
      )}
      <p style={{ margin: 0, lineHeight: 2, fontSize: '1.1rem' }}>
        {gap.before}
        <span
          style={{
            display: 'inline-block',
            minWidth: `${Math.max(3, gap.answer.length) * 0.65 + 0.6}em`,
            borderBottom: `2px solid ${ok ? 'var(--good)' : mustRetype ? 'var(--bad)' : 'var(--brand)'}`,
            fontWeight: 700,
            color: ok ? 'var(--good)' : undefined,
          }}
        >
          {ok ? gap.answer : mustRetype ? <span style={{ color: 'var(--bad)' }}>{gap.answer}</span> : shown + '…'}
        </span>
        {gap.after}
      </p>
      {!ok && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <input
            ref={input}
            value={typed}
            onChange={(e) => (setTyped(e.target.value), setResult(null))}
            placeholder={mustRetype ? 'Type it correctly once' : 'Type the word'}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            style={{ flex: 1, minWidth: 160, fontSize: '1.1rem' }}
            aria-label="Your answer"
          />
          <button className="btn primary" type="submit" disabled={!typed.trim()}>
            Check
          </button>
        </form>
      )}
      {result === 'almost' && <div className="banner">Almost: check the spelling. It is “{gap.answer}”.</div>}
      {result === 'wrong' && <div className="banner error">The word is “{gap.answer}”. Type it once to remember the spelling.</div>}
      {result === 'base' && <div className="banner info">Right word. In this sentence it is “{gap.answer}”.</div>}
      {result === 'right' && <div className="banner info">Correct!</div>}
      {!ok && (
        <div className="row">
          {!mustRetype && hint < gap.answer.length && (
            <button className="btn small ghost" onClick={() => setHint((h) => h + 1)}>
              Hint
            </button>
          )}
          {!mustRetype && (
            <button className="btn small ghost" onClick={giveUp}>
              Show me
            </button>
          )}
          {onKnown && !missed && hint <= 1 && (
            <button className="btn small ghost" onClick={onKnown}>
              <Icon name="check" size={14} /> I know this
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function CardBody({ card: raw }: { card: WordCard }) {
  const [w, set] = useWords();
  const card = applyFix(raw, w.fixes);
  const [fixing, setFixing] = useState(false);
  const { speak, speaking, stop } = useSpeak();
  const sentence = useMemo(() => keySentence(card.paragraph), [card]);
  useEffect(() => stop, [stop]);
  return (
    <div className="stack">
      <div className="row">
        <span style={{ fontSize: '1.9rem', fontWeight: 800 }}>{card.word}</span>
        <span className="chip">{card.pos}</span>
        {card.academic && <span className="chip brand">Academic</span>}
        <button className="btn small" aria-label={`Hear ${card.word}`} onClick={() => speak(card.word, 0.85)}>
          <Icon name="volume" size={14} />
        </button>
        <SpellButton word={card.word} />
      </div>
      <div className="soft stack">
        <Paragraph text={card.paragraph} />
        <div className="row">
          <button className="btn small" onClick={() => (speaking ? stop() : speak(plainText(card.paragraph), 1))}>
            <Icon name="volume" size={14} /> {speaking ? 'Stop' : 'Listen'}
          </button>
          <button className="btn small ghost" onClick={() => speak(plainText(card.paragraph), 0.75)} disabled={speaking}>
            <Icon name="slow" size={14} /> Slower
          </button>
        </div>
      </div>
      <div>
        <div className="section-title">English</div>
        {card.english}
      </div>
      {card.arabic && (
        <div dir="rtl" lang="ar" style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700 }}>{card.arabic}</div>
          {card.arabicDesc && <div style={{ lineHeight: 1.8 }}>{card.arabicDesc}</div>}
        </div>
      )}
      {card.other.length > 0 && (
        <div className="small stack" style={{ gap: 6 }}>
          <div className="section-title">Other meanings</div>
          {card.other.map((o) => (
            <div key={o.meaning} className="spread" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span>
                {o.meaning}
                <div className="muted">{o.example}</div>
              </span>
              <span dir="rtl" lang="ar" style={{ whiteSpace: 'nowrap' }}>
                {o.arabic}
              </span>
            </div>
          ))}
        </div>
      )}
      {(card.family?.length || card.partners?.length) && (
        <div className="small stack" style={{ gap: 6 }}>
          {card.partners?.length ? (
            <div>
              <div className="section-title">Often used with</div>
              <div className="row" style={{ gap: 6 }}>
                {card.partners.map((p) => (
                  <span key={p} className="chip brand">
                    {p}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {card.family?.length ? (
            <div>
              <div className="section-title">Word family</div>
              <div className="row" style={{ gap: 6 }}>
                {card.family.map((f) => (
                  <span key={f} className="chip">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <SayIt key={`w-${card.rank}`} reference={card.word} label="Say the word" />
        <SayIt key={`s-${card.rank}`} reference={sentence} label="Say the sentence" />
      </div>
      <UseInSentence key={`u-${card.rank}`} card={card} />
      <div>
        <button className="btn small ghost" onClick={() => setFixing(!fixing)}>
          {w.fixes?.[card.rank] ? 'Edit your fix' : 'Fix this card'}
        </button>
        {fixing && (
          <FixForm
            card={card}
            fixed={Boolean(w.fixes?.[card.rank])}
            onSave={(f) => {
              set((x) => (x.fixes = { ...x.fixes, [card.rank]: f }));
              setFixing(false);
            }}
            onReset={() => {
              set((x) => {
                const { [card.rank]: _gone, ...rest } = x.fixes ?? {};
                x.fixes = rest;
              });
              setFixing(false);
            }}
          />
        )}
      </div>
      {card.source === 'open' && (
        <div className="small faint">
          Example sentences from{' '}
          <a href="https://tatoeba.org" target="_blank" rel="noreferrer">
            Tatoeba
          </a>{' '}
          (CC BY 2.0 FR); meanings and Arabic from{' '}
          <a href="https://en.wiktionary.org" target="_blank" rel="noreferrer">
            Wiktionary
          </a>{' '}
          (CC BY-SA).
        </div>
      )}
    </div>
  );
}

/** Your own correction of a card's meaning or Arabic; it replaces the card's text everywhere. */
function FixForm({ card, fixed, onSave, onReset }: { card: WordCard; fixed: boolean; onSave: (f: { english: string; arabic: string; arabicDesc: string }) => void; onReset: () => void }) {
  const [english, setEnglish] = useState(card.english);
  const [arabic, setArabic] = useState(card.arabic);
  const [arabicDesc, setArabicDesc] = useState(card.arabicDesc);
  return (
    <div className="soft stack" style={{ marginTop: 8 }}>
      <label className="field">
        <span>English meaning</span>
        <input value={english} onChange={(e) => setEnglish(e.target.value)} />
      </label>
      <label className="field">
        <span>Arabic</span>
        <input dir="rtl" lang="ar" value={arabic} onChange={(e) => setArabic(e.target.value)} />
      </label>
      <label className="field">
        <span>Arabic description</span>
        <input dir="rtl" lang="ar" value={arabicDesc} onChange={(e) => setArabicDesc(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn small primary" disabled={!english.trim() || !arabic.trim()} onClick={() => onSave({ english: english.trim(), arabic: arabic.trim(), arabicDesc: arabicDesc.trim() })}>
          Save my fix
        </button>
        {fixed && (
          <button className="btn small ghost" onClick={onReset}>
            Go back to the original
          </button>
        )}
      </div>
      <div className="small faint">Saved to your account; it only changes the card for you.</div>
    </div>
  );
}

/** Write or say your own sentence with the word; the AI says whether it is used correctly. */
function UseInSentence({ card }: { card: WordCard }) {
  const mic = useListen();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [fb, setFb] = useState<WordSentence | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function check() {
    setBusy(true);
    setError(null);
    try {
      setFb(await aiTask('wordSentence', { word: card.word, meaning: card.english, sentence: text.trim() }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function say() {
    const a = await mic.listen({ maxSeconds: 15, endSilenceMs: 2500, noSpeechMs: 8000 });
    if (a?.text) setText(a.text);
  }
  if (!open) {
    return (
      <button className="btn small" onClick={() => setOpen(true)} style={{ alignSelf: 'flex-start' }}>
        <Icon name="chat" size={14} /> Use it in a sentence
      </button>
    );
  }
  return (
    <div className="soft stack">
      <div className="small muted">Write or say your own sentence with “{card.word}”.</div>
      <div className="row">
        <input value={text} onChange={(e) => (setText(e.target.value), setFb(null))} placeholder={`A sentence with ${card.word}…`} style={{ flex: 1, minWidth: 180 }} />
        <button className="btn small" onClick={say} disabled={mic.state !== 'idle'} aria-label="Say it">
          <Icon name="mic" size={14} />
        </button>
        <button className="btn small primary" onClick={check} disabled={busy || text.trim().split(/\s+/).length < 3}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
      {mic.state === 'listening' && (
        <>
          <div className="partial">{mic.partial}</div>
          {!mic.canListen && <MicControl {...mic} onStart={() => {}} onStop={mic.stop} onTyped={mic.submitTyped} canListen={false} />}
        </>
      )}
      {error && <div className="banner error">{error}</div>}
      {fb && (
        <div className="stack fade-in small" style={{ gap: 6 }}>
          <div className="row">
            <span className={`chip ${fb.correct ? 'good' : 'bad'}`}>{fb.correct ? 'Correct use' : 'Not quite'}</span>
            {fb.correct && !fb.natural && <span className="chip ok">Could sound more natural</span>}
          </div>
          <div>{fb.feedback}</div>
          {fb.better && fb.better !== text.trim() && (
            <div>
              <b>Better:</b> {fb.better}
            </div>
          )}
          {fb.arabic && (
            <div dir="rtl" lang="ar" style={{ textAlign: 'right' }}>
              {fb.arabic}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Reviews by writing each word; right on the first try counts as known for spacing. */
export function WriteReview({ cards, onDone, title = 'Word review' }: { cards: WordCard[]; onDone: (first: Map<number, boolean>) => void; title?: string }) {
  const [i, setI] = useState(0);
  const [answered, setAnswered] = useState(false);
  const first = useRef(new Map<number, boolean>());
  const card = cards[i];
  function next() {
    if (i + 1 >= cards.length) return onDone(first.current);
    setAnswered(false);
    setI(i + 1);
    window.scrollTo(0, 0);
  }
  return (
    <div className="stack">
      <h1>{title}</h1>
      <div className="small muted">
        {i + 1} of {cards.length}
      </div>
      <div className="bar">
        <span style={{ width: `${(i / cards.length) * 100}%` }} />
      </div>
      <div className="card fade-in" key={card.rank}>
        {!answered ? (
          <WriteWord
            card={card}
            onDone={(ok) => {
              first.current.set(card.rank, ok);
              setAnswered(true);
            }}
          />
        ) : (
          <CardBody card={card} />
        )}
        {answered && (
          <button className="btn primary" onClick={next} style={{ marginTop: 16 }} autoFocus>
            {i + 1 < cards.length ? 'Next' : 'Finish'} <Icon name="next" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
