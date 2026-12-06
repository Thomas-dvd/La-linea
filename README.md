<p align="center">
  <img src=".github/logo.svg" alt="Logo TERRA" height="96" />
</p>

<h1 align="center">TERRA</h1>

<p align="center">
  <strong>Faut-il mélanger ses cultures sur ce champ ? Lesquelles ? Combien ça rapporte ?</strong><br />
  TERRA répond champ par champ, à partir du vrai sol, de dix ans de climat et de l'historique de la parcelle,
  avec le gain en euros, la fiche de semis et le suivi de la saison.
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

<p align="center">
  <a href="#le-problème">Le problème</a>
  · <a href="#ce-que-fait-terra">Ce que fait TERRA</a>
  · <a href="#fonctionnalités">Fonctionnalités</a>
  · <a href="#impact">Impact</a>
  · <a href="#démarrer">Démarrer</a>
  · <a href="#architecture">Architecture</a>
  · <a href="#limites-assumées">Limites</a>
</p>

## Le problème

Les cultures mélangées (céréale + légumineuse, couverts associés…) font baisser les engrais et les
traitements, protègent le sol et stabilisent les récoltes. Mais un agriculteur ne sait pas **lesquelles
choisir pour son champ**, ni **si elles lui rapporteront plus que sa culture seule**. Les logiciels de
gestion de ferme ne répondent pas à cette question.

TERRA ne fait que ça, et le fait jusqu'au bout : on ne devient pas « un logiciel de plus » à côté des
outils que l'exploitant utilise déjà.

## Ce que fait TERRA

1. **Je clique sur mon champ.** Recherche par commune, adresse ou GPS, puis un clic sur la parcelle
   déclarée à la PAC (ou un champ dessiné à la main).
2. **TERRA me donne un verdict.** « Semez », « Essayez sur une bande » ou « Plutôt pas ici », avec le
   mélange conseillé et le gain ou la perte en euros par hectare par rapport à la culture seule.
3. **Je vois le mélange sur mon champ**, en bandes, en 3D, découpé sur le contour réel.
4. **J'imprime la fiche de semis** (semences, doses, calendrier, points à voir avec la coopérative).
5. **Je suis ma saison**, étape par étape, du semis à la récolte.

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

<p align="center"><sub>Captures à venir.</sub></p>

## Fonctionnalités

| Espace | Ce qu'on y trouve |
|---|---|
| **Carte** | Recherche commune / adresse / GPS, vue satellite et relief 3D, parcelles déclarées (RPG), dessin d'un champ hors PAC |
| **Fiche parcelle** | Recommandation en une page : verdict, mélange conseillé, gain €/ha, raisons, version PDF |
| **Vue d'ensemble** | Sol (pH, texture, réserve en eau, cailloux), climat sur 10 ans, pente et exposition, cultures des années passées |
| **Cultures mixtes** | 28 associations confrontées au sol et au climat du champ (64 plantes), notées et expliquées ; plan en bandes 3D sur le contour réel |
| **Rotation** | Contrôle de la rotation avec l'historique de la parcelle et la règle PAC (BCAE 7) |
| **Itinéraire** | Dates de semis, densités, récolte, points de vigilance |
| **Comparatif** | Culture seule contre mélange : marge, prix de vente, année sèche / normale / humide |
| **Aides PAC** | Aides liées aux cultures mélangées et aux légumineuses, repérées pour la parcelle |
| **Exploitation** | Le mélange étendu à une part des terres de la ferme : gain, aides, azote et CO₂ évités |
| **Sécheresse** | Bilan d'eau mois par mois et comportement en année sèche |
| **Climat 2050** | Le mélange tiendra-t-il avec le climat attendu ? |
| **Suivi de saison** | Les étapes de la saison cochées une à une, enregistrées dans le navigateur |
| **Documentation** | Méthode, sources et hypothèses, consultables dans l'outil |
| **Assistant** | Répond aux questions sur la parcelle en relançant les calculs de TERRA, sans inventer de chiffre |

Sans compte et sans installation : tout se passe dans le navigateur.

## Impact

Pour chaque mélange, TERRA chiffre :

- **l'engrais azoté évité** (kg N/ha), grâce aux légumineuses qui fixent l'azote de l'air ;
- **les traitements évités**, quand le mélange réduit la pression des maladies et des ravageurs ;
- **le CO₂ évité** (kg CO₂e/ha) lié à l'engrais non acheté ;
- **la stabilité de la récolte** en année sèche, donc moins de récoltes perdues ;
- **l'eau** : le bilan mois par mois évite d'irriguer pour rien ou de semer une culture trop gourmande.

Moins d'intrants achetés pour rien et moins de récoltes perdues : c'est là que TERRA réduit le gaspillage.

## Démarrer

```bash
git clone https://github.com/Thomas-dvd/La-linea.git terra && cd terra
bun install
bun run dev                 # http://localhost:5173
```

Aucune configuration n'est nécessaire. L'assistant demande une clé côté serveur (`AI_API_KEY`,
`AI_MODEL`, voir `.env.example`) ; sans elle, le reste de l'outil fonctionne.

| Commande | Rôle |
|---|---|
| `bun --bun tsc -b` | vérification des types |
| `bun --bun vitest run` | tests (moteur, décision, aides, suivi, PDF) |
| `bun --bun vite build` | build de production (base `/terra/`) |
| `python3 scripts/deploy_vercel.py . terra vite` | déploiement (voir [CONTRIBUTING.md](CONTRIBUTING.md)) |

## Architecture

```
Soildata/          profil de la parcelle : sol (SoilGrids), climat (Open-Meteo, repli NASA POWER), relief (IGN)
Recommendation/    moteur : adéquation des plantes, associations, économie, rotation, bilan d'eau, climat 2050
src/lib/           décision (verdict, gain), aides PAC, implantation et bandes, suivi de saison, PDF
src/lib/data/      connecteurs : RPG (IGN API Carto), géocodage, aides
src/components/    écrans : carte, fiche, cultures mixtes, comparatif, suivi, assistant…
api/copilot.ts     relais de l'assistant (clé côté serveur, contrôle d'origine, limitation de débit)
integrations/      intégration au site Helix (réécritures, page de présentation)
```

## Limites assumées

- Les prix, rendements et charges sont des références nationales : ce sont des ordres de grandeur,
  à remplacer par les chiffres de l'exploitation.
- SoilGrids est une estimation à 250 m ; une analyse de terre reste plus juste.
- Les services publics de données sont gratuits et parfois saturés. Quand l'un ne répond pas, TERRA
  prend une source de repli : le résultat peut alors varier légèrement d'un chargement à l'autre.
- TERRA aide à décider : il ne remplace ni l'avis d'un conseiller ni un essai sur une bande.

## Sources et licences des données

RPG © ASP/IGN (Licence Ouverte) · Géoplateforme, ortho-photos, RGE ALTI © IGN · SoilGrids © ISRIC (CC-BY 4.0) ·
Open-Meteo (CC-BY 4.0, ERA5 Copernicus) · NASA POWER · FAO EcoCrop · références des associations dans
[`recommandations.md`](recommandations.md).

## Équipe

Projet porté par Medhi, Thomas et Rémy, avec [Helix](https://www.helix-agence.fr), pendant le hackathon
Vibe Coding Arena II (La Linea, décembre 2026). Pour contribuer, voir [CONTRIBUTING.md](CONTRIBUTING.md).
