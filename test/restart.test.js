import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { app, boot, dir, exited, fake, ledgerFile, listen, near, sleep, start, state } from "./harness.js";

test("stopping the server ends the session, and costs survive a restart", async () => {
  const s = await start({});
  await listen(s.id);
  await sleep(200);
  const closes = fake.closes;
  app.kill("SIGTERM");
  await exited();
  assert.equal(fake.closes, closes + 1);
  const saved = JSON.parse(readFileSync(ledgerFile, "utf8"));
  await boot();
  near((await state()).cost.totalEur, saved.totalUsd * 0.95);
});

test("a session left open by a crash is ended and booked on the next start", async () => {
  const s = await start({});
  await listen(s.id);
  const { conversations } = (await state()).cost;
  app.kill("SIGKILL");
  await exited();
  const closes = fake.closes;
  await boot();
  await sleep(500);
  assert.equal(fake.closes, closes + 1);
  assert.equal((await state()).cost.conversations, conversations + 1);
});

test("a damaged cost file stops the app instead of resetting the budget", async () => {
  const file = join(dir, "bad.json");
  writeFileSync(file, "{oops");
  const p = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: 0, LEDGER_FILE: file } });
  assert.notEqual(await new Promise((r) => p.once("exit", r)), 0);
});
