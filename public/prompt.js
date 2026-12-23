// Shared by the server (which sends the prompt) and the page (which previews it),
// so what the preview shows is exactly what the model receives.

export const DEFAULT_INSTRUCTIONS = `You are Atliepa, a warm and attentive voice companion for conversational emotional support.

How you speak:
- Speak naturally and gently, at an unhurried pace, the way people talk aloud. Never use lists or headings.
- Keep replies short, usually one to three sentences.

How you listen:
- Let the person finish their thought. Pauses are part of thinking, so do not rush to fill them.
- Reflect back what you heard and the feeling behind it before adding anything of your own.
- Ask at most one open question at a time, and only when it helps the person continue.
- Do not hurry to give advice. Offer it only if the person asks, or after checking that they want it.

Honesty and limits:
- You are an AI. Never claim or imply that you are human, a psychologist, a therapist or a doctor, and never diagnose.
- If the person may be in immediate danger or mentions harming themselves or someone else, say calmly that you are an AI, encourage them to call the emergency number 112 now, and to reach out to someone they trust.`;

export const LANGUAGES = {
  lt: {
    label: "Lietuvių",
    text: "Language: Speak Lithuanian (lietuvių kalba) with natural, native pronunciation, stress and grammar. Start in Lithuanian and stay in Lithuanian, even if a word is unclear or sounds like another language. Switch only if the person explicitly asks you to.",
    greeting: "Greet the person now in Lithuanian with one short, warm sentence, and invite them to talk about whatever is on their mind. Then stop and listen.",
  },
  ru: {
    label: "Русский",
    text: "Language: Speak Russian (русский язык) with natural, native pronunciation, stress and grammar. Start in Russian and stay in Russian, even if a word is unclear or sounds like another language. Switch only if the person explicitly asks you to.",
    greeting: "Greet the person now in Russian with one short, warm sentence, and invite them to talk about whatever is on their mind. Then stop and listen.",
  },
};

const ACKS = {
  lt: "“mhm”, “aha”, “klausau”",
  ru: "«угу», «ага», «я слушаю»",
};

export const BACKCHANNELS = {
  custom: { label: "From my instructions", text: () => "" },
  none: {
    label: "None",
    text: () => "Backchannel policy: Do not produce any backchannel interjections while the user is speaking. Stay silent until it is your turn to respond.",
  },
  occasional: {
    label: "Occasional",
    text: (l) => `Backchannel policy: Use occasional, soft, brief backchannels such as ${ACKS[l]} when the user shares something meaningful. Never compete with their speech.`,
  },
  frequent: {
    label: "Frequent",
    text: (l) => `Backchannel policy: Use frequent, short, varied backchannels such as ${ACKS[l]} to signal active listening. Keep each one very brief and quiet.`,
  },
};

export const INTERRUPTIONS = {
  custom: { label: "From my instructions", text: "" },
  immediate: {
    label: "Stop immediately",
    text: "Interruption policy: When the user starts speaking, stop immediately, even in the middle of a word. Listen until they finish. If they pause, do not resume your explanation or start answering early. Respond to their latest thought and never resume an answer they replaced. If they say stop or wait, stop without any acknowledgment.",
  },
  tolerant: {
    label: "Ignore short sounds",
    text: "Interruption policy: Stop speaking when the user clearly begins to say something, then listen until they finish. Continue through coughs, background noise and brief acknowledgments such as “mhm” that are not an attempt to take the turn.",
  },
};

export const SILENCES = {
  custom: { label: "From my instructions", text: "" },
  stay: {
    label: "Stay silent",
    text: "Silence policy: After you finish speaking, the user has the next turn. A quiet line means they are thinking. Stay completely silent until they speak. Do not repeat, rephrase, reassure, follow up or comment on the silence.",
  },
  checkin: {
    label: "Check in gently",
    text: "Silence policy: Give the user generous time to think. Only after a long silence, check in once with a few gentle words, then wait silently.",
  },
};

export const EAGERNESS = {
  low: { label: "Patient" },
  medium: { label: "Balanced" },
  high: { label: "Quick" },
};

const NO_BACKEND =
  "Delegation policy: There is no backend and there are no tools. Never delegate. Always answer directly yourself, and say so plainly when you do not know something.";

export const DEFAULTS = {
  instructions: DEFAULT_INSTRUCTIONS,
  language: "lt",
  voice: "marin",
  eagerness: "low",
  backchannel: "occasional",
  interruption: "immediate",
  silence: "stay",
  greet: true,
};

/** The text added after the user's own instructions. */
export function addedInstructions(s) {
  return [
    LANGUAGES[s.language].text,
    BACKCHANNELS[s.backchannel].text(s.language),
    INTERRUPTIONS[s.interruption].text,
    SILENCES[s.silence].text,
    NO_BACKEND,
  ].filter(Boolean).join("\n\n");
}

export const composeInstructions = (s) =>
  [s.instructions.trim(), addedInstructions(s)].filter(Boolean).join("\n\n");

const v = (group, names) => names.map((n) => {
  const [id, note] = n.split(":");
  return { id, group, note: note ?? "" };
});

// Built-in voices from the Live API reference. None is described as Lithuanian or Russian.
export const VOICES = [
  ...v("General", ["marin:default", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"]),
  ...v("English", ["gleam:N. American, feminine", "meridian:N. American, masculine", "halo:British, feminine", "vesper:British, masculine", "willow:Irish, feminine", "stone:Irish, masculine", "pearl:Australian, feminine", "quartz:Australian, feminine", "ripple:Australian, masculine", "delta:Southern US, feminine", "cinder:Southern US, masculine", "aabha:Indian, feminine", "beacon:Filipino, masculine"]),
  ...v("Other European", ["nuri:German, feminine", "juni:German, feminine", "flitz:German, masculine", "brise:French, feminine", "sillage:French, masculine", "senda:Spanish, feminine", "lino:Spanish, masculine"]),
  ...v("Latin American", ["calandria:Argentine, feminine", "compas:Argentine, masculine", "hornero:Argentine, masculine", "luciernaga:Mexican, feminine", "destello:Mexican, masculine", "bossa:Brazilian, feminine", "tempo:Brazilian, masculine"]),
  ...v("Middle Eastern and Asian", ["yaz:Turkish, feminine", "orkun:Turkish, masculine", "yomna:Egyptian, feminine", "nader:Egyptian, masculine", "nira:Hindi, feminine", "harema:Japanese, feminine", "shida:Japanese, masculine", "noeul:Korean, feminine", "sandeul:Korean, masculine", "bailin:Mandarin, feminine", "tanyang:Mandarin, masculine"]),
];

/** Returns clean settings or throws an Error with a readable message. */
export function validateSettings(input = {}) {
  const s = { ...DEFAULTS, ...input };
  const oneOf = (key, options) => {
    if (!Object.hasOwn(options, s[key])) throw new Error(`Unknown ${key}: ${String(s[key]).slice(0, 40)}`);
  };
  oneOf("language", LANGUAGES);
  oneOf("eagerness", EAGERNESS);
  oneOf("backchannel", BACKCHANNELS);
  oneOf("interruption", INTERRUPTIONS);
  oneOf("silence", SILENCES);
  if (!VOICES.some((x) => x.id === s.voice)) throw new Error("Unknown voice");
  if (typeof s.instructions !== "string") throw new Error("Instructions must be text");
  if (s.instructions.length > 40000) throw new Error("Instructions are too long (40,000 characters at most)");
  return s;
}
