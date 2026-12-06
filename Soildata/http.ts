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
      // Stockage indisponible ou entrée illisible : on passe au réseau
    }
    const enCours = inflight.get(url);
    if (enCours) return enCours as Promise<T>;
    const p = telecharger<T>(url, timeoutMs, retries, cache, label, valider).finally(() => inflight.delete(url));
    inflight.set(url, p);
    return p;
  }
  return telecharger<T>(url, timeoutMs, retries, cache, label, valider);
}

type HttpErrorRelance = HttpError & { retryAfterMs?: number };

/** Erreur d'une réponse non OK ; sur un 429, retient le délai « Retry-After » (plafonné à 10 s). */
function erreurHttp(res: Response, label: string): HttpErrorRelance {
  const retryAfter = res.status === 429 ? Number(res.headers.get("Retry-After")) : Number.NaN;
  const err: HttpErrorRelance = new HttpError(`${label} : HTTP ${res.status}`, res.status);
  err.retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 10000) : undefined;
  return err;
}

/** Réponse 200 inexploitable : erreur 422, sans nouvelle tentative ni mise en cache. */
function validerReponse<T>(data: T, label: string, valider?: (data: T) => void): void {
  if (!valider) return;
  try {
    valider(data);
  } catch (e) {
    throw new HttpError(`${label} : ${(e as Error).message}`, 422);
  }
}

function memoriser(url: string, data: unknown): void {
  memory.set(url, data);
  try {
    localStorage.setItem(LS_PREFIX + url, JSON.stringify({ t: Date.now(), v: data }));
  } catch {
    // Quota plein ou stockage indisponible : le cache mémoire suffit
  }
}

/** Attente avant relance : délai imposé par le serveur, sinon attente croissante (plus longue après un 429). */
function attenteAvantRelance(err: unknown, status: number | undefined, attempt: number): number {
  const imposee = (err as { retryAfterMs?: number } | undefined)?.retryAfterMs;
  if (imposee != null) return imposee;
  const pas = status === 429 ? 2500 : 800;
  return pas * (attempt + 1);
}

/**
 * Après un échec : renvoie false si l'erreur est définitive (erreur client hors 429, relancer ne changerait rien),
 * sinon attend le délai prévu quand une tentative reste disponible, puis renvoie true.
 */
async function preparerRelance(err: unknown, attempt: number, retries: number): Promise<boolean> {
  const status = err instanceof HttpError ? err.status : undefined;
  if (status && status < 500 && status !== 429) return false;
  if (attempt < retries) await new Promise((r) => setTimeout(r, attenteAvantRelance(err, status, attempt)));
  return true;
}

/** Erreur levée après la dernière tentative : HttpError d'origine, délai dépassé ou erreur réseau libellée. */
function erreurFinale(lastErr: unknown, label: string): HttpError {
  if (lastErr instanceof HttpError) return lastErr;
  if (lastErr instanceof DOMException && lastErr.name === "AbortError") return new HttpError(`${label} : délai dépassé`);
  return new HttpError(`${label} : ${(lastErr as Error)?.message ?? "erreur réseau"}`);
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
      if (!res.ok) throw erreurHttp(res, label);
      const data = (await res.json()) as T;
      validerReponse(data, label, valider);
      if (cache) memoriser(url, data);
      return data;
    } catch (err) {
      lastErr = err;
      if (!(await preparerRelance(err, attempt, retries))) break;
    } finally {
      clearTimeout(timer);
    }
  }
  throw erreurFinale(lastErr, label);
}
