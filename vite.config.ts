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

/**
 * Build : la carte (MapLibre) est chargée à part, par import() dans App.tsx. On l'annonce dès le HTML
 * (modulepreload) pour que le navigateur la télécharge en parallèle du code principal au lieu d'attendre
 * qu'il soit exécuté. Même chose pour les polices du texte.
 */
function prechargements(): Plugin {
  let base = "/";
  return {
    name: "terra-prechargements",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return;
        const carte = Object.values(bundle).find(
          (c) => c.type === "chunk" && !!c.facadeModuleId?.endsWith("/src/components/SearchMap.tsx"),
        );
        if (!carte || carte.type !== "chunk") return;
        // Seulement pour les pages dont le code charge la carte (pas /versions.html, par exemple)
        const entree = ctx.chunk;
        const charges = entree
          ? [entree, ...entree.imports.map((f) => bundle[f])].flatMap((c) => (c?.type === "chunk" ? c.dynamicImports : []))
          : [];
        if (!charges.includes(carte.fileName)) return;
        // Le fichier de la carte et ceux qu'il importe statiquement (hors code principal déjà chargé)
        const deja = new Set(
          Object.values(bundle).flatMap((c) => (c.type === "chunk" && c.isEntry ? [c.fileName, ...c.imports] : [])),
        );
        const fichiers = [carte.fileName, ...carte.imports].filter((f) => !deja.has(f));
        // Polices du texte (Open Sauce Sans, latin) : sans préchargement, le navigateur ne les demande
        // qu'après l'exécution du JavaScript, quand React a rendu le premier texte.
        const polices = Object.keys(bundle).filter((f) => /open-sauce-sans-latin-\d+-normal-[^/]*\.woff2$/.test(f));
        return [
          ...polices.map((f) => ({
            tag: "link",
            attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: `${base}${f}` },
            injectTo: "head" as const,
          })),
          ...fichiers.map((f) => ({
            tag: "link",
            attrs: { rel: "modulepreload", crossorigin: true, href: `${base}${f}` },
            injectTo: "head" as const,
          })),
        ];
      },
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
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  const input = entreesBuild();
  return {
    // En production, TERRA est servi sous www.helix-agence.fr/terra/ (réécriture Vercel côté Helix).
    base: command === "build" ? (process.env.TERRA_BASE ?? "/terra/") : "/",
    plugins: [react(), devApi(), devVersions(), prechargements()],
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
    build: {
      chunkSizeWarningLimit: 2500,
      rolldownOptions: {
        ...(input ? { input } : {}),
        output: {
          // Bibliothèques dans leurs propres fichiers : leur nom (empreinte) ne change pas d'un déploiement
          // à l'autre tant que la version ne bouge pas, le navigateur les garde en cache (immutable).
          // MapLibre reste chargée à la demande avec la carte.
          codeSplitting: {
            groups: [
              { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              // JavaScript seulement : la feuille de style MapLibre reste dans le CSS principal (voir App.tsx)
              { name: "maplibre", test: /node_modules[\\/]maplibre-gl[\\/].*\.m?js$/ },
            ],
          },
        },
      },
    },
    test: { environment: "node" },
  } as never;
});
