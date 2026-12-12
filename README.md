# my-speech

A Spanish speaking coach I built for myself: a German speaker getting ready for everyday conversations in Mexico. Lessons take a few minutes, you speak in most of them, and the next lesson is planned from how the last one went.

<p align="center">
  <img src="docs/screenshot.png" alt="my-speech: home screen, a flashcard lesson and the About me page" width="900">
</p>

## What it does

- **Lessons that adapt.** A planner model builds each 5–8 minute lesson from your review queue, your weak words and sounds, and any feedback you leave. The lesson after next is planned in the background. If a lesson goes badly or you leave feedback, the next one is re-planned right away.
- **Speaking.** Flashcards you answer by voice or by typing, listen and repeat, sentence building, and speaking from memory. Azure scores your pronunciation per word and per sound, and weak sounds show up on the home screen.
- **Role-plays.** Short scenes with local characters at a party, a taquería, the market, in an Uber and so on, using words you already know. You warm up with key phrases, do a guided version the first time and a free conversation after that, then get feedback.
- **About me.** Write a few lines about yourself in English and get short Spanish sentences for small talk, which then come up in your lessons.
- **Checks on generated Spanish.** A second model reviews planner sentences and scene phrases before you see them, and role-play lines after the scene. If the check itself fails, the content is still shown. You can flag odd lines, and a review step turns flags into small notes for the prompts.
- **Saying vs. understanding.** You learn to say neutral Spanish. Mexican slang is taught so you understand it. There's also a small Colombian track.

## Stack

Next.js 16 with React 19 and Tailwind CSS 4. Data is stored in SQLite through `node:sqlite`. Azure Speech does the voices and pronunciation scoring. Everything else goes through OpenRouter: lesson planning, the role-play characters, the checks and speech-to-text.

Model choices, voices and lesson tuning are in [`src/config/app.ts`](src/config/app.ts), with the benchmark numbers behind each choice.

## Run it

You need Node 24 or newer, for `node:sqlite`.

```sh
npm install
cp .env.example .env.local   # add your keys; LEARNER_NAME and TRIP_DATE are optional
npm run dev                  # http://localhost:3000
```

- The database is created on the first request at `data/my-speech.db`. Delete `data/` to start over, or set `MY_SPEECH_DATA_DIR` to use another folder.
- Without Azure keys, audio uses the browser's voice and you grade spoken exercises yourself.
- Planning, role-plays, About me, answer checking and translations need an OpenRouter key. Speech-to-text runs on MAI-Transcribe 2 through OpenRouter and falls back to Azure.
- A phone only allows the microphone over HTTPS. Use `next dev --experimental-https` on your local network. There's no login, so don't put it behind a public tunnel: anyone could read your data and use up your API credit.

## Scripts

| Command | What it does |
|---|---|
| `npm run bench:roleplay` | Times models for role-play replies, typed or spoken, and checks what they say |
| `npm run bench:planner` | Times and compares lesson planner models |
| `npm run bench:tts` | Compares voices |
| `npm run test:pitfalls` | Tests the checking model on known bad Spanish ([`src/data/pitfalls.json`](src/data/pitfalls.json)) |

The vocabulary and the starting course plan are in [`src/data/seed.json`](src/data/seed.json). I generated them from a private course brief with `scripts/build-seed.mjs`.
