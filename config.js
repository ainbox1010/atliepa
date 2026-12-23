// Model and price facts. Check https://developers.openai.com/api/docs/pricing when changing the model.
export const MODEL = "gpt-live-1.2";
export const PRICE_USD_PER_MINUTE = 0.05; // active audio, billed per second
export const MIN_BILLED_SECONDS = 15; // charged when a WebRTC session is created, credited to its duration

export const DEFAULT_SETTINGS = {
  budgetEur: 10,
  // Held back for usage OpenAI has not reported yet (about two minutes of talking).
  marginEur: 0.1,
  // ECB rate mid-December 2026 is about 0.93. Rounded up so costs are not understated.
  usdToEur: 0.95,
};
