# Démos jouées seules

Trois scénarios sur de vraies parcelles des Hauts-de-France (RPG 2024, vérifiées sur l'API Carto IGN).
À l'ouverture de l'adresse, l'application déroule seule son parcours réel, avec des légendes.

| Adresse | Lieu | Parcelle (lon, lat) | Histoire |
|---|---|---|---|
| [/terra/demo1](https://www.helix-agence.fr/terra/demo1) | Bersée (59), Pévèle | 3.15, 50.49 · blé tendre, 13 ha | Paul, céréalier près de Lille, veut acheter moins d'azote |
| [/terra/demo2](https://www.helix-agence.fr/terra/demo2) | Estrées-Deniécourt (80), Santerre | 2.83, 49.88 · betterave, 11 ha | Sophie veut garder fertiles ses limons profonds |
| [/terra/demo3](https://www.helix-agence.fr/terra/demo3) | Cartignies (59), Avesnois | 3.85, 50.08 · maïs, 3,5 ha | Marc, éleveur laitier, veut produire ses protéines |

## Fonctionnement

- `src/demo/scenarios.ts` : les étapes de chaque démo (légende, action, durée d'affichage, délai maximal).
- `src/demo/moteur.ts` : logique de lecture pure (attente de l'état prêt, délai maximal si une API tarde,
  pause, progression, adresse `/demoN`), testée par `moteur.test.ts`.
- `src/demo/LecteurDemo.tsx` : exécute les actions sur l'application (via l'objet `pilote` passé par
  `App.tsx`) et affiche légendes, barre de progression et boutons.

Une étape attend que l'application soit prête (parcelle sélectionnée, profil chargé, associations
calculées), puis reste affichée sa durée. Si une API ne répond pas dans le délai, la démo continue.
Pour l'association retenue, une étape peut préférer un nom (`prefere`) parmi les quatre premières.

## Vidéos

| Fichier | Définition | Durée | Taille | Usage |
|---|---|---|---|---|
| `demo1.mp4`, `demo2.mp4`, `demo3.mp4` | 1920×1080, 30 images/s | 60 s | 8,1 à 8,2 Mo chacun | Vidéo HD, liée depuis le README |
| `demo1.webp`, `demo2.webp`, `demo3.webp` | 1280×720, 10 images/s | 60 s | 8,7 à 8,9 Mo chacun | Image animée du README, cliquable vers la démo en direct |

Réglages :

- **Capture** : fenêtre de 1280×720 en densité 2 (`deviceScaleFactor: 2`, soit 2560×1440), images JPEG
  qualité 95 du protocole DevTools, à vitesse réelle tant que la démo tient en 60 s.
- **MP4** : H.264 (`libx264 -preset slow -crf 18 -pix_fmt yuv420p -movflags +faststart`), mise à
  l'échelle lanczos en 1920×1080, sans son.
- **WebP** : 10 images/s, 1280 px (lanczos), qualité 80, sans accélération. GitHub n'affiche pas les
  `<video>` pointant vers des fichiers du dépôt ni les images de plus de 10 Mo ; un GIF net à 960 px et
  8 images/s dépassait déjà 10 Mo, d'où le WebP animé.

Ces fichiers sont produits par un script d'enregistrement gardé hors du dépôt, avec les outils de
déploiement de l'équipe (`outils/enregistrer-demos.ts`, à côté du dossier du dépôt) :

```bash
TERRA_DEPOT=/chemin/vers/La-linea bun enregistrer-demos.ts            # les trois démos
TERRA_DEPOT=/chemin/vers/La-linea bun enregistrer-demos.ts demo2      # une seule
```

Il lance Vite sur le port 5195 si besoin (ou utilise `TERRA_URL`), pilote un Chrome local sans fenêtre
par le protocole DevTools (`CHROME`), assemble les images avec ffmpeg (`FFMPEG`, défaut
`/opt/homebrew/bin/ffmpeg`) et le WebP avec Pillow (`python3`). Les démos interrogent les vraies API :
il faut une connexion internet. Compter environ 2 minutes par démo.
