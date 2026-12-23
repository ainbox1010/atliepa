import assert from "node:assert/strict";
import { test } from "node:test";
import { fake, listen, post, start, state } from "./harness.js";

test("without a final report the cost is booked as an estimate", async () => {
  fake.answerClose = false;
  const s = await start({});
  const hangUp = await listen(s.id);
  await post("/api/stop", {});
  hangUp();
  fake.answerClose = true;
  const { cost } = await state();
  assert.equal(cost.last.confirmed, false);
  assert.equal(cost.unconfirmed, 1);
});
