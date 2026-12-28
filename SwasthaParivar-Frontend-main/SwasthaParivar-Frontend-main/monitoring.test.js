import recipes from "./src/data/remedies.js";
import { buildCatalog, buildRemedyContext } from "./src/lib/remedyInsights.js";
import test from "node:test";
import assert from "node:assert/strict";
import { connectPulse, readPulse } from "./src/lib/heartSensor.js";
import { dailyPairs, trainPulse, pulseError } from "./src/lib/pulseModel.js";

const bytes = (...values) => new DataView(Uint8Array.from(values).buffer);

test("heart rate decode supports either byte width, rejects contact loss and truncated values", () => {
  assert.equal(readPulse(bytes(0, 71)), 71);
  assert.equal(readPulse(bytes(7, 1, 1)), 257);
  assert.equal(readPulse(bytes(4, 80)), null);
  assert.equal(readPulse(bytes(1, 70)), null);
  assert.equal(readPulse(bytes(0, 0)), null);
});

test("disconnect removes the pulse handler and terminates the connection", async () => {
  const stream = new EventTarget();
  stream.startNotifications = async () => {};
  stream.value = bytes(0, 83);
  const device = new EventTarget();
  device.gatt = {
    connected: true, disconnect() { this.connected = false; },
    connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => stream }) }),
  };
  const current = new AbortController();
  const received = [];
  await connectPulse({requestDevice: async () => device}, current.signal, (v) => received.push(v), () => {});
  stream.dispatchEvent(new Event("characteristicvaluechanged"));
  current.abort();
  stream.dispatchEvent(new Event("characteristicvaluechanged"));
  assert.deepEqual(received, [83]);
  assert.equal(device.gatt.connected, false);
});

test("local model learns from consecutive days and emits only two coefficients and a count", () => {
  const rows = [1,1,2,3,4,5,9].map((day, i) => ({date:"2025-01-0"+day,value:70 + 2*i}));
  const pairs = dailyPairs(rows);
  assert.deepEqual(pairs[0], [0.71, 0.74]);
  assert.equal(pairs.length, 4);
  const local = trainPulse(pairs, [0, 0]);
  assert.deepEqual(Object.keys(local), ["weights","samples"]);
  assert.ok(+pulseError(pairs, local.weights) < +pulseError(pairs, [0, 0]));
  assert.equal(trainPulse([], [0, 0]), null);
});

test("recipe search uses stable unique links and avoids unrelated or excluded recipes", () => {
  assert.equal(new Set(recipes.map(item => item.id)).size, recipes.length);
  const context = buildRemedyContext([{ _id: "a", age: 35, name: "Example" }]);
  assert.ok(buildCatalog(recipes, context, "cough").some(item => item.id === "tulsi-ginger-comfort-brew"));
  assert.equal(buildCatalog(recipes, context, "qzzzzzzzz").length, 0);
  const excluded = buildRemedyContext([{ _id: "b", age: 35, name: "Other", allergies: ["ginger"] }]);
  const results = buildCatalog(recipes, excluded, "cough");
  assert.ok(results.every(recipe => !recipe.ingredients.some(ingredient => /ginger/i.test(ingredient))));
});
