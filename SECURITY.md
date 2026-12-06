# Politique de sécurité

## Signaler une faille

Ne publiez pas de faille dans une issue. Utilisez le signalement privé de GitHub :
[Security › Report a vulnerability](https://github.com/Thomas-dvd/La-linea/security/advisories/new).

Merci d'indiquer :

- l'adresse ou le fichier concerné ;
- les étapes pour reproduire ;
- l'effet constaté (données exposées, script exécuté, contournement d'une limite…).

Nous répondons sous 7 jours et publions le correctif sur `main`, puis en production.

## Périmètre

- l'application : https://www.helix-agence.fr/terra/ et https://terra-three-woad.vercel.app ;
- la fonction serveur `api/copilot.ts` ;
- les en-têtes et la politique de sécurité du contenu (`vercel.json`, `integrations/helix/`).

Les services publics de données (IGN, ISRIC, Open-Meteo, NASA POWER) sont hors périmètre : signalez-leur
directement.

Mesures en place : [docs/securite.md](docs/securite.md).
