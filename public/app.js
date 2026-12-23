import { BACKCHANNELS, DEFAULTS, DEFAULT_INSTRUCTIONS, EAGERNESS, INTERRUPTIONS, LANGUAGES, SILENCES, VOICES, addedInstructions } from "./prompt.js";

const $ = (id) => document.getElementById(id);
const form = $("setup");

/* ---------- Settings (kept in this browser only) ---------- */

const MIC = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const STORE = "atliepa-settings";
let settings = { ...DEFAULTS, ...MIC };
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(STORE)) }; } catch { /* use defaults */ }

function buildForm() {
  for (const [id, l] of Object.entries(LANGUAGES)) $("language").add(new Option(l.label, id));
  for (const group of new Set(VOICES.map((v) => v.group))) {
    const box = document.createElement("optgroup");
    box.label = group;
    for (const v of VOICES.filter((x) => x.group === group)) {
      const name = v.id[0].toUpperCase() + v.id.slice(1);
      box.append(new Option(v.note ? `${name} (${v.note})` : name, v.id));
    }
    $("voice").append(box);
  }
  const groups = { eagerness: EAGERNESS, backchannel: BACKCHANNELS, interruption: INTERRUPTIONS, silence: SILENCES };
  for (const box of document.querySelectorAll(".seg")) {
    box.setAttribute("role", "radiogroup");
    box.setAttribute("aria-label", box.parentElement.querySelector("b").textContent);
    for (const [value, option] of Object.entries(groups[box.dataset.name])) {
      const input = Object.assign(document.createElement("input"), { type: "radio", name: box.dataset.name, value });
      const label = document.createElement("label");
      label.append(input, option.label);
      box.append(label);
    }
  }
}

function fillForm() {
  for (const [key, value] of Object.entries(settings)) {
    const field = form.elements[key];
    if (!field) continue;
    if (field.type === "checkbox") field.checked = value;
    else field.value = value;
  }
  // A stored value that no longer exists falls back to the default.
  for (const key of Object.keys(DEFAULTS)) if (key !== "instructions" && key !== "greet" && !form.elements[key].value) form.elements[key].value = settings[key] = DEFAULTS[key];
  $("added").textContent = addedInstructions(settings);
}

function readForm() {
  for (const key of Object.keys(settings)) {
    const field = form.elements[key];
    if (field) settings[key] = field.type === "checkbox" ? field.checked : field.value;
  }
  localStorage.setItem(STORE, JSON.stringify(settings));
  $("added").textContent = addedInstructions(settings);
  $("pending").hidden = !run;
}

form.addEventListener("input", (e) => { if (e.target.name) readForm(); });
$("restore").addEventListener("click", () => {
  if ($("instructions").value !== DEFAULT_INSTRUCTIONS && !confirm("Replace your instructions with the default text?")) return;
  $("instructions").value = DEFAULT_INSTRUCTIONS;
  readForm();
});

/* ---------- Status and costs ---------- */

const STATUS = {
  stopped: ["Stopped", "Press Start for a new conversation."],
  connecting: ["Connecting", "Setting up the microphone and the session."],
  listening: ["Listening", "The agent hears you."],
  waiting: ["Waiting", "Speak whenever you are ready."],
  speaking: ["Speaking", "Talk over it any time to interrupt."],
  ending: ["Ending", "Waiting for the final cost."],
  error: ["Error", "The conversation is not running."],
};

function setStatus(name, hint) {
  if ($("stage").dataset.status === name && !hint) return;
  $("stage").dataset.status = name;
  $("status").textContent = STATUS[name][0];
  $("hint").textContent = hint ?? STATUS[name][1];
}

function showProblem(text) {
  $("problem").textContent = text ?? "";
  $("problem").hidden = !text;
}

const eur = (n, digits = 2) => n === null || n === undefined ? "–" : new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function showCosts(state) {
  const c = state.cost;
  $("model").textContent = `${state.model}, $${c.priceUsdPerMinute.toFixed(2)} per minute`;
  $("price").textContent = `$${c.priceUsdPerMinute.toFixed(2)}`;
  $("c-current").textContent = eur(c.currentEur, 3);
  $("c-current-note").textContent = c.currentEur === null ? "" : "live estimate";
  $("c-last").textContent = eur(c.last?.eur, 3);
  $("c-last-note").textContent = c.last ? `${time(c.last.seconds)}, ${c.last.confirmed ? "from OpenAI usage" : "estimate"}` : "";
  $("c-average").textContent = eur(c.averageEurPerMinute, 3);
  $("c-total").textContent = eur(c.totalEur, 3);
  $("c-total-note").textContent = `${c.conversations} completed${c.unconfirmed ? `, ${c.unconfirmed} estimated` : ""}`;
  $("c-left").textContent = eur(c.remainingEur);
  $("c-left-note").textContent = `of ${eur(c.settings.budgetEur)}`;
  $("c-bar").style.width = `${c.settings.budgetEur ? Math.min(100, (c.remainingEur / c.settings.budgetEur) * 100) : 0}%`;
  for (const key of ["budgetEur", "marginEur", "usdToEur"]) if (!$(key).dataset.edited) $(key).value = c.settings[key];
}

async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("The local Atliepa server is not running."); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

for (const key of ["budgetEur", "marginEur", "usdToEur"]) $(key).addEventListener("input", (e) => { e.target.dataset.edited = "1"; $("budget-note").textContent = "Not saved yet"; });
$("save-budget").addEventListener("click", async () => {
  try {
    const patch = Object.fromEntries(["budgetEur", "marginEur", "usdToEur"].map((k) => [k, $(k).value === "" ? NaN : Number($(k).value)]));
    const state = await api("/api/budget", patch);
    for (const key of Object.keys(patch)) delete $(key).dataset.edited;
    showCosts(state);
    $("budget-note").textContent = "Saved";
    if (!run) idle(state);
  } catch (e) { $("budget-note").textContent = e.message; }
});

/* ---------- Transcript (memory only) ---------- */

let bubbles = { user: null, agent: null };

function clearTranscript() {
  bubbles = { user: null, agent: null };
  $("transcript").innerHTML = `<p class="empty">The transcript appears here as you talk. It is never saved, and clears on Reset or reload.</p>`;
}

// The API sends timed fragments without marking turns. A new bubble starts when the
// same speaker continues after a pause during which the other one spoke.
function addTranscript(who, { delta, start_ms: from = 0, end_ms: to = 0 }) {
  if (!delta) return;
  const box = $("transcript");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.querySelector(".empty")?.remove();
  const other = bubbles[who === "user" ? "agent" : "user"];
  let b = bubbles[who];
  const gap = b ? from - b.to : Infinity;
  if (!b || gap > 6000 || (gap > 1000 && other && other.to > b.to)) {
    b = bubbles[who] = { el: document.createElement("div"), text: document.createElement("span"), to: 0 };
    b.el.className = `said ${who}`;
    b.el.dataset.from = from;
    const name = document.createElement("b");
    name.textContent = who === "user" ? "You" : "Agent";
    b.el.append(name, b.text);
    const later = [...box.children].find((x) => Number(x.dataset.from) > from);
    box.insertBefore(b.el, later ?? null);
    delta = delta.trimStart();
  }
  b.text.textContent += delta;
  b.to = Math.max(b.to, to);
  if (atBottom) box.scrollTop = box.scrollHeight;
}

/* ---------- Conversation ---------- */

let run = null; // everything belonging to the running conversation

const ENDED = {
  budget: "The conversation ended because the budget limit was reached.",
  content: "OpenAI’s safety filter ended the conversation.",
  expired: "OpenAI ended the conversation because it reached the maximum length.",
  control_lost: "The server lost its control connection to OpenAI, so it ended the conversation to avoid uncontrolled cost.",
  connection_lost: "The connection to OpenAI was lost.",
  remote_hangup: "The connection to OpenAI was closed.",
  server_stopped: "The local server was stopped.",
};

function meter(context, stream) {
  const node = context.createAnalyser();
  node.fftSize = 512;
  context.createMediaStreamSource(stream).connect(node);
  const samples = new Float32Array(node.fftSize);
  return () => {
    node.getFloatTimeDomainData(samples);
    return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
  };
}

function idle(state) {
  $("start").disabled = !state.hasKey || !state.cost.canStart || state.busy;
  $("stop").disabled = true;
  if (!state.hasKey) showProblem("No API key yet. Add OPENAI_API_KEY to the .env file in the Atliepa folder, then reload this page.");
  else if (state.busy) showProblem("A conversation is running in another tab or is still ending. Reload in a few seconds.");
  else if (!state.cost.canStart) showProblem("The testing budget is used up. Raise it under Budget to continue.");
}

function release(r) {
  clearInterval(r.timer);
  clearTimeout(r.deadline);
  r.events?.close();
  r.mic?.getTracks().forEach((t) => t.stop());
  r.pc?.close();
  if (r.context && r.context.state !== "closed") r.context.close();
  if (run === r) { run = null; $("audio").srcObject = null; }
  $("pending").hidden = true;
}

// Stop was pressed before anything paid was started.
async function cancelled(r) {
  release(r);
  setStatus("stopped");
  idle(await api("/api/state"));
}

async function gathered(pc) {
  if (pc.iceGatheringState === "complete") return;
  await new Promise((resolve) => {
    const limit = setTimeout(resolve, 3000);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") { clearTimeout(limit); resolve(); }
    });
  });
}

async function start() {
  if (run) return;
  const r = (run = { started: 0 });
  const alive = () => run === r && !r.stopping;
  $("start").disabled = true;
  $("stop").disabled = false;
  showProblem(null);
  clearTranscript();
  $("clock").textContent = "0:00";
  setStatus("connecting");
  let created = false;
  try {
    r.context = new AudioContext();
    const { echoCancellation, noiseSuppression, autoGainControl } = settings;
    try {
      if (!navigator.mediaDevices) throw new Error();
      r.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation, noiseSuppression, autoGainControl } });
    } catch (e) {
      throw new Error(e.name === "NotFoundError" ? "No microphone was found." : "The microphone is blocked. Allow it for this page in the browser, then press Start again.");
    }
    if (!alive()) return await cancelled(r);
    r.micLevel = meter(r.context, r.mic);

    const pc = (r.pc = new RTCPeerConnection());
    for (const track of r.mic.getAudioTracks()) pc.addTrack(track, r.mic);
    pc.addEventListener("track", ({ track }) => {
      const stream = new MediaStream([track]);
      $("audio").srcObject = stream;
      $("audio").muted = false;
      $("audio").play().catch(() => showProblem("The browser blocked the sound. Click anywhere on the page to hear the agent."));
      r.agentLevel = meter(r.context, stream);
    });
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed" && alive()) fail(r, "The audio connection failed.");
    });
    const channel = pc.createDataChannel("oai-events");
    channel.addEventListener("message", ({ data }) => receive(r, JSON.parse(data)));

    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (!alive()) return await cancelled(r);

    created = true;
    const session = await api("/api/start", { sdp: pc.localDescription.sdp, settings });
    if (run !== r) return void api("/api/stop", {});
    follow(r, session.id);
    if (r.stopping) return void api("/api/stop", {});
    await pc.setRemoteDescription({ type: "answer", sdp: session.sdp });
    r.deadline = setTimeout(() => { if (!r.started) fail(r, "OpenAI did not start the session in time."); }, 20000);
  } catch (e) {
    if (run !== r) return;
    if (r.events) return fail(r, e.message);
    release(r);
    setStatus("error");
    showProblem(e.message);
    const state = await api("/api/state").catch(() => null);
    if (state) { showCosts(state); $("start").disabled = !state.cost.canStart || !state.hasKey; }
    else $("start").disabled = !created;
    $("stop").disabled = true;
  }
}

// Costs and the end of the conversation come from the local server.
function follow(r, id) {
  r.events = new EventSource(`/api/events?id=${encodeURIComponent(id)}`);
  let lost = null;
  r.events.addEventListener("open", () => { clearTimeout(lost); lost = null; });
  r.events.addEventListener("state", (e) => { if (run === r) showCosts(JSON.parse(e.data)); });
  r.events.addEventListener("ended", (e) => {
    const { reason, state } = JSON.parse(e.data);
    if (run === r) finished(r, state, r.problem ?? ENDED[reason]);
  });
  r.events.addEventListener("error", () => {
    // Without the server nothing guards the budget, so hang up from here.
    lost ??= setTimeout(() => {
      if (run !== r) return;
      release(r);
      setStatus("error");
      $("stop").disabled = true;
      $("start").disabled = false;
      showProblem("The local Atliepa server stopped responding, so the conversation was ended.");
    }, 4000);
  });
}

function finished(r, state, problem) {
  release(r);
  setStatus(r.problem ? "error" : "stopped");
  showCosts(state);
  idle(state);
  if (problem) showProblem(problem);
}

function receive(r, event) {
  if (run !== r) return;
  if (event.type === "session.started") {
    r.started = performance.now();
    r.lastUser = r.lastAgent = -Infinity;
    if (!r.stopping) setStatus("waiting");
    r.timer = setInterval(() => animate(r), 80);
  } else if (event.type === "session.input_transcript.delta") addTranscript("user", event);
  else if (event.type === "session.output_transcript.delta") addTranscript("agent", event);
  else if (event.type === "error") {
    // Some errors only cut one reply short, so the conversation continues.
    showProblem(event.error?.message ?? "OpenAI reported a problem.");
  }
}

function animate(r) {
  if (r.stopping) return;
  const now = performance.now();
  const user = r.micLevel?.() ?? 0;
  const agent = r.agentLevel?.() ?? 0;
  if (user > 0.02) r.lastUser = now;
  if (agent > 0.008) r.lastAgent = now;
  const speaking = now - r.lastAgent < 450;
  setStatus(speaking ? "speaking" : now - r.lastUser < 1200 ? "listening" : "waiting");
  document.querySelector(".orb").style.setProperty("--level", Math.min(1, (speaking ? agent : user) * 7).toFixed(2));
  $("clock").textContent = time((now - r.started) / 1000);
}

async function stop() {
  const r = run;
  if (!r || r.stopping) return;
  r.stopping = true;
  $("stop").disabled = true;
  document.querySelector(".orb").style.setProperty("--level", 0);
  // Silence both directions at once. The connection stays open for the final usage report.
  $("audio").muted = true;
  r.mic?.getTracks().forEach((t) => t.stop());
  setStatus("ending");
  if (!r.events) return; // Not connected yet. start() notices and cleans up.
  try { await api("/api/stop", {}); } catch { /* the event stream reports a dead server */ }
}

function fail(r, message) {
  r.problem = message;
  stop();
}

async function reset() {
  $("reset").disabled = true;
  const r = run;
  await stop();
  for (let i = 0; run === r && r && i < 200; i++) await new Promise((done) => setTimeout(done, 100));
  clearTranscript();
  $("clock").textContent = "0:00";
  showProblem(null);
  setStatus("stopped", "Fresh session. Nothing from before is kept.");
  $("status").textContent = "Ready";
  $("reset").disabled = false;
  try { const state = await api("/api/state"); showCosts(state); idle(state); } catch (e) { showProblem(e.message); }
}

$("start").addEventListener("click", start);
$("stop").addEventListener("click", stop);
$("reset").addEventListener("click", reset);
document.addEventListener("click", () => { if (run && $("audio").paused && $("audio").srcObject) $("audio").play().catch(() => {}); });

buildForm();
fillForm();
try { const state = await api("/api/state"); showCosts(state); idle(state); } catch (e) { showProblem(e.message); }
