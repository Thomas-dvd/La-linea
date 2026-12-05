# TERRA

Plateforme web d'aide à la décision agricole : diagnostic de parcelle à partir de données publiques réelles, optimisation de l'assolement, cultures associées (culture mixte), stress-tests, suivi des campagnes (rendement, coûts, électricité, eau) et copilote IA.

## Ce que fait la plateforme

| Espace | Fonction | Données |
|---|---|---|
| **Carte** | Recherche adresse / commune / GPS, vues Plan / Satellite / 3D (photo aérienne IGN drapée sur le relief, bâtiments BD TOPO en 3D, visite orbitale), parcelles agricoles déclarées (RPG), clic → diagnostic, dessin de parcelle hors RPG | Géoplateforme IGN, RPG (API Carto), relief Mapzen/Copernicus, RGE ALTI |
| **Diagnostic** | Sol (pH, texture, MO, N, densité, CEC), climat 10 ans (pluie, ETP, gel, degrés-jours, chaleur), relief (altitude, pente, exposition), risques (sécheresse, gel, échaudage, érosion, hydromorphie), cultures adaptées + marge/ha, prévisions 7 j | SoilGrids (ISRIC), Open-Meteo ERA5 → repli NASA POWER, RGE ALTI IGN → repli Copernicus DEM |
| **Exploitation** | Parcelles, cultures actuelles/précédentes, irrigation, cultures imposées, import GeoJSON, analyse de sol de laboratoire (prime sur SoilGrids) | Saisies utilisateur |
| **Simulation** | Optimisation sous contraintes (marge / diversité / résilience), part max par culture, volume d'eau, débouchés ; avant/après sur carte ; stress-tests (sécheresse, prix, électricité) ; export CSV / PDF ; scénarios enregistrés | Moteur TypeScript déterministe |
| **Culture mixte** | Associations classées pour la parcelle (LER, niveau de preuve, mécanismes), plan en bandes 3D découpé sur le contour réel et orienté selon la pente, calendrier, incompatibilités | Base de connaissances sourcée |
| **Suivi** | Campagnes réelles : rendement, prix, charges, électricité kWh/€, eau, aides → marge réelle, évolution avant/après ; les rendements mesurés remplacent les références | Saisies utilisateur |
| **Copilote IA** | Explique diagnostics et plans à partir du contexte calculé (ne produit pas de chiffres) | Modèle de langage configurable, via fonction serverless |

## Démarrer

```bash
npm install          # ou bun install
cp .env.example .env # renseigner les clés (facultatif)
npm run dev
```

Sans configuration, tout fonctionne et les données sont enregistrées dans le navigateur. Pour les comptes et la synchronisation :

1. Créer un projet [Supabase](https://supabase.com), exécuter `supabase/migrations/0001_terra_init.sql` (SQL Editor).
2. Renseigner `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.
3. Pour le copilote : `AI_API_KEY` et `AI_MODEL` (côté serveur uniquement), et si besoin `ALLOWED_ORIGINS`.

Déploiement : Vercel (frontend statique + `api/copilot.ts`), servi sous `https://www.helix-agence.fr/terra/` par une réécriture du site Helix (`base` Vite = `/terra/`). Ajouter les mêmes variables d'environnement dans le projet Vercel.

## Architecture

```
src/lib/data/      connecteurs : rpg, soil, climate, relief, geocode, diagnostic
src/lib/engine/    moteur pur testé : crops, suitability, risks, economics, optimizer, associations
src/lib/           store (zustand), repo (Supabase | localStorage), strips (plan en bandes), planning
src/pages/         Carte, Exploitation, Simulation, Culture mixte, Suivi, Compte
api/copilot.ts     relais du copilote (clé côté serveur, contrôle d'origine, validation, limitation de débit)
supabase/          schéma + RLS (chaque ligne appartient à son propriétaire)
scripts/           téléchargement RPG complété (INRAE)
```

## Sécurité

- Aucune clé secrète dans le navigateur : seules l'URL Supabase et la clé publique (anon) y sont exposées ; l'accès aux données est protégé par les politiques RLS (`owner = auth.uid()`).
- Le copilote n'accepte que les requêtes POST venant des origines autorisées, valide et borne les entrées, limite le débit par IP et ne renvoie jamais le détail des erreurs du fournisseur.
- En-têtes de sécurité (CSP stricte, HSTS, `X-Frame-Options`, `Permissions-Policy`) posés par le site hôte.

## Limites assumées

- Les références économiques sont des ordres de grandeur nationaux : chaque exploitant les remplace par ses chiffres (et ses rendements mesurés).
- L'adéquation sol × climat × relief est un modèle de pénalités explicable, pas un modèle de culture (STICS) : à valider avec un conseiller.
- SoilGrids est une estimation à 250 m : une analyse de terre saisie la remplace.
- Open-Meteo gratuit est limité (usage non commercial, quota par IP) : la plateforme bascule automatiquement sur NASA POWER ; prévoir une clé Open-Meteo commerciale en production.
- L'optimiseur est une recherche locale déterministe (heuristique) : résultats reproductibles, optimum non garanti.

## Sources et licences des données

RPG © ASP/IGN (Licence Ouverte) · Géoplateforme, ortho-photos, Plan IGN, RGE ALTI © IGN · SoilGrids © ISRIC (CC-BY 4.0) · Open-Meteo (CC-BY 4.0, ERA5 Copernicus) · NASA POWER · Libellés cultures : EuroCrops (CC-BY 4.0) · Références agronomiques citées dans `src/lib/engine/crops.ts` et `associations.ts`.
