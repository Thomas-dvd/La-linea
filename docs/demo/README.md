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

`demoN.mp4` (1280×720, 60 s au plus) et `demoN.gif` (8 Mo au plus) se régénèrent avec :

```bash
bun scripts/enregistrer-demos.ts            # les trois démos
bun scripts/enregistrer-demos.ts demo2      # une seule
```

Le script lance Vite sur le port 5195 si besoin (ou utilise `TERRA_URL`), pilote Chrome sans fenêtre par
le protocole DevTools et assemble les images avec ffmpeg (`FFMPEG`, défaut `/opt/homebrew/bin/ffmpeg`).
