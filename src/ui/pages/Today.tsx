import { useEffect, useState } from 'react';
import { soundById, SOUNDS } from '../../content/sounds.ts';
import { UNITS } from '../../content/units.ts';
import { promptOfTheDay } from '../../content/journal.ts';
import { idiomOfTheDay } from '../../content/idioms.ts';
import { CHECKUP_EVERY_DAYS } from '../../content/checkup.ts';
import { currentUnit, unitState } from '../../engine/path.ts';
import { minutesToday, streak } from '../../engine/progress.ts';
import { overallSpeaking, toeflBandOf } from '../../engine/scoring.ts';
import { examPlan } from '../../engine/exam.ts';
import { levelFromXp } from '../../engine/gamification.ts';
import { LEARNED_BOX, startOfDay } from '../../engine/srs.ts';
import { computeFocus, mondayKey } from '../../engine/focus.ts';
import { weakestSkill } from '../../engine/toeflSkill.ts';
import { kaustReminders } from '../../engine/kaust.ts';
import { buildSession, currentPack, learnedToday } from '../../engine/wordPath.ts';
import { dueRanks, emptyWords, packRange, PACK_SIZE, PACKS, seenInPack } from '../../engine/words.ts';
import { todayKey } from '../../engine/toeflExtras.ts';
import { todaysPlan } from '../toefl/Extras.tsx';
import { SpendingBanner } from '../components/Spending.tsx';
import { href } from '../../lib/router.ts';
import { useApp } from '../../lib/store.tsx';
import { SKILLS, type Attempt, type Checkup, type Mistake, type UnitPart, type VocabItem } from '../../lib/types.ts';
import { Icon } from '../components/Icon.tsx';
import { ScoreRing, SKILL_COLORS, SKILL_LABELS } from '../components/ScoreRing.tsx';

interface PlanItem {
  to: string;
  icon: string;
  title: string;
  desc: string;
  minutes: number;
  done: boolean;
  /** TOEFL items are ticked off by hand (shared with the TOEFL page). */
  toggle?: () => void;
}

/** With TOEFL practice on, the day aims at about this many minutes in total. */
const COMBINED_MINUTES = 60;
const ALL_PACKS = new Set(Array.from({ length: PACKS }, (_, k) => k + 1));

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Today() {
  const { user, repo, status, account, update } = useApp();
  const [due, setDue] = useState(0);
  const [today, setToday] = useState<Attempt[]>([]);
  const [vocabDue, setVocabDue] = useState(0);
  const [lastCheckup, setLastCheckup] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    repo.list<Mistake>('mistakes', { dueBefore: Date.now() }).then((m) => setDue(m.filter((x) => x.box < LEARNED_BOX).length));
    repo.list<Attempt>('attempts', { since: startOfDay(Date.now()) }).then(setToday);
    repo.list<Checkup>('checkups', { limit: 1 }).then((c) => setLastCheckup(c[0]?.at ?? null));
    repo.list<VocabItem>('vocab', { dueBefore: Date.now() }).then((v) => setVocabDue(v.filter((x) => x.box < LEARNED_BOX).length));
  }, [repo]);

  // A new focus each Monday, from the last two weeks of practice.
  const week = mondayKey();
  useEffect(() => {
    if (user.weeklyFocus?.week === week) return;
    Promise.all([repo.list<Attempt>('attempts', { since: Date.now() - 14 * 86_400_000 }), repo.list<Mistake>('mistakes', { limit: 500 })]).then(([attempts, mistakes]) =>
      update((u) => (u.weeklyFocus = { week, items: computeFocus(u, attempts, mistakes) })),
    );
  }, [repo, week, user.weeklyFocus?.week, update]);

  const unit = currentUnit(user);
  const st = unit ? unitState(user, unit.id) : null;
  const didToday = (kinds: Attempt['kind'][], unitId?: string) => today.some((a) => kinds.includes(a.kind) && (!unitId || a.unitId === unitId));

  const plan: PlanItem[] = [];
  for (const f of user.weeklyFocus?.week === week ? user.weeklyFocus.items : []) {
    plan.push({ to: f.to, icon: 'target', title: `Weekly focus: ${f.label}`, desc: f.why, minutes: 5, done: false });
  }
  if (due > 0) plan.push({ to: '/review', icon: 'repeat', title: `Review ${Math.min(due, 15)} mistakes`, desc: 'Say your past mistakes correctly', minutes: 5, done: didToday(['review']) });
  if (vocabDue > 0) plan.push({ to: '/vocab', icon: 'book', title: `Use ${Math.min(vocabDue, 15)} of your phrases`, desc: 'Say each phrase in a sentence', minutes: 3, done: didToday(['vocab']) });
  const anyDone = UNITS.some((u) => unitState(user, u.id).status === 'done');
  if (!anyDone && !today.some((a) => a.kind === 'placement')) {
    plan.push({ to: '/placement', icon: 'target', title: 'Fast-track level test', desc: 'Skip the levels you already know', minutes: 12, done: false });
  } else if (unit && st) {
    if (!st.checked) {
      plan.push({ to: `/unit/${unit.id}/check`, icon: 'target', title: `Unit check: ${unit.title}`, desc: `${unit.level} · test out if you already know it`, minutes: 4, done: false });
    } else {
      const missing = (['pronunciation', 'grammar', 'task'] as UnitPart[]).find((p) => !st.parts[p].passed && !st.parts[p].practiced);
      const lesson =
        missing === 'pronunciation'
          ? { to: `/practice/shadow?unit=${unit.id}`, title: 'Shadowing', icon: 'ear' }
          : missing === 'grammar'
            ? { to: `/grammar/${unit.id}`, title: `Grammar: ${unit.grammar.name}`, icon: 'bolt' }
            : missing === 'task'
              ? { to: `/tutor?kind=unit&unit=${unit.id}`, title: `Role-play: ${unit.roleplay.title}`, icon: 'users' }
              : { to: `/unit/${unit.id}/check`, title: `Check again: ${unit.title}`, icon: 'target' };
      plan.push({ ...lesson, desc: `${unit.level} · ${unit.title}`, minutes: 8, done: didToday(['shadow', 'fast', 'roleplay', 'testout', 'lesson'], unit.id) });
    }
  }
  const measured = SOUNDS.filter((s) => user.sounds[s.id] != null).sort((a, b) => user.sounds[a.id] - user.sounds[b.id]);
  const focus = measured.length && user.sounds[measured[0].id] < 80 ? measured[0] : soundById(unit?.sounds[0] ?? 'th-voiceless')!;
  plan.push({ to: `/practice/sounds/${focus.id}`, icon: 'wave', title: `Sound focus: ${focus.title}`, desc: user.sounds[focus.id] != null ? `Your score: ${Math.round(user.sounds[focus.id])}` : 'Arabic-speaker trouble spot', minutes: 4, done: didToday(['sounds']) });
  const dow = new Date().getDay();
  const overallNow = overallSpeaking(user);
  const exam = examPlan(user.settings.examDate, user.settings.targetBand, user.toeflBand ?? (overallNow != null ? toeflBandOf(overallNow) : null));
  const examNote = exam.daysLeft != null && exam.daysLeft >= 0 ? ` · exam in ${exam.daysLeft} days` : '';
  if (exam.today === 'mock') plan.push({ to: '/toefl/mock', icon: 'trophy', title: 'TOEFL mock test', desc: `Full speaking section, about 8 minutes${examNote}`, minutes: 10, done: didToday(['toefl']) });
  else if (exam.today === 'interview') plan.push({ to: '/toefl/interview', icon: 'trophy', title: 'TOEFL: Take an Interview', desc: `4 questions, 45 seconds each${examNote}`, minutes: 6, done: didToday(['toefl']) });
  else if (exam.today === 'repeat') plan.push({ to: '/toefl/repeat', icon: 'trophy', title: 'TOEFL: Listen and Repeat', desc: `7 sentences${examNote}`, minutes: 4, done: didToday(['toefl']) });
  if (user.toefl.scores.length || user.toefl.log.length || user.settings.examDate) {
    const skill = weakestSkill(user);
    plan.push({ to: `/toefl/${skill}/drill`, icon: 'trophy', title: `TOEFL ${skill} drill`, desc: `Your skill furthest from band ${user.toefl.target.toFixed(1)}; full plan on the TOEFL page`, minutes: 10, done: didToday(['toefl']) });
  }
  // In the last six weeks before the exam, TOEFL practice replaces the daily conversation.
  const examWeeks = exam.phase === 'final' || exam.phase === 'focus';
  if (!examWeeks && dow % 2 === 0 && unit) plan.push({ to: `/tutor?kind=roleplay&unit=${unit.id}`, icon: 'users', title: `Role-play: ${unit.roleplay.title}`, desc: 'Real situation with the tutor', minutes: 8, done: didToday(['roleplay']) });
  else if (!examWeeks) plan.push({ to: '/tutor', icon: 'chat', title: 'Conversation with your tutor', desc: 'Hands-free, any topic', minutes: 8, done: didToday(['tutor']) });
  const words = user.words ?? emptyWords();
  const wordsDue = dueRanks(words.items).length;
  const wordsToday = learnedToday(words);
  const wordPack = currentPack(words);
  const newLeft = wordPack ? Math.max(0, Math.min(words.daily - wordsToday, PACK_SIZE - seenInPack(words.items, wordPack))) : 0;
  const session = buildSession(words, ALL_PACKS);
  if (wordPack && !session.reviews.length && !session.fresh.length) {
    plan.push({ to: `/words/test/${wordPack}`, icon: 'book', title: `Test: words ${packRange(wordPack).join('-')}`, desc: '25 words; 20 right opens the next 100', minutes: 6, done: false });
  } else if (wordPack || wordsDue) {
    const parts = [wordsDue ? `${wordsDue} to review` : '', newLeft ? `${newLeft} new` : ''].filter(Boolean);
    plan.push({ to: '/words/learn', icon: 'book', title: `Words: ${parts.join(', ') || 'done for today'}`, desc: 'One sentence at a time, type the missing word', minutes: Math.min(15, 3 + Math.ceil((wordsDue + newLeft) / 4)), done: !wordsDue && !newLeft });
  }
  const idiom = idiomOfTheDay();
  plan.push({ to: '/idiom', icon: 'spark', title: `Idiom of the day: ${idiom.phrase}`, desc: idiom.meaning, minutes: 2, done: didToday(['idiom']) });
  if (lastCheckup !== undefined && (lastCheckup == null || Date.now() - lastCheckup > CHECKUP_EVERY_DAYS * 86_400_000)) {
    plan.push({ to: '/checkup', icon: 'target', title: 'Monthly accent check-up', desc: lastCheckup == null ? 'Your first one: a baseline for every sound' : 'A month since your last one', minutes: 2, done: didToday(['checkup']) });
  }
  plan.push({ to: '/journal', icon: 'book', title: 'Speaking journal', desc: promptOfTheDay(), minutes: 3, done: didToday(['journal']) });
  plan.push({ to: '/practice/fast', icon: 'bolt', title: 'Speak fast warm-up', desc: 'Start talking within 3 seconds', minutes: 3, done: didToday(['fast']) });

  // One plan for the day: the core speaking items, TOEFL practice to fill about an hour, and KAUST deadlines.
  const toeflActive = Boolean(user.toefl.scores.length || user.toefl.log.length || user.settings.examDate);
  const reminders = kaustReminders(user.kaust);
  let shown = plan;
  if (toeflActive) {
    const core = plan.filter((p) => !p.to.startsWith('/toefl') && !p.to.startsWith('/tutor') && p.to !== '/journal' && p.to !== '/practice/fast');
    const budget = Math.max(30, COMBINED_MINUTES - core.reduce((a, p) => a + p.minutes, 0));
    const day = todayKey();
    const checked = user.toefl.planChecks.date === day ? user.toefl.planChecks.done : [];
    const toggle = (to: string) =>
      update((u) => {
        const cur = u.toefl.planChecks.date === day ? u.toefl.planChecks.done : [];
        u.toefl.planChecks = { date: day, done: cur.includes(to) ? cur.filter((x) => x !== to) : [...cur, to] };
      });
    const reviewDue = user.toefl.review.filter((r) => r.due <= Date.now()).length;
    const toeflItems = [
      ...(reviewDue ? [{ label: `TOEFL: wrong-answer review (${reviewDue} due)`, to: '/toefl/review', minutes: Math.min(10, 1 + Math.ceil(reviewDue / 2)) }] : []),
      ...todaysPlan(user).plan[0].items,
    ];
    const picked: PlanItem[] = [];
    let used = 0;
    for (const t of toeflItems) {
      if (picked.length && used + t.minutes > budget + 3) continue;
      used += t.minutes;
      picked.push({ to: t.to, icon: 'trophy', title: t.label.startsWith('TOEFL') ? t.label : `TOEFL ${t.label}`, desc: 'Tick it off when done', minutes: t.minutes, done: checked.includes(t.to), toggle: () => toggle(t.to) });
    }
    shown = [...core, ...picked];
  }
  shown = [...reminders.map((r) => ({ to: '/kaust/tracker', icon: 'target', title: `KAUST: ${r.title}`, desc: r.desc, minutes: 2, done: false })), ...shown];
  const planned = shown.reduce((a, p) => a + p.minutes, 0);

  const mins = minutesToday(user);
  const goal = toeflActive ? Math.max(user.settings.dailyGoalMinutes, planned) : user.settings.dailyGoalMinutes;
  const s = streak(user);
  const overall = overallSpeaking(user);
  const done = UNITS.filter((u) => unitState(user, u.id).status === 'done').length;
  const name = user.name || account?.name?.split(' ')[0] || '';

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h1>
            {greeting()}
            {name ? `, ${name}` : ''}
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            {unit ? `Working on ${unit.level}: ${unit.title}` : 'All units complete. Keep your speaking sharp.'}
          </p>
        </div>
        <div className="row">
          <span className="chip" title="Days in a row">
            <Icon name="flame" size={16} /> {s} day{s === 1 ? '' : 's'}
          </span>
          <span className="chip">{done}/{UNITS.length} units</span>
          {user.settings.showGamification && (
            <a className="chip brand" href={href('/achievements')}>
              Lv {levelFromXp(user.xp).level} · {user.xp} XP
            </a>
          )}
        </div>
      </div>

      {(!status.speech || !status.tutor || repo.kind === 'local') && (
        <a className="banner" href={href('/go-live')}>
          Test mode: {[repo.kind === 'local' && 'progress is saved on this device only', !status.speech && 'pronunciation scores are estimates', !status.tutor && 'the tutor is a simple stand-in'].filter(Boolean).join('; ')}. Run the go-live check to see what to connect.
        </a>
      )}

      <SpendingBanner />

      <div className="card">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Today's plan</h2>
          <span className="small muted">
            {mins} / {goal} min{toeflActive ? ` · ${shown.filter((p) => p.done).length}/${shown.length} done` : ''}
          </span>
        </div>
        <div className="bar" style={{ margin: '10px 0 14px' }}>
          <span style={{ width: `${Math.min(100, (mins / goal) * 100)}%`, background: mins >= goal ? 'var(--good)' : undefined }} />
        </div>
        {toeflActive && <div className="small muted" style={{ marginTop: -6, marginBottom: 6 }}>Speaking, TOEFL and KAUST in one list, about {planned} minutes.</div>}
        {shown.map((p) => (
          <a key={p.to + p.title} className="list-item" href={href(p.to)}>
            <span className="icon-tile" style={p.done ? { background: 'var(--good-soft)', color: 'var(--good)' } : undefined}>
              <Icon name={p.done ? 'check' : p.icon} />
            </span>
            <span className="grow">
              <b style={p.done ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>{p.title}</b>
              <div className="small muted">{p.desc}</div>
            </span>
            <span className="small faint">{p.minutes} min</span>
            {p.toggle && (
              <button
                className={`btn small ${p.done ? 'primary' : 'ghost'}`}
                aria-label={p.done ? 'Mark as not done' : 'Mark as done'}
                onClick={(e) => {
                  e.preventDefault();
                  p.toggle!();
                }}
              >
                <Icon name="check" size={14} />
              </button>
            )}
          </a>
        ))}
      </div>

      <div className="card">
        <div className="spread">
          <h2 style={{ margin: 0 }}>Your speaking</h2>
          <a href={href('/progress')} className="small">
            Details →
          </a>
        </div>
        <div className="grid grid-4" style={{ marginTop: 14 }}>
          {SKILLS.map((k) => (
            <ScoreRing key={k} value={user.skills[k]} color={SKILL_COLORS[k]} label={SKILL_LABELS[k]} size={84} />
          ))}
        </div>
        {overall != null && (
          <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
            Overall speaking {overall} · estimated TOEFL speaking band {(user.toeflBand ?? toeflBandOf(overall)).toFixed(1)} / 6
          </p>
        )}
      </div>
    </div>
  );
}
