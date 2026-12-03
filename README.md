# My Money

Your money, month by month. Log your salary, what you spend and what you
invest; see what's left each month, what's due next, and how your net worth
grows.

Live at **https://my-money-web.web.app** (also https://wealth-os-webapp.web.app).

Built with React 19, TypeScript, Vite, Tailwind, Zustand and Firebase
(Google sign-in + Cloud Firestore).

## Screens

- **This month**: what came in, what went out, what's invested and what's
  left; account balances; payments due; the next months' forecast.
- **Entries**: every entry, any day, any account.
- **Wealth**: investments, loans, insurance, goals, net worth and a wealth
  forecast for 5, 10 or 20 years.
- **Settings**: accounts, regular income and payments, categories, labels, and
  **Backup** (download everything to a file, or restore one).

## Run it

```sh
npm install
npm run dev            # against the live Firebase project
```

Against local Firebase emulators instead (needs Java 21 and firebase-tools):

```sh
cp .env.emulator.example .env.emulator
npm run emulators      # in one terminal
npm run dev:emulator   # in another: http://localhost:5180/wealthos/
```

`npm run local` starts both, saves the emulator data every few minutes and on
close (see `scripts/local.mjs`).

## Publish

Every push to `main` publishes the site automatically (GitHub Actions,
`.github/workflows/firebase-hosting-merge.yml`): it installs, lints, builds and
publishes to both addresses. To publish by hand, or to publish `firestore.rules`:

```sh
firebase login
npm run deploy:web     # builds, then publishes the site and firestore.rules
```

Each signed-in person can read and write only their own data under
`users/{uid}` (see `firestore.rules`).

## Checks

```sh
npm run lint
npm run build
```
