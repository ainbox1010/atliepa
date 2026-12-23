import assert from "node:assert/strict";
import { test } from "node:test";
import { composeInstructions, validateSettings } from "../public/prompt.js";
import { KEY, fake, listen, log, near, origin, post, RATE, sleep, start, state } from "./harness.js";

test("prompt, voice, language and timing reach the API; the key stays on the server", async () => {
  const s = await start({ instructions: "Be a pirate.", voice: "cedar", language: "ru", eagerness: "high", interruption: "tolerant" });
  assert.equal(s.status, 201);
  const { auth, body } = fake.created.at(-1);
  assert.equal(auth, `Bearer ${KEY}`);
  assert.match(body.session.instructions, /^Be a pirate\./);
  assert.match(body.session.instructions, /Speak Russian/);
  assert.equal(body.session.audio.output.voice, "cedar");
  assert.equal(body.session.speech_eagerness, "high");
  assert.equal(body.session.store, false);
  assert.ok(!JSON.stringify(s).includes(KEY));
  const hangUp = await listen(s.id);
  assert.equal((await start({})).status, 409, "only one paid session at a time");
  await post("/api/stop", {});
  hangUp();
  assert.equal(fake.closes, 1);
  const { cost } = await state();
  near(cost.last.eur, 15 * RATE); // 3 s of usage is billed as the 15 s minimum
  assert.equal(cost.last.confirmed, true);
});

test("a delegation request is answered, since there is no backend", async () => {
  const s = await start({});
  const hangUp = await listen(s.id);
  await sleep(200);
  fake.socket.send(JSON.stringify({ type: "session.delegation.created", delegation: { id: "item_1" } }));
  await sleep(100);
  assert.equal(fake.lastCommand.delegation_id, "item_1");
  await post("/api/stop", {});
  hangUp();
});

test("a rejected key is explained without leaking it, and costs nothing", async () => {
  const before = (await state()).cost.totalEur;
  fake.status = 401;
  const s = await start({});
  fake.status = 201;
  assert.equal(s.status, 502);
  assert.ok(!s.error.includes("sk-"));
  near((await state()).cost.totalEur, before);
  assert.ok(!log.includes(KEY));
});

test("other websites and bad input are refused", async () => {
  assert.equal((await post("/api/start", {}, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await post("/api/start", {}, {})).status, 403);
  assert.equal((await start({ voice: "nobody" })).status >= 400, true);
  assert.equal((await post("/api/budget", { budgetEur: -1 })).status, 400);
  assert.equal((await fetch(origin + "/..%2f.env")).status, 404);
  assert.equal((await fetch(origin + "/.env")).status, 404);
});

test("settings left to the user's own instructions add nothing", () => {
  const text = composeInstructions(validateSettings({ backchannel: "custom", interruption: "custom", silence: "custom" }));
  assert.ok(!/Backchannel policy|Interruption policy|Silence policy/.test(text));
});
