# Intégration au site Helix

TERRA est un projet Vercel à part (`terra`), servi **sous le domaine du site Helix** à
`https://www.helix-agence.fr/terra/` par une réécriture (proxy) : aucun nouveau domaine, même origine
pour l'utilisateur. La page de présentation est `https://www.helix-agence.fr/fr/terra/`.

```
navigateur ──► www.helix-agence.fr/terra/*  ──(rewrite Vercel)──►  projet terra  (Vite + api/copilot)
               www.helix-agence.fr/fr/terra/  page de présentation statique du site Helix
```

## Fichiers

| Fichier | Rôle |
|---|---|
| `vercel.terra.json` | En-têtes (CSP propre à `/terra`, géolocalisation autorisée) et réécritures à fusionner dans le `vercel.json` du site Helix. |
| `build_terra_page.py` | Génère `fr/terra/index.html` à partir d'une page existante du site Helix (même en-tête et pied de page). |

## Mettre à jour le site Helix

1. Récupérer la source du site Helix (dépôt du site ou dernier déploiement du projet Vercel `helix`).
2. Dans son `vercel.json` :
   - la règle d'en-têtes générale doit avoir pour source `/((?!terra).*)` (sinon sa CSP stricte bloque la carte) ;
   - ajouter le bloc `headers` et les `rewrites` de `vercel.terra.json` (la destination est l'URL du projet `terra`).
3. Générer la page de présentation :
   ```bash
   python3 integrations/helix/build_terra_page.py <site>/fr/helix-ai/index.html <site>/fr/terra/index.html /terra
   ```
   puis ajouter `https://www.helix-agence.fr/fr/terra/` au `sitemap.xml`.
4. Déployer le site sur le projet Vercel `helix` (intégration Vercel ou script local hors du dépôt).

## Vérifier

```bash
curl -sI https://www.helix-agence.fr/terra/ | head -1          # 200
curl -sI https://www.helix-agence.fr/terra/carte | head -1     # 200 (route de l'application)
curl -sI https://www.helix-agence.fr/terra/assets/x.js | head -1  # 404 (pas de repli HTML sur un fichier)
curl -sI https://www.helix-agence.fr/fr/ | head -1             # 200 (le reste du site est intact)
```
