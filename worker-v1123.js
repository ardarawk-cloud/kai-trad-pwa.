import baseWorker, { TradingState as BaseTradingState } from "./worker-v1122.js";
import {
  BROWSER_RUN_TRANSIENT_POLICY,
  browserRunRetryDelayMs,
  friendlyBrowserRunError,
  isTransientBrowserRunError,
} from "./browser-run-resilience-v1131.js";

const APP_VERSION = "1.13.1";
const TRANSIENT_RETRY_SECONDS = 30;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function clearApiBreaker(engine = {}) {
  if (engine.breaker?.reason === "API_ERROR_STREAK") {
    engine.breaker = { active: false, reason: null, until: null };
  }
  engine.consecutiveErrors = 0;
}

export class TradingState extends BaseTradingState {
  async state() {
    const s = await super.state();
    s.version = APP_VERSION;
    s.engine ||= {};

    const staleBrowserRunHalt =
      !s.engine.browserRunResilienceMigratedAt &&
      s.engine.breaker?.reason === "API_ERROR_STREAK" &&
      isTransientBrowserRunError(s.engine.lastError);

    if (staleBrowserRunHalt) {
      clearApiBreaker(s.engine);
      s.engine.running = true;
      s.engine.lastError = null;
      s.engine.lastAction = "RECOVERED_BROWSER_RUN_RATE_LIMIT";
      s.engine.marketData = {
        status: "RETRYING",
        reason: "BROWSER_RUN_RATE_LIMIT",
        policy: BROWSER_RUN_TRANSIENT_POLICY,
        recoveredFromLegacyHalt: true,
        at: new Date().toISOString(),
      };
      s.engine.nextRunAt = await this.schedule(TRANSIENT_RETRY_SECONDS);
      s.engine.browserRunResilienceMigratedAt = new Date().toISOString();
      await this.save(s);
    }

    return s;
  }

  async bridgeBatch(s, requiredSymbol = null) {
    try {
      const payload = await super.bridgeBatch(s, requiredSymbol);
      s.engine ||= {};
      s.engine.marketData = {
        status: "ONLINE",
        reason: null,
        policy: BROWSER_RUN_TRANSIENT_POLICY,
        at: new Date().toISOString(),
      };
      return payload;
    } catch (error) {
      if (!isTransientBrowserRunError(error)) throw error;

      const retryDelayMs = browserRunRetryDelayMs(error);
      s.engine ||= {};
      s.engine.marketData = {
        status: "RETRYING",
        reason: "BROWSER_RUN_RATE_LIMIT",
        policy: BROWSER_RUN_TRANSIENT_POLICY,
        retryDelayMs,
        at: new Date().toISOString(),
      };

      await sleep(retryDelayMs);
      this._bridgeBatch = null;

      const payload = await super.bridgeBatch(s, requiredSymbol);
      s.engine.marketData = {
        status: "ONLINE",
        reason: null,
        policy: BROWSER_RUN_TRANSIENT_POLICY,
        recoveredAfterRetry: true,
        retryDelayMs,
        at: new Date().toISOString(),
      };
      return payload;
    }
  }

  async markTransientAndSchedule(error) {
    const failed = await this.state();
    clearApiBreaker(failed.engine);
    failed.engine.running = true;
    failed.engine.lastAction = "MARKET_DATA_RETRY_SCHEDULED";
    failed.engine.lastError = friendlyBrowserRunError(error);
    failed.engine.marketData = {
      status: "RETRYING",
      reason: "BROWSER_RUN_RATE_LIMIT",
      policy: BROWSER_RUN_TRANSIENT_POLICY,
      retryAt: new Date(Date.now() + TRANSIENT_RETRY_SECONDS * 1000).toISOString(),
      at: new Date().toISOString(),
    };
    failed.engine.nextRunAt = await this.schedule(TRANSIENT_RETRY_SECONDS);
    await this.save(failed);
    return failed;
  }

  async alarm() {
    const s = await this.state();
    if (!s.engine.running) return;

    try {
      await this.runCycle(false);
    } catch (error) {
      if (isTransientBrowserRunError(error)) {
        await this.markTransientAndSchedule(error);
        return;
      }

      const failed = await this.state();
      failed.engine.lastError = String(error?.message || error || "Unknown engine error");
      failed.engine.consecutiveErrors = (failed.engine.consecutiveErrors || 0) + 1;
      failed.engine.lastAction = "ERROR";
      if (failed.engine.consecutiveErrors >= 3) {
        failed.engine.running = false;
        failed.engine.lastAction = "HALTED_AFTER_ERRORS";
        failed.engine.nextRunAt = null;
        failed.engine.breaker = { active: true, reason: "API_ERROR_STREAK", until: null };
      }
      await this.save(failed);
    }

    const latest = await this.state();
    if (latest.engine.running) {
      latest.engine.nextRunAt = await this.schedule();
      await this.save(latest);
    }
  }

  async manualRun() {
    try {
      await this.runCycle(true);
      return json(await this.publicState());
    } catch (error) {
      if (isTransientBrowserRunError(error)) {
        await this.markTransientAndSchedule(error);
        return json(await this.publicState());
      }
      return json({ error: String(error?.message || error || "Manual scan failed") }, 500);
    }
  }

  async publicState() {
    const s = await super.publicState();
    s.version = APP_VERSION;
    s.marketData = {
      status: s.engine?.marketData?.status || (s.engine?.lastError ? "ERROR" : "ONLINE"),
      reason: s.engine?.marketData?.reason || null,
      policy: BROWSER_RUN_TRANSIENT_POLICY,
      retryAt: s.engine?.marketData?.retryAt || null,
      at: s.engine?.marketData?.at || null,
    };
    return s;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      const response = await baseWorker.fetch(request, env);
      const data = await response.json().catch(() => ({}));
      return json({
        ...data,
        version: APP_VERSION,
        browserRunResilience: "ACTIVE",
        browserRunTransientPolicy: BROWSER_RUN_TRANSIENT_POLICY,
        transient429HaltsEngine: false,
        transientRetrySeconds: TRANSIENT_RETRY_SECONDS,
        liveExecution: "LOCKED",
      }, response.status);
    }
    return baseWorker.fetch(request, env);
  },
};
