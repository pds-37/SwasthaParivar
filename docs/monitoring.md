# Health monitoring and optional research

Open **Health** after signing in. Select your own profile for device connections, check-in recipients and research contributions. The chart also works on accessible household profiles.

## Local setup

From the project root, the following PowerShell commands install the dependencies. Use Node 24, Python 3.12 or newer, and a MongoDB server. The separate [model guide](../swastha-ml-engine/README.md) describes training, evaluation and the revised request contract.

```powershell
$api = "SwasthaParivar-Backend-main/SwasthaParivar-Backend-main"
$web = "SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main"
npm.cmd ci --prefix $api
npm.cmd ci --prefix $web
python -m pip install -r swastha-ml-engine/requirements.txt
python swastha-ml-engine/scripts/train_pipeline.py
```

Set `MONGO_URI` and `JWT_SECRET` in the backend environment. Use a persistent `ENCRYPTION_KEYS` key ring for encrypted reports. The key ring format is a version, a colon and a 64-character hexadecimal key per version, separated by commas. Keep secrets outside version control. `ML_SERVICE_URL` defaults to `http://127.0.0.1:8000`. Set `GEMINI_API_KEY` for generated chat replies. For browser push set the backend `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` and the corresponding frontend `VITE_VAPID_PUBLIC_KEY`. The in-app inbox works without push credentials.

Run each line in a separate terminal at the project root.

```powershell
python -m uvicorn app.main:app --app-dir swastha-ml-engine --host 127.0.0.1 --port 8000
npm.cmd --prefix SwasthaParivar-Backend-main/SwasthaParivar-Backend-main start
npm.cmd --prefix SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main run dev
```

Visit [the local app](http://localhost:5173). Vite proxies `/api` to port 5000. In production the FastAPI service needs its own private deployment and a matching backend URL.

## What to try

1. **Daily patterns**. Record two or more varying measurements together on three different days. Use the slider to select a day. Rotation appears when the fit has a third component with variance. Only complete days for the selected measurements are plotted.
2. **Live pulse**. Open Health on your own profile in a browser with Web Bluetooth over HTTPS or localhost. Choose **Connect and save** and pair a device that exposes the [Bluetooth Heart Rate Service](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html). The foreground view displays incoming pulses, saves the first and then at most one per minute, and stops on disconnect, navigation or tab hiding. Each metric retains up to 365 manual entries and heart rate retains a separate 365 Bluetooth entries. Native HealthKit, Health Connect, fall detection and background collection are outside this implementation.
3. **Caregiver check-ins**. Select an active household member with detail access and save. Select **Off** to remove them and clear the notice. Check-ins use the latest reading saved within five minutes, including manual entries. The existing high-severity trend flags and a separate within-person comparison can trigger a notice. The latter uses 7–30 earlier readings, the median and median absolute deviation, with a minimum change floor. Backfilled history does not send a notice. These are heuristics and can miss events or generate false alarms.
4. **Receipt**. The selected account sees a metric and time in Health for 24 hours, with a 30-minute cooldown per monitored profile. Visible pages refresh the inbox every 30 seconds. The server also attempts a generic push if subscribed. Push acceptance does not prove receipt. Check-ins do not dispatch emergency services or guarantee continuous monitoring.
5. **Chat**. Open Family AI with an eligible member and a recent blood pressure pair. The optional comparison appears below a non-emergency reply. Both chat routes use the same measurement extraction. An emergency response bypasses the classifier. When the service is unavailable, chat can continue without comparison. The gateway retains its successful comparison audits for up to 90 days under the existing TTL policy. Saved chats can also include comparison results.
6. **Federated learning**. Expand the optional panel and select **View shared model**. Adult self profiles with four or more consecutive-day pairs may explicitly opt in per round. The browser learns a linear predictor of next-day average pulse from the preceding day's average using up to 90 pairs. This is separate from the NHANES research model. The page shows the aggregate model's retrospective error after the first round.

## Data and limits

Ordinary saved health records remain in MongoDB. Federated training sends two clipped coefficients and a sample count, plus the round and consent flag. The server stores the account ID with the pending update. It accepts one contribution per account per round. **Withdraw pending update** removes it before aggregation. With three distinct accounts, the server atomically commits the sample-count-weighted average and removes individual updates. The resulting model spans participating households. An aggregate cannot be unwound. Data export includes the person's pending contribution, caregiver settings and comparison audits. Account deletion removes pending updates and related check-ins.

This prototype has no secure aggregation or differential privacy. Model updates may reveal information about participants. Bounds and account checks cannot ensure honest client training. Use test data until the privacy, reliability and clinical limitations have been reviewed.

## Verification

Run the following at the repository root. The last check needs a local `mongod` executable on PATH or the `MONGOD_PATH` environment variable. It starts a disposable database and both services on loopback, uses three synthetic accounts, and shuts everything down. It exercises real HTTP routes including session cookies, invites, device readings, access checks, alerts, both chat paths, persisted comparisons, pending withdrawal and concurrent aggregation. It does not require real provider keys.

```powershell
npm.cmd --prefix SwasthaParivar-Backend-main/SwasthaParivar-Backend-main test
npm.cmd --prefix SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main test
npm.cmd --prefix SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main run lint
npm.cmd --prefix SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main run build
python -m unittest discover -s swastha-ml-engine -p test_engine.py
python check_monitoring.py
```
