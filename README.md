<p align="center">
  <img src=".github/logo.svg" alt="Logo TERRA" height="96" />
</p>

<h1 align="center">TERRA</h1>

<p align="center">
  <strong>Faut-il mélanger ses cultures sur ce champ ? Lesquelles ? Combien ça rapporte ?</strong>
</p>

<p align="center">
  <a href="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="React 19 · TypeScript · Vite" src="https://img.shields.io/badge/stack-React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Vite-1DA57C" />
  <img alt="MapLibre 3D" src="https://img.shields.io/badge/carte-MapLibre%203D-19170F" />
  <img alt="Interface en français" src="https://img.shields.io/badge/interface-fran%C3%A7ais-lightgrey" />
</p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/"><img alt="Ouvrir TERRA" src="https://img.shields.io/badge/Ouvrir%20TERRA-www.helix--agence.fr%2Fterra-1DA57C?style=for-the-badge" /></a>
  <a href="https://www.helix-agence.fr/fr/terra/"><img alt="Présentation" src="https://img.shields.io/badge/Pr%C3%A9sentation-helix--agence.fr-19170F?style=for-the-badge" /></a>
</p>

## En bref

TERRA aide un agriculteur à choisir une culture mixte (plusieurs espèces semées ensemble) pour **son**
champ. Il part de la parcelle déclarée à la PAC, de son sol, de dix ans de climat et de son historique.
Il donne un verdict, le mélange conseillé, le gain en euros par hectare face à la culture seule, la fiche
de semis en PDF et le suivi de la saison.

**Démo** : https://www.helix-agence.fr/terra/ (aussi https://terra-three-woad.vercel.app).

## Captures

<!-- Captures à venir : déposer les fichiers listés dans docs/images/README.md puis retirer ce commentaire.
<table>
  <tr>
    <td width="50%"><img src="docs/images/verdict.png" alt="Verdict pour une parcelle : mélange conseillé et gain par hectare" /></td>
    <td width="50%"><img src="docs/images/champ-3d.png" alt="Le mélange dessiné en bandes sur le champ en 3D" /></td>
  </tr>
  <tr><td align="center">Verdict</td><td align="center">Le mélange sur le champ</td></tr>
  <tr>
    <td><img src="docs/images/duel.png" alt="Comparaison culture seule et mélange selon le prix et l'année" /></td>
    <td><img src="docs/images/fiche.png" alt="Fiche de semis A4 imprimable" /></td>
  </tr>
  <tr><td align="center">Culture seule ou mélange</td><td align="center">Fiche de semis</td></tr>
</table>
-->

<p align="center"><sub>Captures à venir : voir <a href="docs/images/README.md">docs/images/README.md</a>.</sub></p>

## Ce que fait TERRA

1. **Je trouve mon champ** : recherche par commune, adresse ou GPS, puis clic sur la parcelle déclarée
   (RPG) ou sur une parcelle hors PAC (RPG complété 2023).
2. **TERRA calcule le profil** : sol (SoilGrids), climat sur 10 ans (Open-Meteo, repli NASA POWER),
   relief (IGN), cultures des années passées (RPG).
3. **TERRA classe 28 associations** de 64 plantes et donne un verdict : « Semez », « Essayez sur une
   bande » ou « Plutôt pas ici », avec le gain ou la perte en €/ha.
4. **Je vois le mélange en bandes**, en 3D, sur le contour réel du champ.
5. **J'imprime la fiche** (PDF) et **je suis ma saison** étape par étape.

D'autres onglets détaillent la rotation, l'itinéraire, le comparatif culture seule contre mélange, les
aides PAC, l'année sèche, le climat 2050 et l'échelle de l'exploitation. Un assistant répond aux
questions à partir des chiffres calculés par TERRA, sans en inventer.

Sans compte : les données restent dans le navigateur.

## Démarrage rapide

Prérequis : [Bun](https://bun.sh).

```bash
git clone https://github.com/Thomas-dvd/La-linea.git terra && cd terra
bun install
bun run dev                 # http://localhost:5173
```

Aucune configuration n'est nécessaire. Seul l'assistant demande des variables côté serveur.

| Commande | Rôle |
|---|---|
| `bun run dev` | serveur de développement (sert aussi `api/`) |
| `bun --bun tsc -b` | vérification des types |
| `bun --bun vitest run` | tests |
| `bun --bun vite build` | build de production (base `/terra/`) |

## Variables d'environnement

Copier `.env.example` en `.env.local` si besoin. Ne jamais commiter de valeur.

| Variable | Rôle |
|---|---|
| `AI_API_KEY` | clé de l'assistant, côté serveur |
| `AI_MODEL` | modèle de l'assistant |
| `AI_REASONING_EFFORT` | facultatif : `none`, `low`, `medium`, `high` |
| `ALLOWED_ORIGINS` | facultatif : origines en plus autorisées à appeler l'assistant |
| `VITE_RPGC_PMTILES_URL` | facultatif : adresse des tuiles du RPG complété |
| `TERRA_BASE`, `TERRA_VERSIONS` | facultatif, au build : base des URL, variantes d'interface |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | présentes dans `.env.example`, pas lues par le code actuel |

Détail dans [docs/deploiement.md](docs/deploiement.md#variables-denvironnement).

## Structure du dépôt

```
src/               application React : App.tsx, écrans (components/), logique (lib/), connecteurs (lib/data/)
Soildata/          profil de la parcelle : sol, climat, relief, historique, cache HTTP
Recommendation/    moteur : notes des plantes, bilan d'eau, associations, économie, rotation, climat 2050
ReportPdf/         rapport PDF de 4 pages
api/copilot.ts     relais de l'assistant (fonction serverless Vercel)
docs/              documentation
integrations/      intégration au site Helix
scripts/           déploiement Vercel, serveur local du RPG complété
legacy/            scripts de génération des données
supabase/          schéma SQL des comptes (non utilisé par le code actuel)
*.html             points d'entrée : index.html (production), variantes v2 à v10, versions.html
```

## Documentation

| Document | Contenu |
|---|---|
| [docs/README.md](docs/README.md) | index de la documentation |
| [docs/architecture.md](docs/architecture.md) | flux de données, dossiers, API, sources externes |
| [docs/moteur.md](docs/moteur.md) | classement, LER, rendements, marge brute, gain affiché |
| [docs/sources-moteur.md](docs/sources-moteur.md) | valeurs chiffrées et leurs sources |
| [docs/deploiement.md](docs/deploiement.md) | Vercel, variables, intégration Helix |
| [docs/securite.md](docs/securite.md) | en-têtes, CSP, limites de l'assistant |
| [CONTRIBUTING.md](CONTRIBUTING.md) | branches, vérifications, conventions |

## Limites

- Prix, rendements et charges sont des références nationales ou régionales : des ordres de grandeur, à
  remplacer par les chiffres de l'exploitation.
- SoilGrids est une estimation à 250 m ; une analyse de terre reste plus juste.
- Les services publics de données sont gratuits et parfois saturés. TERRA prend alors une source de
  repli et garde le meilleur profil obtenu pour chaque parcelle.
- TERRA aide à décider : il ne remplace ni un conseiller ni un essai sur une bande.

## Sources et licences des données

RPG © ASP/IGN (Licence Ouverte) · RPG complété © INRAE · Géoplateforme, ortho-photos, RGE ALTI © IGN ·
SoilGrids © ISRIC (CC-BY 4.0) · Open-Meteo (CC-BY 4.0, ERA5 Copernicus) · NASA POWER · FAO EcoCrop.
Sources du chiffrage : [docs/sources-moteur.md](docs/sources-moteur.md) ; sources des associations :
[recommandations.md](recommandations.md).

## Équipe

Projet porté par Medhi, Thomas et Rémy, avec [Helix](https://www.helix-agence.fr), pendant le hackathon
Vibe Coding Arena II (La Linea, décembre 2026). Pour contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
