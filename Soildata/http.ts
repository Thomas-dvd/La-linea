/** fetch JSON avec délai d'expiration, nouvelle tentative, cache mémoire + localStorage et partage des requêtes en cours. */
const memory = new Map<string, unknown>();
/** Requêtes en cours : deux demandes simultanées de la même URL partagent un seul appel réseau. */
const inflight = new Map<string, Promise<unknown>>();
const LS_PREFIX = "terra:cache:";
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours : données sol/climat historiques stables

export class HttpError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function fetchJson<T>(
  url: string,
  opts: {
    timeoutMs?: number;
    retries?: number;
    cache?: boolean;
    ttlMs?: number;
    label?: string;
    /** Lève une erreur si la réponse est inexploitable : elle n'est alors ni renvoyée ni mise en cache. */
    valider?: (data: T) => void;
  } = {},
): Promise<T> {
  const { timeoutMs = 25000, retries = 1, cache = true, ttlMs = DEFAULT_TTL_MS, label = "source", valider } = opts;
  // Une réponse en cache (éventuellement d'une version antérieure) est revalidée avant usage
  const acceptable = (v: T) => {
    try {
      valider?.(v);
      return true;
    } catch {
      return false;
    }
  };
  if (cache) {
    if (memory.has(url) && acceptable(memory.get(url) as T)) return memory.get(url) as T;
    try {
      const raw = localStorage.getItem(LS_PREFIX + url);
      if (raw) {
        const { t, v } = JSON.parse(raw) as { t: number; v: T };
        if (Date.now() - t < ttlMs && acceptable(v)) {
          memory.set(url, v);
          return v;
        }
      }
    } catch {
      /* stockage indisponible : on ignore */
    }
    const enCours = inflight.get(url);
    if (enCours) return enCours as Promise<T>;
    const p = telecharger<T>(url, timeoutMs, retries, cache, label, valider).finally(() => inflight.delete(url));
    inflight.set(url, p);
    return p;
  }
  return telecharger<T>(url, timeoutMs, retries, cache, label, valider);
}

async function telecharger<T>(
  url: string,
  timeoutMs: number,
  retries: number,
  cache: boolean,
  label: string,
  valider?: (data: T) => void,
): Promise<T> {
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
      if (valider) {
        try {
          valider(data);
        } catch (e) {
          // Réponse 200 inexploitable : pas de nouvelle tentative, pas de cache
          throw new HttpError(`${label} : ${(e as Error).message}`, 422);
        }
      }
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
