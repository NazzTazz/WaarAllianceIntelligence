# Inventaire et provenance du legacy

Ce document décrit l'état importé le 9 août 2026. Les snapshots de
`simulator/legacy/` sont historiques et immuables ; ils ne définissent plus les
produits actifs.

## `waar-sim`

- Production observée : `https://waar-sim.vercel.app`.
- Projet Vercel : `prj_dy2gC2GgIFFiKFXxrIOXGg6XqE9F`.
- Déploiement inventorié : `dpl_CFQnXkhrFVnnshrFPJ7Hw7WqviGD`, créé le 7 août
  2026 et alors dans l'état `READY`.
- Forme récupérée : un `index.html` autonome contenant CSS et JavaScript.

Une codebase TypeScript maintenable existe désormais dans `simulator/waar-sim/`.
Le snapshot demeure seulement un oracle historique.

## `waar-lab`

- Production observée : `https://waar-lab.vercel.app`.
- Projet Vercel : `prj_ab2NbrB2kDSC30Opsn4wlkp4fh7I`.
- Déploiement inventorié : `dpl_GD8cr9k326kr6auCiw8TQfrtPWce`, créé le 9 août
  2026 et alors dans l'état `READY`.
- Forme récupérée : export statique Next.js de onze fichiers utiles.

Une application React/TypeScript maintenable existe désormais dans
`simulator/waar-lab/`. Son preset courant reproduit le moteur Symfony vérifié ;
les autres presets restent expérimentaux.

## Prototypes `waar-replica-lab`

Les dossiers `v0`, `v0.1` et `v0.2` précèdent la séparation entre simulateur
public et Lab. Ils ne correspondent à aucun produit actif.

## Intégrité et exécution

```bash
cd simulator
sha256sum -c SHA256SUMS

cd legacy/waar-sim/production-2026-08-07
python3 -m http.server 8080
```

Une nouvelle référence reçoit un nouveau dossier daté et de nouvelles empreintes.
Les archives existantes ne sont jamais corrigées en place.
