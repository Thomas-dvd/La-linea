/** fetch JSON avec délai d'expiration, nouvelle tentative et cache mémoire + localStorage. */
const memory = new Map<string, unknown>();
const LS_PREFIX = "terra:cache:";
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours : données sol/climat historiques stables

export class HttpError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function fetchJson<T>(
  url: string,
  opts: { timeoutMs?: number; retries?: number; cache?: boolean; ttlMs?: number; label?: string } = {},
): Promise<T> {
  const { timeoutMs = 25000, retries = 1, cache = true, ttlMs = DEFAULT_TTL_MS, label = "source" } = opts;
  if (cache) {
    if (memory.has(url)) return memory.get(url) as T;
    try {
      const raw = localStorage.getItem(LS_PREFIX + url);
      if (raw) {
        const { t, v } = JSON.parse(raw) as { t: number; v: T };
        if (Date.now() - t < ttlMs) {
          memory.set(url, v);
          return v;
        }
      }
    } catch {
      /* stockage indisponible : on ignore */
    }
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        const retryAfter = res.status === 429 ? Number(res.headers.get("Retry-After")) : Number.NaN;
        const err = new HttpError(`${label} : HTTP ${res.status}`, res.status);
        (err as HttpError & { retryAfterMs?: number }).retryAfterMs =
          Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : undefined;
        throw err;
      }
      const data = (await res.json()) as T;
      if (cache) {
        memory.set(url, data);
        try {
          localStorage.setItem(LS_PREFIX + url, JSON.stringify({ t: Date.now(), v: data }));
        } catch {
          /* quota plein : cache mémoire seulement */
        }
      }
      return data;
    } catch (err) {
      lastErr = err;
      const status = err instanceof HttpError ? err.status : undefined;
      if (status && status < 500 && status !== 429) break;
      if (attempt < retries) {
        const retryAfterMs = (err as { retryAfterMs?: number })?.retryAfterMs;
        const waitMs =
          retryAfterMs ?? (status === 429 ? 2500 * (attempt + 1) : 800 * (attempt + 1));
        await new Promise((r) => setTimeout(r, waitMs));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastErr instanceof HttpError) throw lastErr;
  if (lastErr instanceof DOMException && lastErr.name === "AbortError") throw new HttpError(`${label} : délai dépassé`);
  throw new HttpError(`${label} : ${(lastErr as Error)?.message ?? "erreur réseau"}`);
}
