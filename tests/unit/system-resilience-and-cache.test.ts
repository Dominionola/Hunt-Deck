import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchWithTimeout,
  isProviderCircuitOpen,
  isTransientHttpStatus,
  recordProviderOutcome,
  resetProviderCircuit,
} from "../../src/services/ai/resilience";
import { bumpFeedCacheVersion, getFeedCacheVersion } from "../../src/lib/cache";

test("circuit breaker opens after 3 failures and resets cleanly on success", () => {
  resetProviderCircuit("test-provider");
  const t0 = 1_000_000;

  assert.equal(isProviderCircuitOpen("test-provider", t0), false);

  recordProviderOutcome("test-provider", false, undefined, t0);
  recordProviderOutcome("test-provider", false, undefined, t0 + 100);
  assert.equal(isProviderCircuitOpen("test-provider", t0 + 200), false);

  recordProviderOutcome("test-provider", false, undefined, t0 + 300);
  assert.equal(isProviderCircuitOpen("test-provider", t0 + 500), true);

  // Remains open during cooldown, then moves to half-open after cooldown expires
  assert.equal(isProviderCircuitOpen("test-provider", t0 + 30_000), true);
  assert.equal(isProviderCircuitOpen("test-provider", t0 + 61_000), false);

  // A successful probe closes the circuit cleanly
  recordProviderOutcome("test-provider", true, undefined, t0 + 61_100);
  assert.equal(isProviderCircuitOpen("test-provider", t0 + 61_200), false);
});

test("transient HTTP statuses trip immediately when configured", () => {
  resetProviderCircuit("rate-limited-provider");
  const t0 = 2_000_000;

  assert.equal(isTransientHttpStatus(429), true);
  assert.equal(isTransientHttpStatus(503), true);
  assert.equal(isTransientHttpStatus(400), false);

  recordProviderOutcome(
    "rate-limited-provider",
    false,
    { tripImmediately: isTransientHttpStatus(429) },
    t0
  );
  assert.equal(isProviderCircuitOpen("rate-limited-provider", t0 + 1000), true);
});

test("fetchWithTimeout aborts slow requests at deadline", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "TimeoutError"));
      });
    })) as typeof fetch;

  try {
    await assert.rejects(
      () => fetchWithTimeout("https://example.com/slow", {}, 25),
      /Aborted|Timeout/i
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("bumpFeedCacheVersion increments version monotonically for cache invalidation", async () => {
  const before = await getFeedCacheVersion();
  const after = await bumpFeedCacheVersion();
  const current = await getFeedCacheVersion();

  assert.equal(after > before, true);
  assert.equal(current, after);
});
