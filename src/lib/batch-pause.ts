export const AKAMAI_COOLDOWN_MIN_MS = 8 * 60 * 1000;
export const AKAMAI_COOLDOWN_MAX_MS = 12 * 60 * 1000;
export const PP_BATCH_PAUSE_SIZE = 5;
export const PP_BATCH_PAUSE_MIN_MS = 8 * 60 * 1000;
export const PP_BATCH_PAUSE_MAX_MS = 11 * 60 * 1000;

/** Returns true after every `batchSize` items when more items remain in the run. */
export function shouldPauseAfterBatchIndex(
  indexZeroBased: number,
  totalCount: number,
  batchSize = PP_BATCH_PAUSE_SIZE
): boolean {
  if (batchSize <= 0 || totalCount <= batchSize) return false;
  const completed = indexZeroBased + 1;
  return completed % batchSize === 0 && completed < totalCount;
}

/** Returns a random duration in milliseconds between `minMs` and `maxMs` inclusive. */
export function randomCooldownMs(
  minMs = AKAMAI_COOLDOWN_MIN_MS,
  maxMs = AKAMAI_COOLDOWN_MAX_MS
): number {
  if (maxMs <= minMs) return minMs;
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

/** Detects Akamai / WAF rate-limit or bot blocks from a check result (excluding password gates). */
export function isAkamaiBlockedResult(result?: {
  status?: string;
  httpStatus?: number;
  error?: string;
  details?: string;
}): boolean {
  if (!result) return false;
  const text = `${result.error || ''}\n${result.details || ''}`.toLowerCase();
  if (/password protected|enter password/.test(text)) {
    return false;
  }
  if (result.httpStatus === 403 || result.httpStatus === 429) {
    return true;
  }
  return (
    result.status === 'failed' &&
    /page blocked\/protected|http status:\s*(403|429)\b|http\s*(403|429)\b|access denied|too many requests|akamai|temporarily blocked|reference\s*#/i.test(
      text
    )
  );
}

/** Formats remaining milliseconds as `Xm Ys` for progress text. */
export function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/** Waits `totalMs` in 1s steps so UI callers can render countdowns and honor cancellation. */
export async function waitWithCountdown(
  totalMs: number,
  onTick?: (remainingMs: number) => void,
  shouldStop?: () => boolean
): Promise<boolean> {
  const deadline = Date.now() + totalMs;
  while (Date.now() < deadline) {
    if (shouldStop?.()) return false;
    const remaining = Math.max(0, deadline - Date.now());
    onTick?.(remaining);
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000, remaining)));
  }
  return !shouldStop?.();
}

function targetHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/**
 * Tracks Akamai cooldowns across a multi-page run so a persistent block
 * never triggers an 8-12 minute pause after every single page.
 */
export function createAkamaiCooldownController() {
  let consecutiveBlockCooldownUsed = false;
  const blockedHostsAfterCooldown = new Set<string>();

  return {
    shouldPause(
      targetUrl: string,
      results: Array<{
        status?: string;
        httpStatus?: number;
        error?: string;
        details?: string;
      }>
    ): boolean {
      const blocked = results.some((r) => isAkamaiBlockedResult(r));
      if (!blocked) {
        consecutiveBlockCooldownUsed = false;
        return false;
      }
      const host = targetHostname(targetUrl);
      if (consecutiveBlockCooldownUsed || blockedHostsAfterCooldown.has(host)) {
        return false;
      }
      return true;
    },
    recordRetryResult(
      targetUrl: string,
      retryResults: Array<{
        status?: string;
        httpStatus?: number;
        error?: string;
        details?: string;
      }>
    ): void {
      const stillBlocked = retryResults.some((r) => isAkamaiBlockedResult(r));
      if (stillBlocked) {
        consecutiveBlockCooldownUsed = true;
        blockedHostsAfterCooldown.add(targetHostname(targetUrl));
      } else {
        consecutiveBlockCooldownUsed = false;
        blockedHostsAfterCooldown.delete(targetHostname(targetUrl));
      }
    },
  };
}
