export const BROWSER_RUN_TRANSIENT_POLICY = "BROWSER_RUN_TRANSIENT_RETRY_V1";

export function isTransientBrowserRunError(error) {
  const text = String(error?.message || error || "");
  return /BrowserBindingError/i.test(text) && /rate limit exceeded|status\s*=\s*429|\b429\b/i.test(text);
}

export function browserRunRetryDelayMs(error, fallbackMs = 20_000) {
  const text = String(error?.message || error || "");
  const match = text.match(/retryAfter\s*=\s*(\d+)/i);
  const parsed = match ? Number(match[1]) : Number(fallbackMs);
  const safe = Number.isFinite(parsed) ? parsed : Number(fallbackMs);
  return Math.max(1_000, Math.min(22_000, safe + 500));
}

export function friendlyBrowserRunError(error) {
  if (!isTransientBrowserRunError(error)) return String(error?.message || error || "Market data error");
  return "Browser Run sedang rate-limited sementara. Retry otomatis dijadwalkan; robot tidak dihentikan.";
}
