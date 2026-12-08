/**
 * Shared timeout and circuit-breaker primitives for external AI providers.
 * Prevents slow or rate-limited upstream calls from exhausting serverless request budgets.
 */

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_COOLDOWN_MS = 60_000;

interface CircuitState {
  failures: number;
  openUntil: number;
}

const circuits = new Map<string, CircuitState>();

export class CircuitOpenError extends Error {
  readonly status = 503;
  readonly code = "CIRCUIT_OPEN";
  constructor(provider: string) {
    super(`${provider} circuit breaker is open; skipping upstream call.`);
    this.name = "CircuitOpenError";
  }
}

export function isTransientHttpStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export function isProviderCircuitOpen(provider: string, now = Date.now()): boolean {
  const state = circuits.get(provider);
  if (!state) return false;
  if (state.openUntil > now) return true;
  if (state.openUntil > 0 && state.openUntil <= now) {
    // Allow one half-open probe cleanly after cooldown expires.
    circuits.set(provider, { failures: DEFAULT_FAILURE_THRESHOLD - 1, openUntil: 0 });
  }
  return false;
}

export function recordProviderOutcome(
  provider: string,
  ok: boolean,
  options?: { cooldownMs?: number; tripImmediately?: boolean },
  now = Date.now()
): void {
  if (ok) {
    circuits.delete(provider);
    return;
  }

  const prev = circuits.get(provider) ?? { failures: 0, openUntil: 0 };
  const failures = prev.failures + 1;
  const cooldownMs = options?.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const shouldOpen = options?.tripImmediately || failures >= DEFAULT_FAILURE_THRESHOLD;

  circuits.set(provider, {
    failures,
    openUntil: shouldOpen ? now + cooldownMs : 0,
  });
}

export function resetProviderCircuit(provider?: string): void {
  if (provider) {
    circuits.delete(provider);
  } else {
    circuits.clear();
  }
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 20_000
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal =
    init.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([init.signal, timeoutSignal])
      : init.signal ?? timeoutSignal;

  return fetch(input, { ...init, signal });
}
