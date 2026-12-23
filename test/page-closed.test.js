import assert from "node:assert/strict";
import { test } from "node:test";
import { fake, listen, sleep, start, state } from "./harness.js";

test("closing the page ends the session", async () => {
  const closes = fake.closes;
  const s = await start({});
  (await listen(s.id))();
  await sleep(5600);
  assert.equal(fake.closes, closes + 1);
  assert.equal((await state()).busy, false);
});
