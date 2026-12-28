import test from "node:test";
import assert from "node:assert/strict";
import { createThreatScoreService } from "../services/security/ThreatScoreService.js";

test("decays an existing score before adding events and revokes sessions at the threshold", async () => {
  let saves = 0;
  const account = {
    userId: "example", currentScore: 100, history: [],
    lastDecayAt: new Date(Date.now() - 48 * 3600000),
    async save() { saves++; },
  };
  const revoked = [];
  const service = createThreatScoreService({
    ThreatScoreModel: { findOne: async () => account },
    SessionModel: { updateMany: async (filter) => revoked.push(filter) },
    securityConfig: { threatThresholds: { autoSuspendThreshold: 100, stepUpAuthThreshold: 50 } },
    loggerInstance: { warn() {}, info() {} },
  });
  await service.applyScoreDelta(account.userId, 5, "first");
  assert.equal(account.currentScore, 30);
  assert.equal(revoked.length, 0);
  await service.applyScoreDelta(account.userId, 80, "second");
  assert.equal(account.currentScore, 100);
  assert.equal(saves, 2);
  assert.deepEqual(revoked, [{ userId: account.userId, revokedAt: null }]);
});
