<p align="center">
  <img src=".github/logo.svg" alt="Logo TERRA" height="96" />
</p>

<h1 align="center">TERRA</h1>

<p align="center">
  <strong>L'assolement piloté par la donnée.</strong><br />
  Vos parcelles en 3D, un diagnostic sol, climat et relief issu des bases publiques de référence,
  et une optimisation de l'assolement et des cultures associées, chiffrée en marge, en eau et en énergie.
</p>

<p align="center">
  <a href="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="React 19 · TypeScript · Vite" src="https://img.shields.io/badge/stack-React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Vite-1DA57C" />
  <img alt="MapLibre 3D" src="https://img.shields.io/badge/carte-MapLibre%203D-19170F" />
  <img alt="Supabase" src="https://img.shields.io/badge/donn%C3%A9es-Supabase%20%2B%20RLS-3ECF8E" />
  <img alt="Interface en français" src="https://img.shields.io/badge/interface-fran%C3%A7ais-lightgrey" />
</p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/"><img alt="Ouvrir TERRA" src="https://img.shields.io/badge/Ouvrir%20TERRA-www.helix--agence.fr%2Fterra-1DA57C?style=for-the-badge" /></a>
  <a href="https://www.helix-agence.fr/fr/terra/"><img alt="Présentation" src="https://img.shields.io/badge/Pr%C3%A9sentation-helix--agence.fr-19170F?style=for-the-badge" /></a>
</p>

<p align="center">
  <a href="#pourquoi-terra">Pourquoi TERRA</a>
  · <a href="#captures">Captures</a>
  · <a href="#fonctionnalités">Fonctionnalités</a>
  · <a href="#démarrer">Démarrer</a>
  · <a href="#architecture">Architecture</a>
  · <a href="#sécurité">Sécurité</a>
  · <a href="CONTRIBUTING.md">Contribuer</a>
</p>

## Pourquoi TERRA

- **Pensé pour l'exploitant.** Trois étapes : chercher sa commune, cliquer sur son champ, lire le
  diagnostic. Aucun jargon inutile, aucune installation : un navigateur suffit.
- **Des données réelles et citées.** RPG, IGN, SoilGrids, ERA5, NASA POWER : chaque indicateur
  affiche sa source, et vos propres mesures (analyse de terre, rendements) remplacent les estimations.
- **Décider en chiffres.** Marge, eau, électricité de pompage, risques climatiques : chaque scénario
  d'assolement se compare avant / après et résiste à des stress-tests (sécheresse, prix, énergie).
- **Le monde réel en 3D.** Photo aérienne IGN drapée sur le relief, bâtiments en volume, visite
  orbitale : on explore son exploitation comme sur un globe.
- **Vos données vous appartiennent.** Sans compte, tout reste dans le navigateur. Avec un compte,
  chaque ligne est protégée par des politiques RLS : personne d'autre ne peut la lire.

## Captures

<!-- Captures à venir : déposer les fichiers listés dans docs/images/README.md puis retirer ce commentaire.
<table>
  <tr>
    <td width="50%"><img src="docs/images/carte.png" alt="Carte en 3D : photo aérienne sur le relief, parcelles déclarées et bâtiments" /></td>
    <td width="50%"><img src="docs/images/diagnostic.png" alt="Diagnostic d'une parcelle : sol, climat, relief et risques" /></td>
  </tr>
  <tr><td align="center">Carte 3D et parcelles</td><td align="center">Diagnostic de parcelle</td></tr>
  <tr>
    <td><img src="docs/images/simulation.png" alt="Simulation d'assolement avec comparaison avant / après" /></td>
    <td><img src="docs/images/associations.png" alt="Cultures associées et plan en bandes" /></td>
  </tr>
  <tr><td align="center">Simulation d'assolement</td><td align="center">Cultures associées</td></tr>
  <tr>
    <td><img src="docs/images/suivi.png" alt="Suivi des résultats de campagne" /></td>
    <td><img src="docs/images/copilote.png" alt="Copilote IA" /></td>
  </tr>
  <tr><td align="center">Suivi des campagnes</td><td align="center">Copilote IA</td></tr>
</table>
-->

<p align="center"><sub>Captures en préparation : l'interface est en cours de finalisation.</sub></p>

## Fonctionnalités

| Espace | Fonction | Données |
|---|---|---|
| **Carte** | Recherche adresse / commune / GPS, vues Plan / Satellite / 3D (photo aérienne IGN drapée sur le relief, bâtiments BD TOPO en 3D, visite orbitale), parcelles agricoles déclarées (RPG) et hors PAC (RPG complété : vignes, vergers, maraîchage…), clic → diagnostic, dessin de parcelle hors RPG | Géoplateforme IGN, RPG (API Carto), RPG complété 2023 INRAE (tuiles PMTiles), relief Mapzen/Copernicus, RGE ALTI |
| **Diagnostic** | Sol (pH, texture, MO, N, densité, CEC), climat 10 ans (pluie, ETP, gel, degrés-jours, chaleur), relief (altitude, pente, exposition), risques (sécheresse, gel, échaudage, érosion, hydromorphie), cultures adaptées + marge/ha, prévisions 7 j | SoilGrids (ISRIC), Open-Meteo ERA5 → repli NASA POWER, RGE ALTI IGN → repli Copernicus DEM |
| **Exploitation** | Parcelles, cultures actuelles/précédentes, irrigation, cultures imposées, import GeoJSON, analyse de sol de laboratoire (prime sur SoilGrids) | Saisies utilisateur |
| **Simulation** | Optimisation sous contraintes (marge / diversité / résilience), part max par culture, volume d'eau, débouchés ; avant/après sur carte ; stress-tests (sécheresse, prix, électricité) ; export CSV / PDF ; scénarios enregistrés | Moteur TypeScript déterministe |
| **Culture mixte** | Associations classées pour la parcelle (LER, niveau de preuve, mécanismes), plan en bandes 3D découpé sur le contour réel et orienté selon la pente, calendrier, incompatibilités | Base de connaissances sourcée |
| **Suivi** | Campagnes réelles : rendement, prix, charges, électricité kWh/€, eau, aides → marge réelle, évolution avant/après ; les rendements mesurés remplacent les références | Saisies utilisateur |
| **Programme 2** | Lit le profil JSON de chaque parcelle et recommande : cultures classées (facteur limitant), irrigation nette mois par mois (mm, m³/ha), pertes de rendement en sec, rotation, couverts d'interculture, actions concrètes (chaulage, date de semis…) | FAO EcoCrop, FAO-56 (Kc), FAO-33 (Ky) |
| **Assistant IA** | Copilote qui calcule avant de répondre : il interroge le Programme 2 et le moteur d'assolement par appels d'outils (classer, évaluer, couverts, comparer, simuler un plan « et si… », bilan de l'exploitation), connaît la parcelle ouverte sur la carte, et n'invente aucun chiffre (voir docs/copilote.md) | API OpenAI, via une fonction serverless (clé côté serveur) |

## Démarrer

```bash
git clone https://github.com/Thomas-dvd/La-linea.git terra && cd terra
bun install                 # ou npm install
cp .env.example .env.local  # facultatif : comptes et copilote
bun run dev                 # http://localhost:5173
```

Sans configuration, tout fonctionne et les données sont enregistrées dans le navigateur. Pour les comptes et la synchronisation :

1. Créer un projet [Supabase](https://supabase.com) et exécuter `supabase/migrations/0001_terra_init.sql` (SQL Editor).
2. Renseigner `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (clé publique).
3. Pour l’assistant : une clé OpenAI dans `AI_API_KEY` et le nom du modèle dans `AI_MODEL` (côté serveur uniquement), et si besoin `ALLOWED_ORIGINS`.

| Commande | Rôle |
|---|---|
| `bun run dev` | serveur de développement |
| `bun run typecheck` | vérification des types |
| `bun run test` | tests du moteur agronomique |
| `bun run build` | build de production (base `/terra/`) |
| `python3 scripts/deploy_vercel.py . terra vite` | déploiement en production (voir [CONTRIBUTING.md](CONTRIBUTING.md)) |

## Déploiement

Projet Vercel `terra` (frontend statique + fonction `api/copilot.ts`), servi sous
`https://www.helix-agence.fr/terra/` par une réécriture du site Helix. Tout ce qu'il faut pour
l'intégration est dans [`integrations/helix/`](integrations/helix/README.md).

## Architecture

```
src/lib/data/      connecteurs : rpg, soil, climate, relief, geocode, diagnostic
src/lib/engine/    moteur pur testé : crops, suitability, risks, economics, optimizer, associations
src/lib/engine/programme2/  Programme 2 : profil parcelle → recommandations FAO (voir docs/programme2.md)
Soildata/          Programme 1 : connecteurs sol, climat, relief → profil parcelle
src/lib/           store (zustand), repo (Supabase | localStorage), strips (plan en bandes), planning
src/pages/         Carte, Exploitation, Simulation, Culture mixte, Suivi, Compte
api/copilot.ts     relais du copilote (clé côté serveur, contrôle d'origine, validation, limitation de débit)
supabase/          schéma + RLS (chaque ligne appartient à son propriétaire)
scripts/           déploiement Vercel, RPG complété (INRAE) : téléchargement et tuiles PMTiles
integrations/      intégration au site Helix (réécritures, CSP, page de présentation)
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

RPG © ASP/IGN (Licence Ouverte) · RPG complété 2023 © INRAE US ODR (Licence Ouverte) · Géoplateforme, ortho-photos, Plan IGN, RGE ALTI © IGN · SoilGrids © ISRIC (CC-BY 4.0) · Open-Meteo (CC-BY 4.0, ERA5 Copernicus) · NASA POWER · Libellés cultures : EuroCrops (CC-BY 4.0) · FAO EcoCrop, FAO-56, FAO-33 (FAO) · Références agronomiques citées dans `src/lib/engine/crops.ts` et `associations.ts`.

## Équipe

Projet porté par Medhi, Thomas et Rémy, avec [Helix](https://www.helix-agence.fr). Pour contribuer,
voir [CONTRIBUTING.md](CONTRIBUTING.md).
