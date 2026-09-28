# my-speech
My personalised dynamically adapting language learning app.


## Run it

```sh
npm install
cp .env.example .env.local   # add AZURE_SPEECH_KEY / AZURE_SPEECH_REGION
npm run dev                  # http://localhost:3000
```

- The SQLite database is created and seeded on first request at `data/my-speech.db` (git-ignored). Delete `data/` to start over.
- Without Azure keys, audio falls back to the browser's voice and spoken exercises are self-graded.
- The vocab bank and the initial course plan are generated from section 8 of the brief: `node scripts/build-seed.mjs` → `src/data/seed.json`.
- Models, voices and SRS/lesson tuning live in `src/config/app.ts`.
