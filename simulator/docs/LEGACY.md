# Inventaire et provenance du legacy

État constaté le 9 août 2026.

## `waar-sim`

- Production : `https://waar-sim.vercel.app`.
- Projet Vercel : `prj_dy2gC2GgIFFiKFXxrIOXGg6XqE9F`.
- Déploiement : `dpl_CFQnXkhrFVnnshrFPJ7Hw7WqviGD`, état `READY`, cible `production`.
- Création du déploiement : 7 août 2026.
- Forme récupérée : un unique `index.html` autonome, identique à la réponse HTTP de production au moment de l'inventaire.
- Sources non compilées : l'HTML contient directement CSS et JavaScript ; aucune codebase source plus structurée n'a été retrouvée.

## `waar-lab`

- Production : `https://waar-lab.vercel.app`.
- Projet Vercel : `prj_ab2NbrB2kDSC30Opsn4wlkp4fh7I`.
- Déploiement : `dpl_GD8cr9k326kr6auCiw8TQfrtPWce`, état `READY`, cible `production`.
- Création du déploiement : 9 août 2026.
- Forme récupérée : export statique Next.js, 11 fichiers utiles (`index.html`, favicon, configuration Vercel, CSS et chunks JavaScript).
- Sources React/TypeScript : absentes. Les chunks sont des artefacts compilés ; ils sont exécutables et redéployables, mais ne constituent pas une source maintenable.
- Correction présente : le preset legacy expose deux exposants distincts, gagnant `1,25` et perdant `0,90`, avec migration des anciennes configurations locales.

## Historique `waar-replica-lab`

Les fichiers `v0`, `v0.1` et `v0.2` proviennent des prototypes HTML conservés avant la séparation nette entre `waar-sim` et `waar-lab`. Ils ne correspondent à aucun produit actif et sont archivés sans modification.

## Intégrité et exécution

`SHA256SUMS` contient les empreintes des artefacts importés. Pour une vérification locale :

```sh
cd simulator
sha256sum -c SHA256SUMS
```

Pour servir un snapshot :

```sh
cd simulator/legacy/waar-sim/production-2026-08-07
python3 -m http.server 8080
```

Le même principe s'applique au dossier du Lab. Aucun secret, jeton, fichier `.env`, dépendance installée ou cache de build n'est inclus.
