# Speakly

A speaking-first English trainer, A1 to C2, for an Arabic speaker aiming at work meetings and the new
(2026) TOEFL iBT. React + TypeScript + Vite, installable on a phone (PWA), Firebase for Google sign-in
and progress, Azure AI Speech for pronunciation scoring and the tutor's voice, Claude for the tutor.

- **Path**: 37 units from A1 to C2. Each unit opens with a 3-minute speaking check (pronunciation,
  grammar in speech, open task). Pass it and the unit is done; miss a part and you practise only that part.
- **Practice**: shadowing, read-aloud, sound drills for Arabic speakers (p/b, v/f, th, short vowels,
  American r, clusters, stress, intonation), speak-fast drills against hesitation, role-plays.
- **Tutor**: hands-free voice conversation (or push-to-talk), light corrections during, full report after.
- **TOEFL**: all four 2026 sections (Reading, Listening, Writing, Speaking) with AI-written items, a
  timed adaptive full mock, a page per skill (band tracker, section test, daily drill, strategy lessons,
  skill tools), typing practice, a mistake log by question type, and score-report photo reading with a
  50-minute daily plan toward band 5.5. Missed questions get an AI explanation (optionally in Arabic) and
  come back for review; a readiness predictor, weekly report, exam-day checklist and calendar export.
- **KAUST coach**: statement of purpose review, emails to professors, a faculty interview by voice, a
  2-minute research pitch with audience questions, and seminar discussions. An application tracker with deadlines,
  documents and recommenders (with a brief for each).
- **5,000 words**: the most used English words in frequency order, each in a short paragraph with English and
  Arabic meanings, listening, speaking, quizzes and spaced review.
- **Getting set up**: a go-live check that tests every real service, and backup / restore of all progress.
- **More practice**: fast-track level test, daily speaking journal, "say it better" from Arabic,
  personal phrase bank, your own texts, filler and pause tracker, intonation graph, mouth diagrams.
- **Conversation modes**: debate, phone calls, small talk, job interview from your CV; the tutor
  remembers you between sessions. Plus listen-and-retell, monthly accent check-up, car mode, idiom of the day.
- **Everyday use**: first-run setup, microphone check, spending meter with a daily limit, weekly focus,
  printable progress report, comparison with earlier test scores, light/dark switch. Drills for numbers
  and spelling, 60-second opinions, story building and tongue twisters.
- **Goals**: TOEFL exam date and target band plan, XP and achievements.
- **Progress**: skill rings (0-100 + CEFR, like an EF SET report), history chart, mistake bank with
  spaced repetition, streak, weekly report, recordings (then vs now).

```
npm install
npm run dev      # http://localhost:5190 (runs the /api functions too)
npm test
npm run build
```

Setup of Firebase, Azure and Anthropic: see [SETUP.md](SETUP.md). Without them the app runs in test mode.

Code map: `src/content` (syllabus, sounds, TOEFL sets), `src/engine` (scoring, path, review schedule),
`src/speech` (Azure + browser engines), `src/ui/pages`, `api/` (Vercel functions: sign-in check,
Azure token, tutor), `shared/tasks.ts` (AI task shapes shared by browser and server).

Word data in `public/words/`: the order comes from [wordfreq](https://github.com/rspeer/wordfreq) frequency data (CC BY-SA 4.0); the cards in packs 1-10 are written for Speakly (their word partners and families come from the sources that follow), and packs 11-50 use example sentences and their Arabic translations from [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR) and meanings and Arabic translations from [Wiktionary](https://en.wiktionary.org) via [Kaikki](https://kaikki.org) (CC BY-SA 4.0). The word packs are shared under CC BY-SA 4.0.
