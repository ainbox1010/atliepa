import { randomUUID } from "node:crypto";
import { MIN_BILLED_SECONDS } from "./config.js";
import { attach } from "./live.js";

const CLOSE_TIMEOUT_MS = 12000;
const CONTROL_LOST_MS = 12000;

/**
 * One paid session. The server, not the browser, measures cost and ends it.
 * Transcripts and audio that arrive here are ignored and never logged or stored.
 */
export class Conversation {
  constructor({ id, apiKey, ledger, startedAt = Date.now(), knownSeconds = 0, onUpdate = () => {}, onEnd = () => {} }) {
    Object.assign(this, { id, apiKey, ledger, startedAt, onUpdate, onEnd });
    this.reported = knownSeconds;
    this.endReason = null;
    this.closing = null;
    this.done = false;
    this.ticks = 0;
    this.controlLostAt = Date.now();
    this.finished = new Promise((resolve) => (this.resolveFinished = resolve));
    ledger.setActive(id, this.seconds);
    this.connect();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  /** Billable seconds so far: whichever is larger, OpenAI's report or our own clock. */
  get seconds() {
    const until = this.closingAt ?? Date.now();
    return Math.max(this.reported, (until - this.startedAt) / 1000, MIN_BILLED_SECONDS);
  }

  connect() {
    if (this.done) return;
    const ws = (this.ws = attach(this.apiKey, this.id));
    ws.on("open", () => {
      this.controlLostAt = null;
      if (this.closing) this.send({ type: "session.close" });
    });
    ws.on("message", (raw) => this.receive(raw));
    ws.on("error", (e) => console.warn("Control connection:", e.message));
    ws.on("close", () => {
      if (this.done || this.ws !== ws) return;
      this.controlLostAt ??= Date.now();
      setTimeout(() => this.connect(), 700);
    });
  }

  send(event) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ event_id: randomUUID(), ...event }));
  }

  receive(raw) {
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    if (event.type === "session.usage.updated") {
      // Reports are running totals, so the newest replaces the previous one.
      this.reported = Math.max(this.reported, event.usage?.seconds ?? 0);
      this.checkBudget();
    } else if (event.type === "session.delegation.created") {
      this.send({
        type: "session.thinking.append",
        delegation_id: event.delegation?.id ?? null,
        content: "No backend is available. Answer directly from the conversation.",
      });
    } else if (event.type === "session.closed") {
      const final = event.usage?.seconds;
      this.endReason ??= event.reason ?? "ended";
      this.finish(Number.isFinite(final) ? final : null);
    }
  }

  tick() {
    if (this.closing) return;
    this.checkBudget();
    if (this.controlLostAt && Date.now() - this.controlLostAt > CONTROL_LOST_MS) this.end("control_lost");
    if (++this.ticks % 5 === 0) this.ledger.setActive(this.id, this.seconds);
    this.onUpdate();
  }

  checkBudget() {
    if (!this.closing && this.ledger.limitReached(this.seconds)) this.end("budget");
  }

  /** Asks OpenAI to end the session and waits for the final usage report. */
  end(reason) {
    if (this.closing) return this.finished;
    this.closing = true;
    this.closingAt = Date.now();
    this.endReason = reason;
    this.send({ type: "session.close" });
    this.closeTimer = setTimeout(() => this.finish(null), CLOSE_TIMEOUT_MS);
    this.onUpdate();
    return this.finished;
  }

  finish(finalSeconds) {
    if (this.done) return;
    this.done = true;
    clearInterval(this.timer);
    clearTimeout(this.closeTimer);
    this.ws?.close();
    const confirmed = finalSeconds !== null;
    // Without a final report, count the time spent closing as well.
    const estimate = Math.max(this.seconds, (Date.now() - this.startedAt) / 1000);
    this.ledger.finish(confirmed ? Math.max(finalSeconds, MIN_BILLED_SECONDS) : estimate, confirmed);
    this.onEnd({ reason: this.endReason, confirmed });
    this.resolveFinished();
  }
}
