# Mobile Health App Sync

## First release scope

- Android Health Connect and iOS Apple Health are accessed through the native Capacitor application.
- The browser PWA continues to support manual records and Bluetooth device readings; it cannot read platform health stores directly.
- The mobile app requests read-only permission for steps, heart rate, sleep, and weight. It imports the previous 30 days, and refreshes when the Health records screen opens if the last sync is at least six hours old.
- The user selects the family member before syncing. A server-side batch import validates records, stores their source, and upserts each platform/metric/day key to prevent repeat-sync duplicates.
- Disconnecting stops future imports. Previously imported records stay in SwasthaParivar until the user deletes their account.

## Data path

```text
Health Connect / Apple Health
        ↓ per-type read permission
Capacitor Health Fitness plugin
        ↓ selected member + normalized daily readings
POST /api/health/:memberId/import
        ↓ ownership check, schema bounds, stable deduplication
FamilyMember.health → Health records timeline and reports
```

The import is read-only and does not trigger the household anomaly/intervention pipeline for every wearable sample. Each sync imports daily summaries rather than raw continuous heart-rate streams.

## Native project setup

From `SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main`:

```powershell
npm install
npm run build
npm run cap:sync
npm run cap:android
```

Open the Android project in Android Studio and configure the Android SDK/signing before building or distributing it. Health Connect permissions are restricted in `android/healthfitness.config.json`; keep the public privacy-policy URL there current. Google Play distribution also requires the relevant Health Connect data-type declaration and review.

For iOS, use macOS with Xcode, enable HealthKit for the app identifier in the Apple Developer account, then run `npm run cap:ios`. The project includes the HealthKit entitlement and read-purpose descriptions; signing and provisioning must be configured in Xcode.

The app syncs data that the person has already allowed compatible apps/devices to write into Health Connect or Apple Health. A Fitbit app/account OAuth integration is not included in this first release. On Android, a Fitbit reading appears only if the Fitbit app or another authorized connector has made it available in Health Connect.

## Data interpretation limits

- Phone-level background scheduling is not enabled. Sync happens on first connect, when the user taps Sync, and when they revisit Health records after the six-hour refresh window.
- Health store data can be absent, delayed, unavailable on a device, or revoked. The app must treat an empty result as “no shared data,” not as a zero reading.
- Imported summaries are for personal tracking and record keeping. They are not a diagnosis, emergency alert, or replacement for clinician advice.
