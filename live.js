// Everything specific to the OpenAI Live API is in this file.
import WebSocket from "ws";
import { MODEL } from "./config.js";
import { LANGUAGES, composeInstructions } from "./public/prompt.js";

const base = () => (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");

export function sessionConfig(s) {
  return {
    model: MODEL,
    instructions: composeInstructions(s),
    audio: { output: { voice: s.voice } },
    speech_eagerness: s.eagerness,
    store: false,
    // "client" is the mode without a second, separately billed model.
    delegation: { type: "client" },
    // The browser may only listen. All commands come from this server.
    client: { data_channel: { allowed_client_events: [], allowed_server_events: "all" } },
    ...(s.greet && {
      input: [{ type: "message", role: "developer", content: [{ type: "input_text", text: LANGUAGES[s.language].greeting }] }],
    }),
  };
}

/** Starts a paid session. Errors carry `mayHaveStarted` when the outcome is unknown. */
export async function createSession(apiKey, settings, sdp) {
  let response;
  try {
    response = await fetch(`${base()}/live/sessions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session: sessionConfig(settings), transport: { type: "webrtc", sdp } }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    const refused = ["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"].includes(e.cause?.code);
    throw Object.assign(new Error("Could not reach OpenAI. Check the internet connection."), { mayHaveStarted: !refused });
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = { 401: "OpenAI rejected the API key.", 403: "This API key has no access to the Live API.", 429: "OpenAI rate limit or account quota reached." }[response.status];
    // Key fragments can appear in OpenAI's 401 text, so that message is never passed on.
    const detail = response.status === 401 ? "" : body?.error?.message ?? "";
    throw Object.assign(new Error([reason ?? `OpenAI refused the session (${response.status}).`, detail].filter(Boolean).join(" ")), { mayHaveStarted: response.status >= 500 });
  }
  if (!body?.session?.id || !body?.transport?.sdp) {
    throw Object.assign(new Error("OpenAI returned an unexpected answer."), { mayHaveStarted: true });
  }
  return { id: body.session.id, sdp: body.transport.sdp };
}

/** Second connection to a running session, used for usage reports and for ending it. */
export function attach(apiKey, id) {
  return new WebSocket(`${base().replace(/^http/, "ws")}/live/sessions/${encodeURIComponent(id)}/attach`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    handshakeTimeout: 8000,
  });
}
