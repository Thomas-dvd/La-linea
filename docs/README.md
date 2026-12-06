# Documentation de TERRA

| Document | Pour qui | Contenu |
|---|---|---|
| [../README.md](../README.md) | tout le monde | présentation, démarrage rapide, structure |
| [architecture.md](architecture.md) | développeurs | flux de données de la parcelle au PDF, dossiers, organisation du code front (hooks, composants d'app, carte, démos), API, sources externes, stockage local |
| [moteur.md](moteur.md) | développeurs, agronomes | classement des associations, LER, rendements, marge brute, gain affiché, verdict |
| [sources-moteur.md](sources-moteur.md) | agronomes, relecteurs | valeurs chiffrées du moteur et leurs sources, audits détaillés en annexe |
| [deploiement.md](deploiement.md) | mainteneurs | projets Vercel, build, variables d'environnement, intégration Helix |
| [securite.md](securite.md) | mainteneurs | en-têtes HTTP, CSP, limites de l'assistant |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | contributeurs | branches, vérifications, conventions |
| [../SECURITY.md](../SECURITY.md) | tout le monde | signaler une faille |
| [../recommandations.md](../recommandations.md) | agronomes | catalogue des plantes et associations, sources scientifiques |
| [../integrations/helix/README.md](../integrations/helix/README.md) | mainteneurs | mise à jour du site Helix pour `/terra/` |
| [images/README.md](images/README.md) | contributeurs | captures attendues pour le README |
| [demo/README.md](demo/README.md) | tout le monde | démos jouées seules (/demo1 à /demo3), vidéos et leur régénération |

## Fichier utilisé par l'application

[agriculture_mixte_dossier_complet.md](agriculture_mixte_dossier_complet.md) est le dossier scientifique
affiché dans l'onglet Documentation de l'application (`src/lib/docSections.ts:1`). Le renommer ou le
déplacer casse le build.

## Tenir la documentation à jour

- `architecture.md` et `securite.md` citent le code par `fichier:ligne` ou par nom de fonction ;
  `moteur.md` cite les fonctions nommées du moteur. Après une modification, mettre à jour les renvois de
  la section concernée.
- Une nouvelle valeur chiffrée du moteur va dans `sources-moteur.md`, avec sa source.
- Une nouvelle variable d'environnement va dans `.env.example` (nom seulement), `deploiement.md` et le
  tableau du `README.md`.
