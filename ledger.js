import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_SETTINGS, MIN_BILLED_SECONDS, PRICE_USD_PER_MINUTE } from "./config.js";

export const costUsd = (seconds) =>
  (Math.max(seconds, MIN_BILLED_SECONDS) / 60) * PRICE_USD_PER_MINUTE;

/** Cumulative cost and budget settings in one JSON file. It never holds conversation content. */
export class Ledger {
  constructor(file) {
    this.file = file;
    this.data = {
      settings: { ...DEFAULT_SETTINGS },
      totalUsd: 0, totalSeconds: 0, conversations: 0, unconfirmed: 0,
      last: null, active: null,
    };
    if (existsSync(file)) {
      // A damaged file must stop the app: silently starting from zero would undo the budget.
      try {
        const saved = JSON.parse(readFileSync(file, "utf8"));
        if (!Number.isFinite(saved.totalUsd)) throw new Error("totalUsd is missing");
        this.data = { ...this.data, ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
      } catch (e) {
        throw new Error(`Cannot read the cost file ${file}: ${e.message}. Fix or remove it before starting.`);
      }
    }
  }

  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file);
  }

  updateSettings(patch) {
    const limits = { budgetEur: [0, 1000], marginEur: [0.02, 100], usdToEur: [0.1, 10] };
    const next = { ...this.data.settings };
    for (const [key, [min, max]] of Object.entries(limits)) {
      if (patch[key] === undefined) continue;
      const n = Number(patch[key]);
      if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} must be between ${min} and ${max}`);
      next[key] = n;
    }
    this.data.settings = next;
    this.save();
  }

  setActive(id, seconds) {
    this.data.active = { id, seconds };
    this.save();
  }

  /** Books a finished conversation. `confirmed` means OpenAI reported the final duration. */
  finish(seconds, confirmed) {
    const usd = costUsd(seconds);
    const d = this.data;
    d.totalUsd += usd;
    d.totalSeconds += seconds;
    d.conversations += 1;
    if (!confirmed) d.unconfirmed += 1;
    d.last = { usd, seconds, confirmed };
    d.active = null;
    this.save();
  }

  /** True when `seconds` of a running conversation would reach the budget minus the safety margin. */
  limitReached(seconds) {
    const { budgetEur, marginEur, usdToEur } = this.data.settings;
    return (this.data.totalUsd + costUsd(seconds)) * usdToEur >= budgetEur - marginEur;
  }

  summary(activeSeconds = null) {
    const { settings, totalUsd, totalSeconds, conversations, unconfirmed, last } = this.data;
    const eur = (usd) => usd * settings.usdToEur;
    const currentUsd = activeSeconds === null ? 0 : costUsd(activeSeconds);
    const allUsd = totalUsd + currentUsd;
    const allSeconds = totalSeconds + (activeSeconds ?? 0);
    return {
      settings,
      priceUsdPerMinute: PRICE_USD_PER_MINUTE,
      conversations, unconfirmed,
      currentEur: activeSeconds === null ? null : eur(currentUsd),
      last: last && { eur: eur(last.usd), seconds: last.seconds, confirmed: last.confirmed },
      averageEurPerMinute: allSeconds > 0 ? eur(allUsd) / (allSeconds / 60) : null,
      totalEur: eur(allUsd),
      remainingEur: Math.max(0, settings.budgetEur - eur(allUsd)),
      canStart: activeSeconds === null && !this.limitReached(MIN_BILLED_SECONDS),
    };
  }
}
