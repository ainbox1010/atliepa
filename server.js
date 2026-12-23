import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { MIN_BILLED_SECONDS, MODEL } from "./config.js";
import { Conversation } from "./conversation.js";
import { Ledger } from "./ledger.js";
import { createSession } from "./live.js";
import { validateSettings } from "./public/prompt.js";

const root = dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4310);
const PAGE_LOST_MS = 5000;
const ledger = new Ledger(process.env.LEDGER_FILE || join(root, "data", "ledger.json"));

// Read on every start, so a key added to .env works without restarting.
function apiKey() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
  try { return parseEnv(readFileSync(join(root, ".env"), "utf8")).OPENAI_API_KEY?.trim() || ""; } catch { return ""; }
}

let current = null; // the one running conversation
let starting = false;
let listener = null; // the page that owns it (server-sent events)
let pageLostTimer = null;

const state = () => ({
  model: MODEL,
  hasKey: Boolean(apiKey()),
  busy: Boolean(current || starting),
  sessionId: current?.id ?? null,
  closing: Boolean(current?.closing),
  seconds: current ? (Date.now() - current.startedAt) / 1000 : null,
  cost: ledger.summary(current ? current.seconds : null),
});

const emit = (type, data) => listener?.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

function track(options) {
  current = new Conversation({
    ...options, ledger,
    onUpdate: () => emit("state", state()),
    onEnd: (result) => {
      current = null;
      clearTimeout(pageLostTimer);
      emit("ended", { ...result, state: state() });
      console.log(`Conversation ended (${result.reason}), usage ${result.confirmed ? "confirmed" : "estimated"}.`);
    },
  });
  return current;
}

// If the page disappears, nobody is listening any more, so stop paying.
function watchForPage(id) {
  clearTimeout(pageLostTimer);
  pageLostTimer = setTimeout(() => {
    if (current?.id === id && !listener) current.end("page_closed");
  }, PAGE_LOST_MS);
}

async function start(body) {
  if (current || starting) throw httpError(409, "A conversation is already running. Stop it first.");
  const settings = validateSettings(body.settings);
  if (typeof body.sdp !== "string" || !body.sdp.startsWith("v=")) throw httpError(400, "The browser did not send a connection offer.");
  const key = apiKey();
  if (!key) throw httpError(503, "No API key yet. Add OPENAI_API_KEY to the .env file in the Atliepa folder.");
  if (!ledger.summary().canStart) throw httpError(402, "The testing budget is used up. Raise it under Budget to continue.");
  starting = true;
  const startedAt = Date.now();
  try {
    const session = await createSession(key, settings, body.sdp);
    track({ id: session.id, apiKey: key, startedAt });
    watchForPage(session.id);
    return session;
  } catch (e) {
    // The outcome is unknown, so book the minimum charge rather than nothing.
    if (e.mayHaveStarted) ledger.finish(MIN_BILLED_SECONDS, false);
    throw httpError(502, e.message);
  } finally {
    starting = false;
  }
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

async function readJson(req) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 300000) throw httpError(413, "Request is too large");
  }
  try { return JSON.parse(text || "{}"); } catch { throw httpError(400, "Invalid request"); }
}

// Blocks other websites open in the same browser from starting paid sessions.
function checkOrigin(req) {
  const host = req.headers.host ?? "";
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  if (HOST === "127.0.0.1" && !isLocalHost) throw httpError(403, "Unexpected host");
  if (req.method === "POST") {
    let origin = "";
    try { origin = new URL(req.headers.origin).host; } catch { /* missing or invalid */ }
    if (origin !== host) throw httpError(403, "Unexpected origin");
  }
}

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

const server = createServer(async (req, res) => {
  const json = (status, data) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  };
  try {
    checkOrigin(req);
    const url = new URL(req.url, "http://localhost");
    const route = `${req.method} ${url.pathname}`;

    if (route === "GET /api/state") return json(200, state());

    if (route === "GET /api/events") {
      // Only the page that started the conversation follows it.
      if (!current || url.searchParams.get("id") !== current.id) return json(404, { error: "No such conversation" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      listener = res;
      clearTimeout(pageLostTimer);
      const id = current.id;
      emit("state", state());
      req.on("close", () => {
        if (listener !== res) return;
        listener = null;
        if (current?.id === id) watchForPage(id);
      });
      return;
    }

    if (route === "POST /api/start") return json(201, await start(await readJson(req)));

    if (route === "POST /api/stop") {
      if (current) await current.end("stopped");
      return json(200, state());
    }

    if (route === "POST /api/budget") {
      try { ledger.updateSettings(await readJson(req)); } catch (e) { throw httpError(e.status ?? 400, e.message); }
      current?.checkBudget();
      return json(200, state());
    }

    if (req.method !== "GET") throw httpError(404, "Not found");
    const path = normalize(decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (path.includes("..") || !types[extname(path)]) throw httpError(404, "Not found");
    const file = await readFile(join(root, "public", path)).catch(() => { throw httpError(404, "Not found"); });
    res.writeHead(200, { "Content-Type": types[extname(path)], "Cache-Control": "no-cache" });
    res.end(file);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(e.status ?? 500, { error: e.status ? e.message : "Something went wrong on the server" });
    else res.end();
  }
});

async function shutdown() {
  if (current) {
    console.log("Ending the running conversation first...");
    await current.end("server_stopped");
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// After a crash, a paid session may still be open. End it and book its cost.
const orphan = ledger.data.active;
if (orphan) {
  const key = apiKey();
  if (key) {
    console.log("Ending a conversation left over from the previous run...");
    track({ id: orphan.id, apiKey: key, startedAt: Date.now() - orphan.seconds * 1000, knownSeconds: orphan.seconds }).end("recovered");
  } else {
    // Allow for the seconds between the last save and the page noticing.
    ledger.finish(orphan.seconds + 15, false);
  }
}

server.listen(PORT, HOST, () => console.log(`Atliepa is running at http://localhost:${PORT}  (Ctrl+C to stop)`));
