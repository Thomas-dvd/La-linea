/**
 * Enregistre les démos (/demo1, /demo2, /demo3) en vidéo pour le README : MP4 1280×720 (60 s au plus)
 * et GIF léger (8 Mo au plus), dans docs/demo/.
 *
 * Utilisation : bun scripts/enregistrer-demos.ts [demo1 demo2 …]
 *   TERRA_URL   adresse de l'application (défaut : serveur Vite lancé par le script sur le port 5195)
 *   CHROME      chemin de Chrome (défaut : Google Chrome de macOS)
 *   FFMPEG      chemin de ffmpeg (défaut : /opt/homebrew/bin/ffmpeg)
 *
 * Chrome tourne sans fenêtre ; les images viennent du protocole DevTools (Page.startScreencast), sans
 * dépendance à installer. Les démos utilisent les vraies API : il faut une connexion internet.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const RACINE = resolve(import.meta.dir, "..");
const SORTIE = join(RACINE, "docs/demo");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FFMPEG = process.env.FFMPEG ?? "/opt/homebrew/bin/ffmpeg";
const PORT_DEBUG = 9333;
const LARGEUR = 1280;
const HAUTEUR = 720;
/** Durée maximale des vidéos : au-delà, la lecture est accélérée pour tenir */
const DUREE_MAX_S = 58;
const GIF_MAX_OCTETS = 8 * 1024 * 1024;
/** Délai maximal d'une démo (API lentes comprises) */
const DELAI_DEMO_MS = 120_000;

const demos = process.argv.slice(2).length ? process.argv.slice(2) : ["demo1", "demo2", "demo3"];

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function joignable(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

/** Serveur Vite lancé pour l'occasion si TERRA_URL n'est pas fourni */
async function serveur(): Promise<{ url: string; arreter: () => void }> {
  if (process.env.TERRA_URL) return { url: process.env.TERRA_URL.replace(/\/$/, ""), arreter: () => {} };
  const url = "http://localhost:5195";
  if (await joignable(url)) return { url, arreter: () => {} };
  const vite = Bun.spawn(["bun", "--bun", "x", "vite", "--port", "5195", "--strictPort"], {
    cwd: RACINE,
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 60 && !(await joignable(url)); i++) await attendre(500);
  return { url, arreter: () => vite.kill() };
}

/** Petit client du protocole DevTools : commandes avec réponse, et écoute des événements */
class Cdp {
  private id = 0;
  private attentes = new Map<number, (r: { result?: unknown; error?: unknown }) => void>();
  private ecouteurs: ((methode: string, params: Record<string, unknown>) => void)[] = [];
  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id && this.attentes.has(m.id)) {
        this.attentes.get(m.id)!(m);
        this.attentes.delete(m.id);
      } else if (m.method) for (const f of this.ecouteurs) f(m.method, m.params);
    });
  }
  static async ouvrir(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise((ok, ko) => {
      ws.addEventListener("open", ok);
      ws.addEventListener("error", ko);
    });
    return new Cdp(ws);
  }
  envoyer<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, ko) =>
      this.attentes.set(id, (r) => (r.error ? ko(new Error(`${method} : ${JSON.stringify(r.error)}`)) : ok(r.result as T))),
    );
  }
  ecouter(f: (methode: string, params: Record<string, unknown>) => void) {
    this.ecouteurs.push(f);
  }
  fermer() {
    this.ws.close();
  }
}

async function enregistrer(base: string, demo: string) {
  const profil = mkdtempSync(join(tmpdir(), "terra-chrome-"));
  const images = mkdtempSync(join(tmpdir(), `terra-${demo}-`));
  const chrome = Bun.spawn(
    [
      CHROME,
      "--headless=new",
      `--remote-debugging-port=${PORT_DEBUG}`,
      `--user-data-dir=${profil}`,
      `--window-size=${LARGEUR},${HAUTEUR}`,
      "--hide-scrollbars",
      "--mute-audio",
      "--no-first-run",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  try {
    // Onglet neuf créé par le protocole (l'onglet de départ peut être remplacé pendant le démarrage)
    let cible: { webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 40 && !cible; i++) {
      await attendre(250);
      try {
        const r = await fetch(`http://127.0.0.1:${PORT_DEBUG}/json/new?about:blank`, { method: "PUT" });
        if (r.ok) cible = (await r.json()) as typeof cible;
      } catch {
        /* Chrome démarre encore */
      }
    }
    if (!cible) throw new Error("Chrome ne répond pas");
    const cdp = await Cdp.ouvrir(cible.webSocketDebuggerUrl);
    await cdp.envoyer("Page.enable");
    await cdp.envoyer("Emulation.setDeviceMetricsOverride", { width: LARGEUR, height: HAUTEUR, deviceScaleFactor: 1, mobile: false });
    // Le rapport PDF de fin de démo n'est pas téléchargé pendant l'enregistrement
    await cdp.envoyer("Page.setDownloadBehavior", { behavior: "deny" }).catch(() => {});

    const trames: { fichier: string; t: number }[] = [];
    cdp.ecouter((methode, p) => {
      if (methode !== "Page.screencastFrame") return;
      const fichier = join(images, `${String(trames.length).padStart(5, "0")}.jpg`);
      writeFileSync(fichier, Buffer.from(String(p.data), "base64"));
      trames.push({ fichier, t: Number((p.metadata as { timestamp: number }).timestamp) });
      void cdp.envoyer("Page.screencastFrameAck", { sessionId: p.sessionId }).catch(() => {});
    });

    await cdp.envoyer("Page.navigate", { url: `${base}/${demo}` });
    await attendre(1000);
    await cdp.envoyer("Page.startScreencast", { format: "jpeg", quality: 85, maxWidth: LARGEUR, maxHeight: HAUTEUR });
    const debut = Date.now();
    for (;;) {
      await attendre(500);
      const r = await cdp.envoyer<{ result: { value: boolean } }>("Runtime.evaluate", {
        expression: "!!document.querySelector('[data-demo-etat=fin]')",
        returnByValue: true,
      });
      if (r.result.value) break;
      if (Date.now() - debut > DELAI_DEMO_MS) {
        console.warn(`${demo} : délai dépassé, enregistrement arrêté`);
        break;
      }
    }
    await attendre(1500);
    await cdp.envoyer("Page.stopScreencast");
    cdp.fermer();
    if (trames.length < 2) throw new Error(`${demo} : aucune image capturée`);

    // Liste ffconcat : chaque image dure jusqu'à la suivante (Chrome n'envoie une image qu'au changement)
    const fin = trames[trames.length - 1].t + 1.5;
    const lignes = ["ffconcat version 1.0"];
    trames.forEach((tr, i) => {
      lignes.push(`file '${tr.fichier}'`, `duration ${((trames[i + 1]?.t ?? fin) - tr.t).toFixed(3)}`);
    });
    lignes.push(`file '${trames[trames.length - 1].fichier}'`);
    const liste = join(images, "liste.txt");
    writeFileSync(liste, lignes.join("\n"));
    const duree = fin - trames[0].t;
    const vitesse = duree > DUREE_MAX_S ? DUREE_MAX_S / duree : 1;
    const accel = `setpts=${vitesse.toFixed(4)}*PTS`;

    mkdirSync(SORTIE, { recursive: true });
    const mp4 = join(SORTIE, `${demo}.mp4`);
    await ffmpeg([
      "-f", "concat", "-safe", "0", "-i", liste,
      "-vf", `${accel},scale=${LARGEUR}:${HAUTEUR}:force_original_aspect_ratio=decrease,pad=${LARGEUR}:${HAUTEUR}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p`,
      "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-movflags", "+faststart", "-an", mp4,
    ]);

    // GIF : accéléré (x1,5), image réduite et palette optimisée ; on réduit encore si le fichier dépasse 8 Mo
    const gif = join(SORTIE, `${demo}.gif`);
    for (const [largeur, ips] of [[720, 8], [640, 7], [560, 6], [480, 5]] as const) {
      await ffmpeg([
        "-i", mp4,
        "-vf", `setpts=PTS/1.5,fps=${ips},scale=${largeur}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        "-loop", "0", gif,
      ]);
      if (statSync(gif).size <= GIF_MAX_OCTETS) break;
    }
    const mo = (f: string) => (statSync(f).size / 1024 / 1024).toFixed(1);
    console.log(`${demo} : ${(duree * vitesse).toFixed(1)} s, ${mo(mp4)} Mo (MP4), ${mo(gif)} Mo (GIF)`);
  } finally {
    chrome.kill();
    await chrome.exited;
    rmSync(profil, { recursive: true, force: true });
    rmSync(images, { recursive: true, force: true });
  }
}

async function ffmpeg(args: string[]) {
  const p = Bun.spawn([FFMPEG, "-y", "-loglevel", "error", ...args], { stdout: "inherit", stderr: "inherit" });
  if ((await p.exited) !== 0) throw new Error(`ffmpeg a échoué : ${args.join(" ")}`);
}

const { url, arreter } = await serveur();
try {
  for (const demo of demos) await enregistrer(url, demo);
} finally {
  arreter();
}
