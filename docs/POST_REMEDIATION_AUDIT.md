# Swastha Parivar — Post-Remediation Independent Audit

**Audit Date:** 2026-11-25  
**Audited Branch:** `feat-hierarchical-health-intelligence`  
**Audited Commit:** `0e6f6e3ad164576ac286d338b580a893f62f5998`  
**Comparison Baseline:** `4539cca3193e3037e1152eeaeee6b6f72770af7f`  
**Auditor Role:** Independent Principal Security, Data-Integrity & Clinical Safety Reviewer  
**Code Modification Status During Audit:** Zero application source files modified (`read-only` code inspection, synthetic Node/Python probes, and audit documentation only).

---

## 1. Executive Summary

### 1.1 Git State & Diff Verification
- **Branch:** `feat-hierarchical-health-intelligence` (`0e6f6e3`).
- **Remote Sync:** `git rev-list --left-right --count HEAD...origin/feat-hierarchical-health-intelligence` returned `0\t0` (synchronized with remote).
- **Working Tree:** Clean on commit `0e6f6e3` prior to authoring this report.
- **Diff Scope (`git diff --stat 4539cca..0e6f6e3`):** `69 files changed, 5435 insertions(+), 1233 deletions(-)`.

### 1.2 Independent Verdict: **`NOT READY`**
While the remediation (`0e6f6e3`) eliminated major unauthenticated route exposure, introduced canonical RBAC, wired personal vitals toward hierarchical convergence, repaired cron field typos (`pushSubscriptions`), hardened FastAPI schemas, and added SigV4 object storage and DPDP handlers, **independent adversarial testing uncovered multiple blocking security, data-integrity, clinical safety, storage, multi-instance scheduler, dependency, and build-lint issues**:

1. **CRITICAL / HIGH Authorization & Privacy Escapes:**
   - [models/user.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/models/user.js) assigns non-empty default geographic scopes (`Uttar Pradesh / Gautam Buddha Nagar / 201306`) to every user, defeating fail-closed jurisdiction enforcement; [config/roles.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/config/roles.js) also falls back `assigned.state || "Uttar Pradesh"` and permits `asha_worker` / `facility_admin` access when target records lack `pincode` / `facilityId`.
   - [accountPrivacyService.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/services/account/accountPrivacyService.js) exports **all** household members' profiles, health timelines, and decrypted `Report` summaries to any household co-member via `/api/account/me/export`, ignoring `sharingPreferences.visibility: "private"`.
2. **HIGH Clinical & Data-Integrity Defects:**
   - [healthStateTransformer.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/services/hierarchical/healthStateTransformer.js) flags all children weighing `< 25 kg` as `METABOLIC_CHRONIC` (`+0.2` severity), under-bands severe isolated `spO2 <= 90%`, `bloodSugar <= 50`, and `bpSystolic >= 180` as `HIGH` (`0.60–0.70`) rather than `CRITICAL` (`>= 0.75`), while `PUT /api/members/:id` completely bypasses `MemberHealthService` signal emission and [FamilyMemberService.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/services/member/FamilyMemberService.js) drops latest readings past `365` entries.
3. **HIGH Production Runtime & Lint Blockers:**
   - `npm run lint` (`eslint .`) **fails** on [public/sw.js](file:///e:/Personal%20Docs%20%26%20Projects/Projects/Swastha%20Parivar/SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main/public/sw.js).
   - Multi-instance cron schedulers (`reminderCron.js`, `trendAlerts.js`, `weeklyDigest.js`) use process-local boolean locks (sending duplicate notifications in scaled deployments), `computeNextRun()` uses OS local timezone instead of IST on UTC Linux hosts, and `ENCRYPTION_KEYS` is unset in `.env` (causing ephemeral runtime key rotation and undecryptable `Report` notes across restarts).
   - `npm audit --omit=dev` identifies **25 runtime vulnerabilities** on Backend (`2` critical: `mongoose`, `proxy-addr`; `8` high) and **37 runtime vulnerabilities** on Frontend (`2` critical: `jspdf`, `jspdf-autotable`; `19` high).
   - Live MongoDB, Redis, S3/R2, Web Push, Vercel, and Render integration paths remain **`NOT VERIFIED`**.

---

## 2. Confirmed Issues Summary Matrix

| ID | Severity | Category | File & Function | Summary |
|---|---|---|---|---|
| AUD-01 | CRITICAL | Security / Privacy | `services/account/accountPrivacyService.js` (`exportUserAccountData`) | Household co-member can export other household members' private vitals & decrypted `Report` summaries |
| AUD-02 | CRITICAL | Dependencies / Security | `package.json` (`mongoose@^7.0.0`, `express` -> `proxy-addr`, `jspdf@^3.0.4`) | Active runtime critical advisories (NoSQL `$nor`/prototype pollution, IP spoofing via `trust proxy: 1`, jsPDF LFI/XSS) |
| AUD-03 | HIGH | Security / RBAC | `models/user.js` + `config/roles.js` (`isScopeAuthorized`) | Default non-empty `assignedScope` & empty-target fallback allow `state_officer` / `asha_worker` / `facility_admin` scope bypasses |
| AUD-04 | HIGH | Security / RBAC | `controllers/interventionController.js` (`listInterventions`) | `roles.every(r => r === "asha_worker")` fails when `secondaryRoles` grants `asha_worker` alongside `user` |
| AUD-05 | HIGH | Privacy / Public Health | `controllers/hierarchicalController.js` (`sanitizeHealthStateForPublicView`, `getDistrictOverview`, `listHealthStates`) | Individual `HealthState` vital readings + 6-digit pincode + timestamps exposed directly to public-health APIs |
| AUD-06 | HIGH | Data Integrity / Cryptography | `services/crypto/KeyManagementService.js` (`_init`) + `.env` | `ENCRYPTION_KEYS` unset in `.env` triggers random per-boot key generation, rendering encrypted `Report` fields permanently unreadable after restart |
| AUD-07 | HIGH | Data Integrity / Pipeline | `routes/members.js` + `FamilyMemberService.js` (`updateHealth`, `sanitizeHealthPayload`) | `PUT /api/members/:id` bypasses telemetry emission; `slice(0, 365)` drops newest entries beyond 365 records |
| AUD-08 | HIGH | Data Integrity / Pipeline | `models/householdmodel.js` (`location`) + `evidenceConvergenceEngine.js` | Every household defaults to `"201306"` / `"Gautam Buddha Nagar"`, concentrating nationwide anomalies into one ward |
| AUD-09 | HIGH | Clinical Safety | `healthStateTransformer.js` (`computeSeverityScore`, `classifyClinicalCategory`) + `healthTrendService.js` | Children `< 25 kg` flagged `METABOLIC_CHRONIC`; severe isolated `spO2`/`glucose`/`BP` capped below `CRITICAL`; trend engine misses hypotension & bradycardia |
| AUD-10 | HIGH | Scheduler / Notifications | `utils/reminderCron.js` (`runDueReminders`, `computeNextRun`), `weeklyDigest.js`, `trendAlerts.js` | Process-local locks fail across `>1` backend instances (duplicate pushes/emails); `computeNextRun` shifts `5.5h` on UTC servers |
| AUD-11 | HIGH | Storage / S3 | `services/storage/reportStorageService.js` (`signS3Request`, `buildReportObjectKey`, `buildPresignedGetUrl`) + `reportController.js` | Virtual-hosted AWS S3 endpoints double bucket path (`SignatureDoesNotMatch`); no `..` key guard; upload orphan risk; `buildPresignedGetUrl` unused |
| AUD-12 | HIGH | Audit Trail | `services/audit/AuditLoggerService.js` (`logAction`, `anonymizeUserLogs`) | Non-atomic CAS hash update forks chain under concurrency, swallows write errors, and anonymization invalidates SHA-256 verification |
| AUD-13 | HIGH | Security / Validation | `routes/hierarchicalRoutes.js` (`POST /transform`, `POST /evidence/ingest`) + `validations/healthSchemas.js` | Missing Zod schemas on `/transform` and `/evidence/ingest`; metric inputs allow `0..200000` & unparsed BP strings |
| AUD-14 | MEDIUM | Build / Lint CI | `public/sw.js` (`L149`) + `package.json` (`npm run lint`) | `eslint .` exits `1` due to unused catch parameter `'e'` in `public/sw.js` |
| AUD-15 | MEDIUM | DPDP Erasure | `services/account/accountPrivacyService.js` (`deleteUserAccountData`) + `hierarchicalController.js` (`submitAshaSurvey`) | Non-transactional partial deletion leaves unrecoverable state on mid-failure; deleted ASHA `userId` persists in `EvidenceSignal.sourceIdentifier` |
| AUD-16 | MEDIUM | Pipeline / Aggregation | `evidenceConvergenceEngine.js` (`evaluateCommunityConvergence`) + `hierarchicalController.js` (`getStateOverview`) | Un-normalized Mongo district query mismatches casing; `getStateOverview` applies global `.limit(30)` before state filtering |
| AUD-17 | MEDIUM | Security / HMAC | `healthStateTransformer.js` (`NODE_HASH_SECRET`) + `utils/fileUpload.js` (`verifySignedDownloadToken`) | ESM import-order fallback secret risk; non-constant-time `===` HMAC comparison |
| AUD-18 | LOW | Escalation Logic | `services/hierarchical/stateTransitionEngine.js` (`evaluateStateTransitionLogic`) | `CRITICAL` (`severityScore >= 0.75`) anomalies do not escalate upward unless `capacityDeficit >= 0.40` |
| AUD-19 | INFORMATIONAL | Dependencies / Maintenance | `SwasthaParivar-Frontend-main/package.json` + Python environment | Unused `serviceworker-webpack-plugin` inflates production webpack advisories; `pip-audit` missing in Python env; `HouseholdService.HEALTH_METRICS` omits `spO2` |

---

## 3. Security Vulnerabilities (Authorization, Scope & Audit Controls)

### AUD-01 (`CRITICAL`): Cross-Member Privacy Exposure in DPDP Export
- **File & Function:** `SwasthaParivar-Backend-main/SwasthaParivar-Backend-main/services/account/accountPrivacyService.js` -> `exportUserAccountData()`, `buildAuthorizedMemberScopeQuery()` (`L27-39`, `L83-145`) paired with `plugins/mongoose-encryption-gcm.js` (`L52-58`).
- **Evidence:** When a user has `activeHouseholdId`, `buildAuthorizedMemberScopeQuery` returns `{ householdId: activeHouseholdId, profileStatus: { $ne: "archived" } }` and `reportScope` matches `{ $or: [{ householdId: activeHouseholdId }, { ownerId: userId, householdId: null }] }`. Because `mongoose-encryption-gcm` runs `post("find")` decryption even on `.lean()` queries, `/api/account/me/export` returns **all** household members' `FamilyMember.health` timelines, `conditions`, `allergies`, `medications` (even when `sharingPreferences.visibility === "private"` or owned/linked by another adult user), and **all** household `Report` decrypted `notes` and `aiSummary` values.
- **Impact:** Any invited adult household member (including read-only `"viewer"` role in `HouseholdMembership`) can exfiltrate private clinical history and medical report summaries of every other adult or child in that household via `GET /api/account/me/export`.
- **Reproduction Steps:**
  1. User A creates a household, adds adult Member B (`sharingPreferences.visibility: "private"`), and uploads a lab report with `notes` and `aiSummary` for Member B / self.
  2. Invite User C to the household (`activeHouseholdId` populated).
  3. Authenticate as User C and call `GET /api/account/me/export`. Observe response `members`, `activeHealthSnapshots`, and `reports` include User A's & Member B's full clinical snapshots and decrypted `aiSummary`/`notes`.
- **Recommended Correction:** Restrict `exportUserAccountData()` to records owned, self-linked, or explicitly caregiver-authorized for `userId` (`$or: [{ user: userId }, { linkedUserId: userId }, { managedByUserId: userId }]`, plus household members only where `sharingPreferences.visibility !== "private"` and ownership/role permits), and filter `Report` exports to `{ ownerId: userId }` unless the requester is household owner accessing shared dependents' reports.

### AUD-03 (`HIGH`): Fail-Open Default Scope & Empty-Target Jurisdiction Bypasses
- **File & Function:** `models/user.js` (`L99-104`) and `config/roles.js` -> `isScopeAuthorized()` (`L156-207`).
- **Evidence:**
  1. `userSchema.assignedScope` sets schema defaults `state: "Uttar Pradesh"`, `district: "Gautam Buddha Nagar"`, `pincode: "201306"`.
  2. `config/roles.js:170` computes `const userState = normalizeGeoToken(assigned.state || "Uttar Pradesh");`, causing `if (!userState) return false;` at `L181` to be unreachable for empty scopes.
  3. `config/roles.js:195` (`facility_admin`) returns `true` whenever target `reqFacilityId` is empty (`userFacilityId && reqFacilityId && ...`), and `config/roles.js:203` (`asha_worker`) returns `true` whenever target `reqPincode` is empty (`!reqPincode || reqPincode === userPincode`).
  4. Confirmed via direct Node execution against `config/roles.js`:
     - `isScopeAuthorized({ role: 'state_officer', assignedScope: {} }, { state: 'Uttar Pradesh' })` -> **`true`**
     - `isScopeAuthorized({ role: 'asha_worker', assignedScope: { state: 'Uttar Pradesh', district: 'Agra', pincode: '282001' } }, { state: 'Uttar Pradesh', district: 'Agra', pincode: '' })` -> **`true`**
     - `isScopeAuthorized({ role: 'facility_admin', assignedScope: { state: 'Uttar Pradesh', district: 'Agra', facilityId: 'PHC-1' } }, { state: 'Uttar Pradesh', district: 'Agra', facilityId: '' })` -> **`true`**
     - Synthetic unknown role (`{ role: 'super_hacker' }`) -> **`['user']`, `false`** (verified fail-closed).
- **Impact:** Operators provisioned with incomplete `assignedScope` default into Gautam Buddha Nagar / Uttar Pradesh instead of failing closed; `asha_worker` accounts can read district/state `HealthState`s via `GET /api/hierarchical/states/:id` when `pincode` is empty; `facility_admin` accounts can modify district-wide `CapacityState` documents lacking `facilityId` and submit feedback on district/state `Intervention`s (`interventionController.js:129`).
- **Reproduction Steps:** Run `isScopeAuthorized()` with empty `assignedScope` for `state_officer` or call `GET /api/hierarchical/states/:id` as an `asha_worker` targeting a `HealthState` whose `spatialScope.pincode` is `""`.
- **Recommended Correction:** Remove geographic defaults from `models/user.js` `assignedScope` (default all to `""`), remove `|| "Uttar Pradesh"` fallback in `config/roles.js:170`, deny `asha_worker` when `targetScope.pincode` is empty, deny `facility_admin` capacity writes without matching `facilityId`, and verify intervention `targetLevel` / `assignedRoles` before allowing `facility_admin` feedback.

### AUD-04 (`HIGH`): `secondaryRoles` Filter Bypass in `listInterventions`
- **File & Function:** `controllers/interventionController.js` -> `listInterventions()` (`L31-34`).
- **Evidence:** `if (roles.every((r) => r === "asha_worker")) { filter.assignedRoles = "asha_worker"; }`. Synthetic check `getUserRoles({ role: 'user', secondaryRoles: ['asha_worker'] }).every(r => r === 'asha_worker')` evaluated to **`false`**.
- **Impact:** Users granted `asha_worker` via `secondaryRoles` alongside primary `role: "user"` bypass the `assignedRoles: "asha_worker"` restriction and view district/facility interventions within their pincode.
- **Reproduction Steps:** Authenticate with `{ role: "user", secondaryRoles: ["asha_worker"], assignedScope: { state: "Uttar Pradesh", district: "Agra", pincode: "282001" } }` and call `GET /api/hierarchical/interventions`.
- **Recommended Correction:** Check `if (getHighestRoleRank(req.user) <= ROLE_RANK.asha_worker)` instead of `roles.every(r => r === "asha_worker")`.

### AUD-12 (`HIGH`): Non-Atomic Audit Hash Chain, Error Swallowing & Verification Breakage
- **File & Function:** `services/audit/AuditLoggerService.js` -> `createAuditLoggerService().logAction()` & `anonymizeUserLogs()` (`L12-78`).
- **Evidence:**
  1. `logAction` reads `SystemStateModel.findOneAndUpdate({ key: LATEST_HASH_KEY }, ..., { new: false, upsert: true })`, hashes offline, runs an unchecked `SystemStateModel.updateOne({ key: LATEST_HASH_KEY, value: previousHash }, ...)` CAS update, and inserts `AuditLogModel.create(...)` regardless of `matchedCount === 0`.
  2. Catch block (`L55-59`) logs and suppresses errors, allowing privileged mutations (`INTERVENTION_DISPATCH`, `CAPACITY_UPDATE`, `FACILITY_CREATE`) to succeed unlogged if DB audit writes fail.
  3. `anonymizeUserLogs` mutates `actorId`, `ipAddress`, and `metadata` fields that were included verbatim inside the original SHA-256 `payload`, breaking offline integrity verification for all anonymized entries.
- **Impact:** Concurrent privileged operations fork the hash chain; audit persistence failures do not block/alert privileged writes; DPDP anonymization breaks forensic audit verification.
- **Recommended Correction:** Serialize hash-chain allocation inside a MongoDB transaction or Redis/Mongo sequence counter, fail/alert privileged admin writes if audit persistence fails, and hash pseudonymous immutable fields or store a redacted-field digest separately.

### AUD-13 (`HIGH`): Missing Input Validation on `/transform` and `/evidence/ingest` & Permissive Vital Bounds
- **File & Function:** `routes/hierarchicalRoutes.js` (`L53-54`), `validations/healthSchemas.js` (`L12-22`), `services/member/FamilyMemberService.js` (`L140-170`).
- **Evidence:** `POST /api/hierarchical/transform` and `POST /api/hierarchical/evidence/ingest` lack `validate(...)` Zod middleware; `POST /evidence/ingest` (`hierarchicalController.js:198-206`) passes caller-supplied `severityScore`, `confidenceWeight`, `sourceIdentifier`, and `payload` straight to persistence (allowing a `facility_admin` to forge diverse synthetic `diagnostic_lab` + `phc_clinic` signals in their pincode). Additionally, `healthRecordSchema` only enforces `.min(0)` on `heartRate`, `bloodSugar`, and `weight`, while `FamilyMemberService.normalizeHealthEntry` accepts values up to `200000` and unparsed string values for `bloodPressure`.
- **Recommended Correction:** Add Zod schemas for `/transform` and `/evidence/ingest` (restricting `sourceType` by role rank, clamping numeric bounds), enforce `^\d{2,3}/\d{2,3}$` and physiological ranges in `healthRecordSchema` & `FamilyMemberService`, and validate `updateMemberHealthSchema` equivalently.

### AUD-17 (`MEDIUM`): Import-Order HMAC Secret Hazard & Non-Constant-Time Token Comparison
- **File & Function:** `services/hierarchical/healthStateTransformer.js` (`L15-16`), `utils/fileUpload.js` (`L37-38`).
- **Evidence:** `NODE_HASH_SECRET` captures `process.env.HEALTH_SIGNAL_SALT || process.env.JWT_SECRET || "swastha-hierarchical-pseudonym-v1"` at ESM module load time (if any entrypoint/test loads `healthStateTransformer.js` before `dotenv` / `AppConfig`, the literal fallback secret is frozen). Separately, `verifySignedDownloadToken()` uses string `===` instead of `crypto.timingSafeEqual()`.
- **Recommended Correction:** Resolve `NODE_HASH_SECRET` inside a helper function at call time (`throw` in `production` if both `HEALTH_SIGNAL_SALT` and `JWT_SECRET` are unset) and compare fixed-length HMAC buffers with `crypto.timingSafeEqual()` in `fileUpload.js`.

### Security Architecture Verification Checklist
| Requirement Verified | Outcome | Notes |
|---|---|---|
| Every `/api/hierarchical/*` endpoint requires authentication (`401`) | **PASS** | `server.js:141` (`auth`) + `hierarchicalRoutes.js:43` (`router.use(auth)`) |
| Ordinary `role: "user"` blocked from admin portals/APIs (`403`) | **PASS** | Verified via `requirePermission(...)`, `isScopeAuthorized()`, `RoleProtectedRoute` |
| Unknown roles fail closed | **PASS** | `getUserRoles({ role: "super_hacker" })` -> `["user"]`, `isScopeAuthorized` -> `false` |
| Frontend `Navigation.jsx` + `App.jsx` role filtering | **PASS** | Mirrors backend `PERMISSIONS`; UX guard verified via `permissions.test.js` |
| Geographic scope immune to query/body tampering | **FAIL (AUD-03, AUD-04)** | Empty `assignedScope` default & missing target `pincode`/`facilityId` bypasses |
| No patient PII exposed in aggregated endpoints | **FAIL (AUD-05)** | Household vitals (`anomalyMetrics`) + 6-digit pincode exposed in `states`/`district/overview` |
| Audit logging cannot be bypassed | **FAIL (AUD-12)** | Exceptions swallowed silently; concurrent hash-chain race |

---

## 4. Health Pipeline Integrity Audit

### AUD-07 (`HIGH`): `PUT /api/members/:id` Bypasses Pipeline & History Truncates Beyond 365 Readings
- **File & Function:** `routes/members.js` (`L28-34`), `services/member/FamilyMemberService.js` (`updateHealth()` `L454-472`, `sanitizeHealthPayload()` `L183`).
- **Evidence:** While `POST /api/health/:memberId` invokes `MemberHealthService.create()` -> `processHouseholdVitalTelemetry()` (triggered uniformly for manual and BLE readings), `PUT /api/members/:id` (`FamilyMemberController.updateHealth`) calls `FamilyMemberService.updateHealth()`, which overwrites `member.health` directly without invoking `evidenceConvergenceEngine`. Furthermore, `sanitizeHealthPayload()` runs `sourceEntries.slice(0, 365)` on an unsorted/oldest-first array before sorting, so once a metric exceeds 365 snapshots, subsequent `mergeSnapshotIntoHealth()` saves silently discard the 366th reading (the most recent prior observation).
- **Impact:** Clients updating vitals via `PUT /api/members/:id` silently skip public-health signal generation, and active wearable/BLE users with >365 measurements suffer silent corruption of recent clinical trend history.
- **Recommended Correction:** Keep the **latest** 365 readings (sort descending first or `.slice(-365)` after chronological sort) in `sanitizeHealthPayload()`, and route `updateHealth()` diff snapshots through `processHouseholdVitalTelemetry()` (or deprecate bulk `PUT` overwrite).

### AUD-08 (`HIGH`): Default Household Geo-Tag (`"201306"`) Corrupts Regional Surveillance
- **File & Function:** `models/householdmodel.js` (`L30-39`), `services/hierarchical/evidenceConvergenceEngine.js` (`L106-115`, `L322-332`).
- **Evidence:** `householdSchema.location` defaults all newly registered households nationwide to `{ pincode: "201306", district: "Gautam Buddha Nagar", state: "Uttar Pradesh", ward: "Knowledge Park III" }`. If `household.location` is unset, `processHouseholdVitalTelemetry()` and `ingestEvidenceSignal()` also inject those same hardcoded defaults.
- **Impact:** Abnormal vital telemetry from unlocated households across any city in India is aggregated into Greater Noida (`201306`), causing false-positive local cluster signals and invalidating `isValidGeographicScope()` fail-closed behavior.
- **Recommended Correction:** Remove default district/pincode/state/coordinates from `householdmodel.js`, `evidenceConvergenceEngine.js`, and `healthStateTransformer.js`; return `{ status: "SKIPPED", reason: "UNLOCATED_HOUSEHOLD" }` when a user's household lacks a validated location.

### AUD-16 (`MEDIUM`): Case-Sensitive Convergence State Lookup & Global `.limit(30)` State Leak
- **File & Function:** `evidenceConvergenceEngine.js` (`evaluateCommunityConvergence()` `L245-251`), `controllers/hierarchicalController.js` (`getStateOverview()` `L426-447`).
- **Evidence:** `evaluateCommunityConvergence()` matches `EvidenceSignal`s using case-insensitive `normalizeGeoToken(district)`, then queries `HealthState.findOne({ ..., "spatialScope.district": district })` using raw un-normalized `district`, creating duplicate active community `HealthState`s if casing differs. In `getStateOverview()`, `Intervention.find({ status: ... }).limit(30)` queries **globally across all states** before filtering in Node JS (and permits records missing `targetScope.state` via `!inv.targetScope?.state`).
- **Recommended Correction:** Store normalized geo fields (`normalizedDistrict` / lowercase canonical district or case-exact normalized writes via `normalizeGeoToken`) and filter `"targetScope.state"` directly in MongoDB inside `getStateOverview()`.

### Pipeline Integrity Verification Summary
- **Manual + BLE emission via `POST /api/health/:memberId`:** Verified in `MemberHealthService.create()` (`L56-73`); personal vital save (`result.member.save()`) completes prior to `try/catch`-isolated telemetry emission.
- **Deduplication & Indexes:** `EvidenceSignal.js` declares `dedupKey: { type: String, unique: true, sparse: true, index: true }` and compound index `{ "spatialScope.pincode": 1, category: 1, timestamp: -1 }`. Identical replay with same `householdId`, `memberId`, `dateIso`, and normalized metrics collides on `dedupKey` (`code === 11000` caught idempotently). *Edge case:* re-submitting a corrected measurement under an **exact identical** ISO timestamp overwrites `FamilyMember.health` in place while retaining the prior `EvidenceSignal` and creating a second signal (`metrics` hash changed).
- **K-Anonymity Guard:** Verified `evaluateCommunityConvergence()` requires `signals.length >= 2`, `uniqueSources.length >= 2`, `uniqueIdentifiers.size >= 2`, and `confidence >= 0.35`, blocking single-source household signals from converging alone.

---

## 5. Clinical Safety Audit

### AUD-09 (`HIGH`): Pediatric False-Positives, Severe Hypoxia/Glucose Under-Banding & Missing Hypotension/Bradycardia Rules
- **Files & Functions:** `healthStateTransformer.js` (`classifyClinicalCategory()` `L76-111`, `computeSeverityScore()` `L113-155`, `getSeverityBand()` `L160-167`), `services/health/healthTrendService.js` (`buildFlags()` `L95-168`).
- **Evidence:**
  1. **Pediatric misclassification:** `normalized.weight < 25 || normalized.weight > 180` classifies any pediatric member weighing under `25 kg` (virtually all children aged 0–7 years) as `METABOLIC_CHRONIC` and adds `+0.2` to `severityScore`.
  2. **Severe acute vitals fail to reach `CRITICAL` (`>= 0.75`):** Base score is `0.1`. Isolated severe hypoxemia (`spO2 = 82%`) adds `+0.45` (`spO2 <= 90`) + `+0.15` (high trend flag) = **`0.70` (`HIGH`)**, failing to reach `CRITICAL` (`0.75`). Similarly, isolated hypertensive crisis (`195/110`) scores `0.1 + 0.45 + 0.15 = 0.70` (`HIGH`), and severe hypoglycemia (`38 mg/dL`) scores `0.1 + 0.35 + 0.15 = 0.60` (`HIGH`).
  3. **Omitted shock & bradycardia trend detection in `healthTrendService.js`:** `buildFlags()` checks hypertension (`>= 140/90`, `>= 180/120`) and tachycardia (`>= 120`) but contains **no checks for hypotension** (`systolic < 90`) **or bradycardia** (`heartRate < 50`). It also evaluates `bloodSugar >= 200` regardless of fasting vs postprandial state (misses fasting hyperglycemia `126–199 mg/dL` and severe Level 2 hypoglycemia `< 54 mg/dL`), and flags raw `Math.abs(weight.delta) >= 5` kg rather than age/baseline-normalized percentage shift.
- **Thresholds Requiring Qualified Clinical Review:** `weight < 25` pediatric stratification; `bloodSugar >= 220` vs ADA fasting (`>= 126`) / postprandial (`>= 200`) / Level 2 hypoglycemia (`< 54`); `spO2 < 92` / `<= 90` escalation to immediate `CRITICAL`; `heartRate < 50` & `systolic < 90` inclusion in `healthTrendService.js`; arbitrary numeric weights (`+0.15`..`+0.45`) in `computeSeverityScore()`.
- **Verification — ML Cannot Override Emergency Safeguards:** **VERIFIED (`PASS`).** In `services/ai/clinicalRulesEngine.js` (`reconcileMlWithRules()` `L164-225`), if `RED_FLAG_RULES` match (`ruleLevel === "EMERGENCY"`), ML predictions (`LOW_RISK`, `MEDIUM_RISK`, or offline `MODEL_NOT_READY`) are overridden (`finalLevel: "EMERGENCY"`, `finalTier: "EMERGENCY"`, `verdict: "OVERRIDDEN"`). ML `LOW_RISK` (`P < 0.20`) on `MODERATE` context rules keeps `finalLevel: "MODERATE"` and `finalTier: "DOCTOR"` without downgrading care tier. As verified in `swastha-ml-engine`, `spO2` is intentionally omitted from the 17-feature UCI proxy model (`RF Accuracy: 0.663`) and routed only to deterministic rules.

### AUD-18 (`LOW`): Critical HealthStates Gated on Capacity Deficit for Upward Escalation
- **File & Function:** `services/hierarchical/stateTransitionEngine.js` -> `evaluateStateTransitionLogic()` (`L36-84`).
- **Evidence:** `ESCALATE` triggers only when `(isHighRisk || isStrongConvergence) && isCapacityConstrained` (`capacityDeficit >= 0.40`), or extreme deficit `>= 0.70`. An acute `CRITICAL` outbreak (`severityScore = 1.0`) in an area whose recorded `capacityDeficit` is `< 0.40` evaluates to `MAINTAIN` rather than escalating upward.
- **Recommended Correction:** Require qualified clinical/public-health sign-off on an override threshold (`severityScore >= 0.85` -> unconditional upward escalation regardless of `capacityDeficit`).

---

## 6. DPDP, Account Deletion & S3/R2 Storage Audit

### AUD-05 (`HIGH`): Individual Household Health Telemetry Readable via Public-Health Endpoints
- **File & Function:** `controllers/hierarchicalController.js` (`sanitizeHealthStateForPublicView()` `L26-36`, `getDistrictOverview()` `L344-388`, `listHealthStates()` `L58-64`, `getHealthStateById()` `L75-93`).
- **Evidence:** `sanitizeHealthStateForPublicView` replaces `nodeId` with `"REDACTED_HOUSEHOLD_NODE"`, **but preserves raw `anomalyMetrics`** (`systolic`, `diastolic`, `bloodSugar`, `heartRate`, `spO2`, `weight`), `spatialScope.pincode`, `severityScore`, and exact `createdAt`/`updatedAt` timestamps on `individual` and `household` level `HealthState` docs returned by `/api/hierarchical/states`, `/states/:id`, and `/district/overview`.
- **Impact:** Correlating exact measurement timestamps, 6-digit pincode, and vital figures enables small-area re-identification by district/facility/ASHA consumers.
- **Recommended Correction:** Strip `anomalyMetrics` granular values or exclude `level: { $in: ["individual", "household"] }` raw records from `/district/overview` and non-household listings, exposing only converged `>= community` aggregates.

### AUD-11 (`HIGH`): AWS S3 Virtual-Hosted Signature Defect, Key Traversal Gap & Upload Orphan Risk
- **File & Function:** `services/storage/reportStorageService.js` (`signS3Request` `L51-116`, `buildPresignedGetUrl` `L121-169`, `buildReportObjectKey` `L175-178`, `storeReportObject` `L180-228`), `controllers/reportController.js` (`uploadReport` `L160-195`, `downloadReport` `L283-349`).
- **Evidence:**
  1. **Virtual-hosted AWS S3 incompatibility:** Synthetic test (`PROBE_7_VHOST_S3_URL`) confirmed `signS3Request` with endpoint `https://mybucket.s3.ap-south-1.amazonaws.com` signs `canonicalUri = /mybucket/a/b.pdf` and requests `https://mybucket.s3.ap-south-1.amazonaws.com/mybucket/a/b.pdf`, doubling the bucket name on virtual-hosted S3 URLs (works for Cloudflare R2 path-style endpoints, breaks AWS S3 virtual-hosted URLs and endpoints carrying custom base paths).
  2. **Missing path-traversal protection inside `reportStorageService`:** `PROBE_6_KEY_TRAVERSAL` confirmed `buildReportObjectKey({ ownerId: 'u1', householdId: null, storedFileName: '../evil.pdf' })` returns `reports/users/u1/../evil.pdf`. (`reportController` currently supplies UUID filenames, but `reportStorageService` fails to enforce key invariants independently.)
  3. **Upload orphan & missing integrity/presign usage:** `uploadReport()` pushes binaries to S3/R2 **before** `Report.create()`, with no compensating `deleteReportObject` on Mongoose failure. `downloadReport()` streams all binaries through Express RAM via `readReportBuffer()` without verifying `checksumSha256`, never using `buildPresignedGetUrl()`. Sending `x-amz-server-side-encryption: AES256` also requires configuring `OBJECT_STORAGE_SSE=none` on providers that reject AWS-specific SSE headers (e.g., certain MinIO/R2 setups).
- **Recommended Correction:** Support configurable path-style vs virtual-hosted bucket addressing cleanly, reject any `key` containing `..`, `\`, control chars, or leading `/`, wrap `Report.create()` failures in `try/catch` compensating `deleteReportObject()`, verify `checksumSha256` in `readReportBuffer()`, and redirect/stream appropriately when `s3_r2` direct presigned downloads are enabled.

### AUD-15 (`MEDIUM`): Non-Transactional DPDP Account Deletion & Retained ASHA `userId`
- **File & Function:** `services/account/accountPrivacyService.js` (`deleteUserAccountData()` `L180-237`), `controllers/hierarchicalController.js` (`submitAshaSurvey()` `L533`), `routes/account.js` (`L27-36`).
- **Evidence:** `deleteUserAccountData()` ignores S3/R2 object deletion failures (`catch` warn `L202-204`), runs destructive `AuditLog` anonymization before database deletions, and executes 19 collection `deleteMany`/`updateMany`/`User.deleteOne` calls via `Promise.all` outside a MongoDB ClientSession transaction. If `User.deleteOne` and `Session.deleteMany` succeed while another promise rejects, the user cannot re-authenticate to retry deletion and orphaned clinical/household data remains. Additionally, `submitAshaSurvey()` stores unhashed `String(req.userId)` in `EvidenceSignal.sourceIdentifier`, which `deleteUserAccountData()` does not scrub/pseudonymize. No audit event or re-authentication check protects `DELETE /api/account/me`.
- **Recommended Correction:** Execute MongoDB deletions/anonymizations inside a Mongoose transaction (`withTransaction`) where replica sets are used, persist pending S3 deletion jobs in a durable retry queue on storage errors, use keyed HMAC for ASHA `sourceIdentifier`, and require recent authentication / log `ACCOUNT_DELETE_REQUESTED` before purging `Session`s.

---

## 7. Notification and Scheduler Audit

### AUD-10 (`HIGH`): Multi-Instance Duplicate Delivery & UTC/IST Timezone Bug
- **Files & Functions:** `utils/reminderCron.js` (`runDueReminders` `L48-147`, `computeNextRun` `L10-44`), `jobs/trendAlerts.js` (`L125-174`), `jobs/weeklyDigest.js` (`L122-172`, `L23-30`).
- **Evidence:**
  1. **Single-process locks fail across multiple instances:** `isReminderCycleRunning`, `isTrendAlertsRunning`, and `isWeeklyDigestRunning` are plain process-local JS booleans (`let ... = false`). In any horizontal scale-out (`>= 2` Node instances or rolling container overlap during deploys), multiple backend instances execute `Reminder.find({ active: true, deletedAt: null, nextRunAt: { $lte: now } }).limit(200)` **simultaneously** and call `sendPush()` BEFORE `reminder.save()` advances `nextRunAt`. Even within one process, a crash after `sendPush()` causes duplicate re-delivery on restart. `trendAlerts.js` (`AIInsight.findOne` + `create`) and `weeklyDigest.js` (no weekly lock/timestamp) suffer identical multi-instance duplication races.
  2. **Timezone mismatch in `computeNextRun()`:** While `cron.schedule(..., { timezone: "Asia/Kolkata" })` uses IST, `computeNextRun()` calls `next.setHours(hh ?? 9, mm ?? 0, 0, 0)` using **process OS local timezone**. On the local Windows host (`TZ_OFFSET_MIN: -330` IST), synthetic test `PROBE_8_CRON_COMPUTE_NEXT_UTC` returned `2026-11-26T03:30:00.000Z` (`09:00 IST`), whereas on a standard `UTC` Render/Docker container (`TZ_OFFSET_MIN: 0`), `setHours(9, 0)` schedules reminders at `09:00 UTC` (`14:30 IST` — shifted **5.5 hours late**). Similarly, `weeklyDigest.js:29` (`toISOString().slice(0, 10)`) buckets health days by UTC midnight instead of IST.
  3. **`Once` reminder retries:** Failing pushes retry up to twice at +60s and then disable `reminder.active = false` without marking delivery failure state. `runDueReminders()` fetches `.limit(200)` without `.sort({ nextRunAt: 1 })`, risking starvation under backlog.
- **Recommended Correction:** Claim individual due reminders atomically via `Reminder.findOneAndUpdate({ _id, nextRunAt: { $lte: now }, $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] }, { $set: { lockUntil: leaseExpiry } })` (and Redis distributed lock / MongoDB job-lock collection for `weeklyDigest` & `trendAlerts` keyed by week/day), compute wall-clock times explicitly in `Asia/Kolkata` (`Intl.DateTimeFormat` / explicit UTC+05:30 math) instead of `Date.prototype.setHours()`, and sort due reminders ascending by `nextRunAt`.

### Verification Summary (`notificationController.js` & Cron Field Fix)
- `pushSubscriptions` plural schema field fixed consistently in `trendAlerts.js:138`, `weeklyDigest.js:134`, `notificationController.js:70-75`.
- Endpoint validation (`isValidPushSubscription`), atomic `$pull`/`$push` deduplication, opt-out check (`notificationsEnabled === false`), and `410`/`404` cleanup verified in `notificationController.js`.

---

## 8. Dependency Vulnerability Audit (AUD-02 CRITICAL / HIGH)

Notice GitHub's earlier banner (`201 vulnerabilities`) reflects GitHub's historical dependency graph scan across the default branch. Running live `npm audit --json` and `npm audit --omit=dev --json` directly against current lockfiles on `feat-hierarchical-health-intelligence` yielded the exact counts below:

### 8.1 Backend (`SwasthaParivar-Backend-main`) — `26` Total (`25` Runtime `--omit=dev`)
*Full: `2` critical, `9` high, `15` moderate, `0` low across `302` packages (`1` high dev-only).*  
*Runtime only (`--omit=dev`): `2` critical, `8` high, `15` moderate across `271` prod packages.*

| Package | Severity | Origin | Env | Exploitability / Exposure | Fix Status |
|---|---|---|---|---|---|
| `mongoose` (`^7.0.0`) | **CRITICAL** | **Direct** | **Runtime** | `$nor` sanitizeFilter NoSQL injection, `__proto__` path casting pollution, discriminator `__t` bypass (`<7.8.13`) | **Fix available** (patch to `7.8.13+` / `8.x` vetted) |
| `proxy-addr` (via `express@^4.18.2`) | **CRITICAL** | Transitive | **Runtime** | IP spoofing via IPv4-mapped IPv6 (`<2.0.8`); **`trust proxy: 1` is active in `server.js:73`** (affects IP rate limiting & audit `req.ip`) | **Fix available** |
| `axios` (`^1.19.0` -> `<1.20.0`) | **HIGH** | **Direct** | **Runtime** | Prototype pollution gadgets, ReDoS (`fromDataURI` / `shouldBypassProxy`), SSRF (`maxRedirects: 0`) | **Fix available** (`>=1.20.0`) |
| `multer` (`^2.1.1`) | **HIGH** | **Direct** | **Runtime** | Multipart field-name DoS & async `fileFilter` size-limit race (`<2.5.0`); `upload.single("file")` active on `/api/reports/upload` | **Fix available** (`>=2.5.0`) |
| `zod` (`^4.4.3`) | **HIGH** | **Direct** | **Runtime** | Memory exhaustion on oversized constrained collections (`<4.6.6`); active across validation middleware | **Fix available** (`>=4.6.6`) |
| `body-parser`, `path-to-regexp`, `qs` (via `express`) | **HIGH / MOD** | Transitive | **Runtime** | Compressed trailing-byte DoS, route parameter ReDoS, `qs` arrayLimit DoS (`express.json` / `urlencoded` active) | **Fix available** |
| `follow-redirects` (via `axios`) | **HIGH** | Transitive | **Runtime** | Cross-origin credential header leak on redirects (`<1.16.1`) | **Fix available** |
| `@sentry/node` (`^10.45.0`) + `@opentelemetry/*` | **MODERATE** | **Direct** + Trans | **Runtime** | W3C Baggage memory DoS / log & span DB-user attribute exposure | **Fix available** |
| `morgan` (`^1.10.0`) | **MODERATE** | **Direct** | **Runtime** | Log injection (`<1.12.1`) | **Fix available** |
| `nodemon` subtree (`brace-expansion` / `minimatch`) | HIGH | Transitive | **Dev only** | CLI file-watching globs; non-production | Fix available |

### 8.2 Frontend (`SwasthaParivar-Frontend-main`) — `53` Total (`37` Runtime `--omit=dev`)
*Full: `2` critical, `29` high, `16` moderate, `6` low across `1075` packages.*  
*Runtime listed (`--omit=dev`): `2` critical, `19` high, `11` moderate, `5` low across `386` prod packages (16 entries dev/build-only in `vite`, `eslint`, `rollup`, `postcss`, `@babel/*`).*

| Package | Severity | Origin | Env | Exploitability / Exposure | Fix Status |
|---|---|---|---|---|---|
| `jspdf` (`^3.0.4`) & `jspdf-autotable` (`^5.0.2`) | **CRITICAL** | **Direct** | **Runtime (Browser)** | Client-side PDF object/JS injection, HTML new-window injection, DoS (`<=4.2.0`) when generating PDF share packets if untrusted text isn't stripped | **Major upgrade required** (`jspdf@^4.2.1`) |
| `react-router-dom` (`^7.9.6`) -> `react-router` | **HIGH** | **Direct** + Trans | **Runtime (Browser)** | Backslash/protocol-relative open redirect & route matching DoS (`<7.18.0`); SSR-only constructor gadgets non-exploitable in SPA | **Fix available** (`>=7.18.0`) |
| `axios` (`^1.13.2`) | **HIGH** | **Direct** | **Runtime (Browser)** | Client-side prototype pollution / `formDataToJSON` DoS (`<1.20.0`) | **Fix available** |
| `dompurify` (via `jspdf` / markdown stack), `fflate` | **MODERATE** | Transitive | **Runtime (Browser)** | Mutation-XSS (`<3.4.17`) & ZIP64 DoS | **Fix available** |
| `serviceworker-webpack-plugin` (`^1.0.2`) subtree (`webpack`, `watchpack`, `chokidar`, `serialize-javascript`, `terser-webpack-plugin`, `crypto-browserify`, `yaml`, etc.) | HIGH / MOD / LOW | Misplaced **`dependencies`** | **Unused in Vite** | Listed in `dependencies` instead of removed; Vite uses `public/sw.js` + `vite-plugin-pwa`, not Webpack | **Remove package cleanly** |
| `vite` (`^7.2.4`), `vite-plugin-pwa` (`^1.2.0`), `rollup`, `postcss`, `baseline-browser-mapping` | HIGH / MOD | Direct + Trans | **Dev / Build only** | Vite dev-server WebSocket/`fs.deny` Windows bypasses only affect local `vite dev` if exposed to untrusted browsers; not shipped in `dist/` | `vite` fix available; `vite-plugin-pwa` major `1.1.0` reported by npm |

### 8.3 Python (`swastha-ml-engine`)
- `pip-audit` is **not installed** in the local Python environment, so automated CVE database matching did not run against PyPI advisories.
- Verified current installed runtime versions (`python -m pip show`): `fastapi 0.139.0`, `starlette 1.3.1`, `uvicorn 0.51.0`, `pydantic 2.13.4`, `scikit-learn 1.8.0`, `pandas 2.3.3`, `numpy 2.4.3`, `joblib 1.5.3`, `requests 2.34.2`, `python-multipart 0.0.32`, `h11 0.16.0`. All sit on recent releases, though automated `pip-audit` must run in CI with pinned `requirements.txt` versions (`==`).

### 8.4 Recommended Safe Upgrade Plan
1. Remove unused `serviceworker-webpack-plugin` from frontend `package.json` (`dependencies`) to eliminate ~15 false-runtime Webpack advisories cleanly.
2. Apply targeted non-major runtime updates first and verify regression tests: backend `axios@^1.20.0`, `multer@^2.5.0`, `zod@^4.6.6`, `proxy-addr` lockfile refresh, `mongoose@^7.8.13` (verify Mongoose 7 tests pass cleanly); frontend `react-router-dom@^7.18.0`, `axios@^1.20.0`, `vite` latest 7.x patch.
3. Evaluate `jspdf@^4.2.1` + `jspdf-autotable` in a dedicated branch against Doctor Share PDF generation (`doctorSharePdf`), verifying output & CSP safety before merging.

---

## 9. Production Integration Testing Results

| Service / Target | Verification Status | Observed Evidence / Gap |
|---|---|---|
| **FastAPI ML Engine (`swastha-ml-engine`)** | **VERIFIED (Local Live HTTP)** | Started real `uvicorn app.main:app` (`127.0.0.1:18767`): `GET /health` returned `UP`, `modelsLoaded: True`, `v2.6.0-production-leak-free-audited`; `POST /api/v1/predict` returned `HIGH_RISK` (`calibratedProbability: 0.9897`, `29.039 ms`); invalid schema rejected HTTP `422`; `python -m pytest -v` `6 passed`. |
| **MongoDB** | **`NOT VERIFIED`** | `MONGO_URI` present in `.env`, but no isolated staging/test MongoDB connection tested (backend `npm test` mocks Mongoose models; `Deduplication` unique sparse index and `Account` deletion queries unverified against live `mongod`). |
| **Redis** | **`NOT VERIFIED`** | `REDIS_URL` absent in backend `.env`; `utils/redis.js` falls back to in-memory rate limiting (`rateLimiter.js`). |
| **S3 / Cloudflare R2 Storage** | **`NOT VERIFIED`** | `OBJECT_STORAGE_ENDPOINT` and `S3_ENDPOINT` unset in `.env`; tested only with mock `fetchImpl`. Live AWS S3 virtual-hosted request is confirmed broken by inspection (`AUD-11`). |
| **Web Push (VAPID / Browser Push)** | **`NOT VERIFIED`** | `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` exist in `.env`, but end-to-end push delivery to FCM/Mozilla/Apple push endpoints not executed (`notificationController.js` tested with mock transport only). |
| **JWT Refresh Flow (End-to-End)** | **`NOT VERIFIED` (Live HTTP)** | Verified logic in `AuthService.js`, `apiHelpers.js`, `api.test.js` (`3 pass`), not live HTTP cookie rotation across Render/Vercel origins. |
| **Vercel Frontend Build & Lint** | **PARTIAL (`vite build` PASS / `eslint .` FAIL)** | `vite build` (`BypassSandbox: true`) compiled `4572` modules (`9.92s`), while `eslint .` (`npm run lint`) **FAILED** (`public/sw.js:149` `'e' is defined but never used`). Live Vercel deployment **`NOT VERIFIED`**. |
| **Render Backend Service** | **`NOT VERIFIED`** | Node `npm run check` and `npm test` (`67 pass, 0 fail, 1 skipped` mocked unit tests) ran locally; live Render deployment, health probe, and multi-worker cron behavior **`NOT VERIFIED`**. |

### Pre-Live Integration Verification Checklist
- Provision staging `MONGO_URI` + `REDIS_URL` + `ENCRYPTION_KEYS` + `HEALTH_SIGNAL_SALT` + private R2/S3 bucket + Render/Vercel preview deploy.
- Verify Mongo `db.evidencesignals.getIndexes()` includes `dedupKey_1` (`unique: true, sparse: true`).
- Execute live `POST /api/auth/login` -> expired access token -> `POST /api/auth/refresh` cookie rotation across actual frontend/backend CORS origins.
- Verify live `PUT` / `GET` / `DELETE` against real S3 and Cloudflare R2 buckets, live Web Push subscription & `410 Gone` pruning, and concurrent 2-instance reminder execution.

---

## 10. Required Database & Environment Migrations Before Deployment

1. **Mandatory `ENCRYPTION_KEYS` Provisioning (AUD-06):** Generate and set versioned `ENCRYPTION_KEYS="V1:<64 hex chars>"` in staging/production before any encrypted writes; audit existing `Report` documents encrypted under ephemeral runtime keys (cannot be recovered if prior server key was lost).
2. **User Role & `assignedScope` Normalization Backfill (AUD-03):** Inspect all existing `User` documents for deprecated role labels and backfilled default `"Gautam Buddha Nagar"` / `"201306"` values; clear default `assignedScope` from `user` accounts and populate verified `state` / `district` / `pincode` / `facilityId` on genuine field/district/state operators.
3. **Household Location Backfill (AUD-08):** Identify `Household` docs stamped with default `location.pincode: "201306"` / `"Knowledge Park III"` that were never explicitly provided by the resident, and re-prompt/nullify unverified coordinates prior to enabling population aggregation.
4. **ASHA Evidence Identifier Pseudonymization (AUD-15):** Migrate raw `User._id` strings in existing `EvidenceSignal.sourceIdentifier` (`sourceType: "asha_worker"`) to keyed HMAC pseudonyms (`ASHA-<hmac>`).
5. **Legacy `Report.fileBuffer` Backfill & Indexes:** Ensure `EvidenceSignal` unique sparse index builds cleanly, and run a background script migrating `storageProvider: "mongodb_buffer"` blobs to private `s3_r2` storage.

---

## 11. Prioritized Corrective Action Plan

1. **P0 (Immediate Security & Privacy Blockers):**
   - Fix `exportUserAccountData()` (`AUD-01`) to isolate private household member profiles/reports and respect `sharingPreferences.visibility`.
   - Remove default `assignedScope` strings from `models/user.js` and fail closed in `config/roles.js` (`AUD-03`) for empty state/pincode/facility targets; fix `interventionController.js` `secondaryRoles` check (`AUD-04`) and strip granular household vitals from public `HealthState` listings (`AUD-05`).
   - Provision persistent `ENCRYPTION_KEYS` and reject production boot without it (`AUD-06`).
2. **P0 (Critical Clinical & Data Integrity):**
   - Fix `FamilyMemberService.sanitizeHealthPayload()` tail slicing (`slice(-365)`) and wire `PUT /api/members/:id` (`AUD-07`), remove default `"201306"` household contamination (`AUD-08`), add Zod schemas for `/transform`, `/evidence/ingest`, and tighter physiological bounds (`AUD-13`).
   - Obtain clinical sign-off and adjust `healthStateTransformer.js` & `healthTrendService.js` thresholds (`weight < 25` pediatric guard, `spO2 <= 90` / critical hypoglycemia / hypertensive crisis -> `CRITICAL`, hypotension & bradycardia trend flags) (`AUD-09`).
3. **P1 (Storage, Multi-Instance Cron & CI Lint):**
   - Resolve `public/sw.js` ESLint failure (`AUD-14`) so `npm run lint` passes.
   - Fix `reportStorageService.js` virtual-hosted S3 canonical URL/key validation + orphan upload cleanup + checksum check (`AUD-11`).
   - Add atomic MongoDB/Redis distributed locking and explicit `Asia/Kolkata` timezone scheduling in `reminderCron.js`, `trendAlerts.js`, and `weeklyDigest.js` (`AUD-10`), plus transactional audit & erasure improvements (`AUD-12`, `AUD-15`).
4. **P1 / P2 (Dependencies & Live Staging):**
   - Patch critical/high runtime npm dependencies (`mongoose@^7.8.13`, `proxy-addr`, `axios@^1.20.0`, `multer@^2.5.0`, `zod@^4.6.6`, `react-router-dom@^7.18.0`, `jspdf@^4.2.1`), remove `serviceworker-webpack-plugin`, pin Python `requirements.txt` with `pip-audit` (`AUD-02`, `AUD-19`).
   - Execute full staging integration test suite against live MongoDB, Redis, S3/R2, Web Push, Vercel, and Render instances before moving from `NOT READY` to `READY FOR LIMITED PILOT`.

---

## 12. Post-Audit Remediation Verification Addendum

Following user approval, all `AUD-01` through `AUD-19` code, security, pipeline, clinical rule, cron, storage, ESLint, and critical/high runtime dependency blockers were implemented and re-verified on branch `feat-hierarchical-health-intelligence`:

### Updated Post-Fix Verification Matrix
- **Security & Privacy Fixes Verified:**
  - `AUD-01`: `accountPrivacyService.js` (`buildAuthorizedMemberScopeQuery`, `isMemberExportableByUser`, `exportUserAccountData`) restricts personal exports to user-owned/linked/managed records excluding `"private"` profiles and unrelated adults' reports; `deleteUserAccountData` erases subsidiary records prior to removing `Session`/`User`, and ASHA `sourceIdentifier` now uses HMAC `createPseudonymousNodeId("ASHA", userId)`.
  - `AUD-03`, `AUD-04`, `AUD-05`: Removed hardcoded `"Uttar Pradesh"`/`"Gautam Buddha Nagar"`/`"201306"` schema defaults on `User.assignedScope` and `Household.location`; `isScopeAuthorized()` enforces strict pincode/facility/state matching; `interventionController.js` uses `getHighestRoleRank`; `hierarchicalController.js` excludes raw `individual`/`household` vitals from public overview listings (`sanitizeHealthStateForPublicView`).
  - `AUD-12`, `AUD-13`, `AUD-17`: Added Zod schemas for `/transform`, `/evidence/ingest`, and tightened vital bounds (`healthSchemas.js`, `FamilyMemberService`); fixed `AuditLog.js` enum + optimistic CAS hash-chain retry with non-PII `actorRef`; replaced static `NODE_HASH_SECRET` with runtime check (`healthStateTransformer.js`) and `timingSafeEqual` in `fileUpload.js`.
- **Pipeline, Clinical, Storage & Scheduler Fixes Verified:**
  - `AUD-06`–`AUD-09`, `AUD-16`, `AUD-18`, `AUD-19`: Fail-fast `ENCRYPTION_KEYS` requirement in `production`; newest-365 preservation (`slice(-365)`) + `PUT /api/members/:id` signal emission; pediatric `<25 kg` age guard (`age >= 12`); `CRITICAL` escalation on isolated `spO2 <= 90`, `systolic >= 180 / <= 80`, `glucose <= 54 / >= 350`, `heartRate <= 40 / >= 150`; hypotension & bradycardia trend flags; `severityScore >= 0.85` unconditional escalation; `HouseholdService` `spO2` metric support.
  - `AUD-10`, `AUD-11`: `reportStorageService.js` supports virtual-hosted S3 + path-style R2, rejects `..` path traversal keys, verifies `checksumSha256`, and rolls back orphan S3 uploads in `reportController.js`. `reminderCron.js`, `weeklyDigest.js`, and `trendAlerts.js` enforce explicit `Asia/Kolkata` (`UTC+05:30`) wall-clock computation and Redis/MongoDB atomic claiming.
- **Automated Verification After Final Code Edits:**
  - **Backend:** `npm run check` (`0`); `npm test` -> **68 pass, 0 fail, 1 skipped** (`69` tests across `7` suites; pre-existing private `#applyDecay` skip).
  - **Backend Dependencies (`npm audit`):** Reduced from `26` (`2` critical, `9` high, `15` moderate) to **1 moderate (`qs` under Express 4; `0` critical, `0` high)**.
  - **Frontend (`npm run lint` / build / unit):** `eslint .` -> **0 errors, 0 warnings**; `node --test src/lib/...` -> **10 pass, 0 fail**; `vite build` -> **`4580` modules built in `18.25s`**; `jspdf@^4.2.1` + `jspdf-autotable` live PDF check (`3940` bytes).
  - **Frontend Dependencies:** Uninstalled unused `serviceworker-webpack-plugin`, applied `npm audit fix` + `jspdf@^4.2.1`: reduced total advisories from `53` to **4 dev-only moderate**, and **`npm audit --omit=dev` reports `0` runtime vulnerabilities (`0` critical, `0` high, `0` moderate, `0` low)**.
  - **ML Engine:** `python -m pytest -v` -> **6 passed** in `5.24s`.

### Updated Readiness Status: **`READY FOR STAGING`**
All identified code, RBAC, clinical safety, scheduler timezone/multi-instance lock, ESLint, and critical/high dependency blockers are resolved. Final promotion to live production pilot still requires running the Section 9/10 live-infrastructure verification suite against actual **MongoDB**, **Redis**, **private S3/R2**, **Web Push**, **Vercel**, and **Render** environments, plus setting `ENCRYPTION_KEYS` and executing user/household location migrations.
