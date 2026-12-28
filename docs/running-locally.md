# Running SwasthaParivar

## Start on this Windows computer

Double-click **Start SwasthaParivar.cmd** in the project folder or open PowerShell there and run `npm.cmd start`. Wait for the ready message and open [SwasthaParivar](http://127.0.0.1:5173/). Use **Sign Up** to create a local account. There is no default password.

Keep the launcher running while you use the app. Stop it with Ctrl+C or run `npm.cmd stop` in a second terminal in the same folder. If port 5000 or 5173 is already in use, stop the other instance first. The Python service picks an available loopback port. The launcher builds the frontend on each start.

## Set up another machine

Install Node.js 24 with npm and Python 3.12 or newer with pip. On Windows run these commands from the root directory.

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd start
```

The initial setup requires internet access for packages and MongoDB 7.0.14. You may set `MONGOD_PATH` to an existing compatible mongod executable. The launcher uses `python` on Windows and `python3` elsewhere. Set `PYTHON` to select a virtual environment's interpreter. On macOS and Linux use `npm` in place of `npm.cmd`.

## Data and local operation

- The default database uses `.local/data` and the persistent server keys live in `.local/runtime.env`. Keep the keys private. Back up both after stopping the app. Losing the encryption keys can make report notes and summaries unreadable. The uploaded files and other records are stored in the database. This setup does not encrypt the entire database.
- This is a single-computer development setup. The app, database and model service listen on loopback. Use synthetic data for evaluation. Other processes on the computer may access the database. Sharing an invitation with another device requires a separately hosted instance. For a local demo, use a second browser profile or a private window.
- The app uses the backend's `.env` and exported environment variables before generated defaults. Setting `MONGO_URI` selects your own database. Always configure a stable `ENCRYPTION_KEYS` value with an existing database. Never commit credentials.
- For an isolated trial, `npm.cmd start -- --demo` uses a temporary database and disables configured external providers. Data in demo mode is discarded when it stops.

## Features to try

1. Enter your profile and create a reminder in onboarding. Confirm it appears under Reminders. Select a day in the calendar or use List to manage schedules. Reminders are processed while the server runs. A scheduled alert does not confirm a completed task.
2. Use Family to add a dependent or create an adult invitation. The other account reviews the invitation and chooses whether to join. The shared household can see member information, reports and reminders. Use the scope selector to focus on a person.
3. Upload a PDF, JPEG, PNG or WebP in Reports. Local text preview reads up to five PDF pages, runs English OCR on images or the first scanned PDF page, and displays up to 1,900 characters. Check the original document for omissions or recognition mistakes.
4. Open Health to log readings and view the timeline. See [monitoring](monitoring.md) for Bluetooth, PCA, opt-in caregiver notifications and the voluntary pulse experiment.
5. Family AI offers local rule-based guidance, report text extraction, history and reminder drafts. The [research models](../swastha-ml-engine/README.md) are isolated from triage. The remedy library consists of existing recipes filtered by profile and query. Neither feature has clinical validation.
6. Settings includes referrals, export, account deletion, notification preferences and a weekly summary. Free launch access includes the core tools. Referral status lasts 30 days. No payment processor is connected.

## Optional integrations

Configure credentials only on the backend. Restart after changes.

| Integration | What it needs |
| --- | --- |
| Gemini | `GEMINI_API_KEY`, optionally `GEMINI_MODEL`, and user consent in Settings. External AI and recorded audio transcription remain disabled until configured and accepted. Browser speech recognition is a separate browser feature. |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a registered `GOOGLE_REDIRECT_URI` pointing to the app's `/api/auth/google/callback`. |
| Weekly email | `SENDGRID_API_KEY`, verified `SENDGRID_FROM_EMAIL` and the user's weekly email preference. |
| Push | A browser with service workers and permission, an internet connection to the push provider, and a running server. The launcher generates VAPID keys once. Enable and test under Settings. |
| Bluetooth | A compatible browser and a heart-rate device. It works in the foreground while connected. |
| Redis | Optional `REDIS_URL`. Without it the server uses in-process rate limits. |

## Checks

Run `npm.cmd test` with the app stopped. This runs backend and frontend tests, ESLint, a production frontend build, Python model tests, a database restart check and integration tests with disposable records. Run `npm.cmd run train` to regenerate the model artifacts using only the bundled CSV, then restart the app.
