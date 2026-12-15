import test from "node:test";
import assert from "node:assert/strict";
import {
  browserRunRetryDelayMs,
  friendlyBrowserRunError,
  isTransientBrowserRunError,
} from "./browser-run-resilience-v1131.js";

test("detects Browser Run acquisition 429 wrapped by bridge HTTP 502", () => {
  const e = new Error("Multi-coin scan failed: BTCUSDT Indodax bridge HTTP 502: BrowserBindingError: Rate limit exceeded (status=429, retryAfter=16783)");
  assert.equal(isTransientBrowserRunError(e), true);
  assert.equal(browserRunRetryDelayMs(e), 17283);
});

test("does not classify unrelated Indodax or strategy errors as transient browser limit", () => {
  assert.equal(isTransientBrowserRunError(new Error("Indodax bridge ticker last price unavailable")), false);
  assert.equal(isTransientBrowserRunError(new Error("Insufficient candle data")), false);
});

test("retry delay is bounded", () => {
  assert.equal(browserRunRetryDelayMs(new Error("BrowserBindingError rate limit exceeded status=429 retryAfter=999999")), 22000);
  assert.equal(browserRunRetryDelayMs(new Error("BrowserBindingError rate limit exceeded status=429")), 20500);
});

test("friendly message hides raw infrastructure error", () => {
  const msg = friendlyBrowserRunError(new Error("BrowserBindingError: Rate limit exceeded (status=429, retryAfter=16783)"));
  assert.match(msg, /Retry otomatis/);
  assert.doesNotMatch(msg, /16783/);
});
