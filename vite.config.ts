import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** En développement, sert les fonctions /api/* (format Vercel) directement depuis Vite. */
function devApi(): Plugin {
  return {
    name: "terra-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/") || req.url.startsWith("/api/rpg-complement")) return next();
        const name = req.url.slice(5).split("?")[0];
        // Nom de fonction seulement : pas de chemin vers un autre fichier du projet
        if (!/^[a-z0-9-]+$/i.test(name)) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`);
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const raw = Buffer.concat(chunks).toString("utf8");
          const r = res as typeof res & { status: (n: number) => typeof r; json: (o: unknown) => void };
          r.status = (n: number) => { res.statusCode = n; return r; };
          r.json = (o: unknown) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
          // Seul le corps JSON est ajouté, sous la clé « body » (format Vercel) : rien d'autre n'est fusionné
          const body: unknown = raw ? JSON.parse(raw) : undefined;
          Object.defineProperty(req, "body", { value: body, enumerable: true, configurable: true });
          await mod.default(req, r);
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

/** En développement, adresses courtes vers les versions de l'interface : /v1 à /v10 et /versions. */
const VERSIONS: Record<string, string> = {
  "/versions": "/versions.html",
  "/v1": "/index.html",
  "/v2": "/agriculteur.html",
  "/v3": "/fiche.html",
  "/v4": "/v4.html",
  "/v5": "/v5.html",
  "/v6": "/v6.html",
  "/v7": "/v7.html",
  "/v8": "/v8.html",
  "/v9": "/v9.html",
  "/v10": "/v10.html",
};
function devVersions(): Plugin {
  return {
    name: "terra-dev-versions",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = (req.url ?? "").split("?");
        const target = VERSIONS[path.replace(/\/$/, "")];
        if (target) req.url = target + (query ? `?${query}` : "");
        next();
      });
    },
  };
}

/** Build : la v1 seule, sauf si TERRA_VERSIONS=1 (projet de test) : toutes les versions et la page /versions.html. */
function entreesBuild(): Record<string, string> | undefined {
  if (process.env.TERRA_VERSIONS !== "1") return undefined;
  const pages = [...new Set(Object.values(VERSIONS))].map((f) => f.slice(1));
  return Object.fromEntries(pages.map((f) => [f.replace(/\.html$/, ""), f]));
}

export default defineConfig(({ mode, command }) => {
  // Variables des fichiers .env copiées une à une (noms de variable valides seulement), sans fusion d'objet
  for (const [cle, valeur] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    if (/^\w+$/.test(cle)) process.env[cle] = valeur;
  }
  const input = entreesBuild();
  return {
    // En production, TERRA est servi sous www.helix-agence.fr/terra/ (réécriture Vercel côté Helix).
    base: command === "build" ? (process.env.TERRA_BASE ?? "/terra/") : "/",
    plugins: [react(), devApi(), devVersions()],
    server: {
      port: 5173,
      proxy: {
        "/api/rpg-complement": {
          target: "http://127.0.0.1:8001",
          changeOrigin: true,
        },
      },
    },
    optimizeDeps: { exclude: ["maplibre-gl"] },
    build: { chunkSizeWarningLimit: 2500, ...(input ? { rollupOptions: { input } } : {}) },
    test: { environment: "node" },
  } as never;
});
