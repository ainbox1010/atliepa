// Starts the real server against a simulated OpenAI. Costs nothing.
// Each test file gets its own server, port and cost file, so files run in parallel.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { WebSocketServer } from "ws";

export const KEY = "sk-test-not-a-real-key";
export const fake = { created: [], closes: 0, attaches: 0, usage: 3, answerClose: true, status: 201, socket: null };
const upstream = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  fake.created.push({ auth: req.headers.authorization, body: JSON.parse(body) });
  res.writeHead(fake.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(fake.status === 201
    ? { session: { id: `live_${fake.created.length}` }, transport: { type: "webrtc", sdp: "v=0 answer" } }
    : { error: { message: `Incorrect API key provided: ${KEY}` } }));
});
new WebSocketServer({ server: upstream }).on("connection", (ws) => {
  fake.attaches++;
  fake.socket = ws;
  ws.on("message", (m) => {
    if (JSON.parse(m).type !== "session.close") return void (fake.lastCommand = JSON.parse(m));
    fake.closes++;
    if (fake.answerClose) ws.send(JSON.stringify({ type: "session.closed", reason: "close_requested", usage: { seconds: fake.usage } }));
  });
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));

export const dir = mkdtempSync(join(tmpdir(), "atliepa-"));
export const ledgerFile = join(dir, "ledger.json");
const PORT = await new Promise((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
export const origin = `http://localhost:${PORT}`;
export let app, log = "";
export async function boot() {
  app = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT, LEDGER_FILE: ledgerFile, OPENAI_API_KEY: KEY, OPENAI_BASE_URL: `http://127.0.0.1:${upstream.address().port}/v1` },
  });
  app.stdout.on("data", (d) => (log += d));
  app.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 50; i++) { if (await fetch(origin + "/api/state").catch(() => null)) return; await sleep(100); }
  throw new Error("server did not start: " + log);
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const exited = () => new Promise((r) => app.once("exit", r));
export const post = async (path, body, headers = { Origin: origin }) => {
  const res = await fetch(origin + path, { method: "POST", headers, body: JSON.stringify(body) });
  return { status: res.status, ...(await res.json()) };
};
export const state = async () => (await fetch(origin + "/api/state")).json();
export const start = (settings) => post("/api/start", { sdp: "v=0 offer", settings });
export const listen = async (id) => { const c = new AbortController(); await fetch(`${origin}/api/events?id=${id}`, { signal: c.signal }); return () => c.abort(); };
export const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} should be ${b}`);
export const RATE = (0.05 / 60) * 0.95;

after(() => { app?.kill("SIGKILL"); upstream.closeAllConnections(); upstream.close(); });
await boot();
