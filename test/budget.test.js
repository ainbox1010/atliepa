import assert from "node:assert/strict";
import { test } from "node:test";
import { fake, listen, near, post, RATE, sleep, start, state } from "./harness.js";

test("usage near the budget ends the session, and an exhausted budget blocks a new one", async () => {
  const before = (await state()).cost.totalEur;
  await post("/api/budget", { budgetEur: before + 0.2, marginEur: 0.1 });
  fake.usage = 130;
  const s = await start({});
  const hangUp = await listen(s.id);
  await sleep(200);
  fake.socket.send(JSON.stringify({ type: "session.usage.updated", usage: { seconds: 60 } }));
  await sleep(200);
  assert.equal((await state()).busy, true, "still under the limit");
  fake.socket.send(JSON.stringify({ type: "session.usage.updated", usage: { seconds: 130 } }));
  await sleep(300);
  hangUp();
  const now = await state();
  assert.equal(now.busy, false);
  near(now.cost.totalEur, before + 130 * RATE);
  const calls = fake.created.length;
  assert.equal((await start({})).status, 402);
  assert.equal(fake.created.length, calls, "nothing was sent to OpenAI");
  await post("/api/budget", { budgetEur: 10 });
  fake.usage = 3;
});
