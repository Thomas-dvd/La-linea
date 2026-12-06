<p align="center">
  <img src=".github/terra-logo.svg" alt="TERRA" height="110" />
  <br />
  <img src=".github/by-la-linea.svg" alt="by La Linea" height="34" />
</p>

<h1 align="center">TERRA</h1>

<p align="center">
  <strong>Faut-il mélanger ses cultures sur ce champ ? Lesquelles ? Combien ça rapporte ?</strong>
</p>

<p align="center">
  <a href="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Thomas-dvd/La-linea/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="React 19 · TypeScript · Vite" src="https://img.shields.io/badge/stack-React%2019%20%C2%B7%20TypeScript%20%C2%B7%20Vite-1f7a55" />
  <img alt="MapLibre 3D" src="https://img.shields.io/badge/carte-MapLibre%203D-0f2c20" />
  <img alt="Vitest" src="https://img.shields.io/badge/tests-Vitest-6E9F18" />
<a href="https://www.bettercallregis.com/"><img alt="Qualité Regis 100/100" src="https://img.shields.io/badge/qualit%C3%A9%20Regis-100%2F100-1f7a55" /></a>
  <img alt="Données publiques" src="https://img.shields.io/badge/donn%C3%A9es-RPG%20%C2%B7%20SoilGrids%20%C2%B7%20Open--Meteo-106846" />
  <img alt="Interface en français" src="https://img.shields.io/badge/interface-fran%C3%A7ais-lightgrey" />
</p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/"><img alt="Ouvrir TERRA" src="https://img.shields.io/badge/Ouvrir%20TERRA-www.helix--agence.fr%2Fterra-1f7a55?style=for-the-badge" /></a>
  <a href="https://www.helix-agence.fr/terra/demo1"><img alt="Voir la démo" src="https://img.shields.io/badge/Voir%20la%20d%C3%A9mo-Lille%20%C2%B7%20Somme%20%C2%B7%20Avesnois-cfb15d?style=for-the-badge" /></a>
  <a href="https://www.helix-agence.fr/fr/terra/"><img alt="Présentation" src="https://img.shields.io/badge/Pr%C3%A9sentation-helix--agence.fr-0f2c20?style=for-the-badge" /></a>
</p>

<p align="center">
  <a href="#démos">Démos</a>
  · <a href="#ce-que-fait-terra">Ce que fait TERRA</a>
  · <a href="#démarrage-rapide">Démarrage rapide</a>
  · <a href="#documentation">Documentation</a>
  · <a href="CONTRIBUTING.md">Contribuer</a>
</p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/demo1"><img src="docs/demo/demo1.webp" alt="Démo jouée seule : recherche de Bersée, clic sur un champ de blé de la Pévèle, profil du sol et du climat, associations classées, comparatif, sécheresse, climat 2050, aides PAC et rapport PDF" width="900" /></a>
</p>

<p align="center"><sub>Un champ de blé de la Pévèle, près de Lille : du clic sur la parcelle au rapport PDF, avec les vraies données publiques. <a href="https://www.helix-agence.fr/terra/demo1">Voir la démo en direct</a> · <a href="docs/demo/demo1.mp4">Vidéo HD (MP4)</a>.</sub></p>

## En bref

TERRA aide un agriculteur à choisir une culture mixte (plusieurs espèces semées ensemble) pour **son**
champ. Il part de la parcelle déclarée à la PAC, de son sol, de dix ans de climat et de son historique.
Il donne un verdict, le mélange conseillé, le gain en euros par hectare face à la culture seule, la fiche
de semis en PDF et le suivi de la saison.

**En ligne** : https://www.helix-agence.fr/terra/ (aussi https://terra-three-woad.vercel.app). **Démos jouées
seules** : [/terra/demo1](https://www.helix-agence.fr/terra/demo1), [/terra/demo2](https://www.helix-agence.fr/terra/demo2),
[/terra/demo3](https://www.helix-agence.fr/terra/demo3).

## Démos

Trois démos se jouent seules dans le navigateur, sur de vraies parcelles des Hauts-de-France déclarées à
la PAC (RPG 2024) : l'application déroule son parcours réel (recherche, carte, profil, associations,
comparatif, sécheresse, climat 2050, aides PAC, rapport PDF) avec les données publiques du moment.
Pause, rejouer, passer une étape : boutons en bas de l'écran.

<p align="center">
  <a href="https://www.helix-agence.fr/terra/demo1"><img src="docs/demo/demo1.webp" alt="Démo 1 : céréalier dans la Pévèle" width="900" /></a>
</p>

<p align="center"><sub>Démo 1 · Bersée (59), Pévèle : Paul, céréalier près de Lille, veut acheter moins d'azote. <a href="https://www.helix-agence.fr/terra/demo1"><strong>/terra/demo1</strong></a> · <a href="docs/demo/demo1.mp4">Vidéo HD (MP4)</a></sub></p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/demo2"><img src="docs/demo/demo2.webp" alt="Démo 2 : grandes cultures dans le Santerre" width="900" /></a>
</p>

<p align="center"><sub>Démo 2 · Estrées-Deniécourt (80), Santerre : Sophie veut garder fertiles ses limons profonds. <a href="https://www.helix-agence.fr/terra/demo2"><strong>/terra/demo2</strong></a> · <a href="docs/demo/demo2.mp4">Vidéo HD (MP4)</a></sub></p>

<p align="center">
  <a href="https://www.helix-agence.fr/terra/demo3"><img src="docs/demo/demo3.webp" alt="Démo 3 : éleveur dans l'Avesnois" width="900" /></a>
</p>

<p align="center"><sub>Démo 3 · Cartignies (59), Avesnois : Marc, éleveur laitier, veut produire ses protéines. <a href="https://www.helix-agence.fr/terra/demo3"><strong>/terra/demo3</strong></a> · <a href="docs/demo/demo3.mp4">Vidéo HD (MP4)</a></sub></p>

| Démo | Lieu | Enjeu | Résultat |
|---|---|---|---|
| [demo1](https://www.helix-agence.fr/terra/demo1) | Bersée (Nord), Pévèle, à 20 km de Lille : blé tendre, 13 ha | acheter moins d'engrais azoté | blé tendre et féverole : la légumineuse apporte l'azote au blé |
| [demo2](https://www.helix-agence.fr/terra/demo2) | Estrées-Deniécourt (Somme), Santerre : betterave, 11 ha | garder fertiles des limons profonds | orge et pois protéagineux, en tête du classement |
| [demo3](https://www.helix-agence.fr/terra/demo3) | Cartignies (Nord), Avesnois : maïs fourrage, 3,5 ha | nourrir le troupeau sans soja acheté | seigle et vesce, méteil fourrager du bocage |

Les démos répondent aussi sans le préfixe sur https://terra-three-woad.vercel.app/demo1. Le code est dans
[src/demo/](src/demo/) (scénarios déclaratifs, moteur de lecture testé, surcouche des légendes). Les vidéos
de [docs/demo/](docs/demo/) sont enregistrées avec Chrome et ffmpeg par un script gardé hors du dépôt (voir [docs/demo/README.md](docs/demo/README.md)).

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
| `bun --bun vitest run` | tests (283 tests, 28 fichiers) |
| `bun --bun vite build` | build de production (base `/terra/`) |
| `bun run build` | build complet comme sur Vercel : copie du worker MapLibre, types, build |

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
src/                    application React
  App.tsx               lit la variante, assemble les hooks et le squelette des écrans
  hooks/                état de l'application : parcelle active, profil, navigation, export PDF…
  components/app/       squelette des écrans : barre latérale, contenu, panneau de la carte, second site
  components/carte/     modules de la carte MapLibre (style, couches, événements, chargement RPG)
  components/parcours/  étapes du parcours : verdict, duel, fiche A4
  components/           cartes et écrans : fiche, décision, comparatif, aides, suivi, assistant
  demo/                 démos jouées seules (/demo1 à /demo3) : scénarios, moteur de lecture, lecteur
  lib/                  décision, aides PAC, implantation, suivi, PDF de décision, sortie de l'assistant
  lib/data/             connecteurs aux données publiques (RPG, géocodage, aides régionales)
Soildata/               profil de la parcelle : sol, climat, relief, historique, cache HTTP
Recommendation/         moteur en fonctions nommées : notes des plantes, bilan d'eau, associations, économie, rotation, climat 2050
ReportPdf/              rapport PDF de 4 pages, une fonction par section
api/copilot.ts          relais de l'assistant (fonction serverless Vercel), tests dans api/_tests/
docs/                   documentation
integrations/           intégration au site Helix
scripts/                serveur local du RPG complété
legacy/                 scripts de génération des données
supabase/               schéma SQL des comptes (non utilisé par le code actuel)
.github/                CI, modèles d'issue et de PR
*.html                  points d'entrée : index.html (production), variantes v2 à v10, versions.html
```

Les scripts de déploiement et d'enregistrement des démos sont gardés hors du dépôt. Rôle de chaque hook et
de chaque composant d'app : [docs/architecture.md](docs/architecture.md#organisation-du-code-front).
Sécurité : [SECURITY.md](SECURITY.md) et [docs/securite.md](docs/securite.md).

## Qualité du code

Le code est audité par [Regis](https://www.bettercallregis.com/) (Better Call Regis), responsable qualité qui
analyse les failles de code, les failles des librairies, les bugs et les mauvaises pratiques.

| Indicateur | Note |
|---|---|
| Failles de code | 100/100 |
| Failles de librairies | 100/100 |
| Bugs | 100/100 |
| Mauvaises pratiques | 100/100 |
| **Note globale** | **100/100** |

Audit du 6 décembre 2026 sur ce dépôt. Chaque problème relevé a été corrigé dans l'ordre de la feuille de
route Regis, avec tests, puis confirmé par un nouvel audit.

## Documentation

| Document | Contenu |
|---|---|
| [docs/README.md](docs/README.md) | index de la documentation |
| [docs/architecture.md](docs/architecture.md) | flux de données, dossiers, organisation du code front, API, sources externes |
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

| | Rôle |
|---|---|
| [Medhi Clabaut](https://www.linkedin.com/in/medhi-clabaut/) | plateforme, moteur, intégration, déploiement |
| [Thomas Daviaud](https://www.linkedin.com/in/thomas-daviaud/) | moteur de recommandation, données sol et climat, rapport PDF |
| [Rémy Jain](https://www.linkedin.com/in/remy-jain/) | design et interface |

Projet porté avec [Helix](https://www.helix-agence.fr) pendant le hackathon
Vibe Coding Arena II (La Linea, décembre 2026). Pour contribuer : [CONTRIBUTING.md](CONTRIBUTING.md).
