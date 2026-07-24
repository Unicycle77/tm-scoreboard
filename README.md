# [tm-scoreboard](https://vodbox.github.io/tm-scoreboard/)
Taskmaster Scoreboard Generator

A static scoreboard (`index.html`) with an optional phone remote control (`control.html`) for entering scores from another device. No build step — everything is plain HTML/CSS/JS, served as-is.

## Running it locally

```
npm start
```

Serves the site at http://localhost:8420. That's all `index.html` needs on its own — the remote-control feature additionally requires a Firebase project (below).

## Setting up remote control (Firebase)

The display and control pages sync over a Firebase Realtime Database. To use that feature (locally or when you deploy your own copy):

1. Go to the [Firebase console](https://console.firebase.google.com/), create a project (any name; you can skip Google Analytics).
2. In the left sidebar: **Build → Realtime Database → Create Database** (any region, start in test mode — you'll lock it down with the rules below).
3. **Project settings** (gear icon) → **General** → **Your apps** → click the `</>` (web) icon to register a web app (any nickname, no Firebase Hosting needed). It'll show you a `firebaseConfig` object.
4. Copy `js/firebase-config.example.js` to `js/firebase-config.js` (gitignored — never commit this file) and fill in the values from that config object:
   ```js
   window.TM_FIREBASE_CONFIG = {
   	apiKey: "...",
   	authDomain: "...",
   	databaseURL: "...",
   	projectId: "..."
   };
   ```
5. Back in the console, **Realtime Database → Rules**, replace the contents with:
   ```json
   {
     "rules": {
       "sessions": {
         "$code": {
           ".read": true,
           ".write": true
         }
       }
     }
   }
   ```
   This scopes all access to `sessions/<code>` — anything else in the database is denied by default. Anyone who knows a specific session's code can read/write it (same trust model as the pairing code itself); nothing else is exposed. Click **Publish**.

That's it — `npm start`, open `index.html`, click "Remote" to get a pairing code/QR, and open `control.html` (or scan the code) on another device.

## Running the tests

Requires **Node 18+** (check with `node --version`; if you're on an older default, `nvm install 20 && nvm use 20` works well).

```
npm install
npm test          # unit + e2e
npm run test:unit # pure scoring/task logic only, no browser or network needed
npm run test:e2e  # full browser flows via Playwright
```

The e2e tests drive real pages against your actual Firebase project from step above (`js/firebase-config.js` must exist), so run the setup section first. Each test cleans up the session it creates afterward.
