# Comparaison aux snapshots legacy

Le harnais relie les modules reconstruits aux références immuables suivantes :

| Adaptateur | Module exécuté | Snapshot de comparaison |
|---|---|---|
| `public-current` | `waar-sim/src/engine.ts` | `legacy/waar-sim/production-2026-08-07/` |
| `lab-inferred` | `waar-lab/src/model.ts` avec le preset `inferred` | `legacy/waar-lab/production-2026-08-09/` |

Les configurations neutralisent la variance mais conservent les autres règles observables. Les deux scénarios utilisent la même graine, 100 itérations et une météo claire : l’attaquant gagne avec 1 000 soldats contre 100, puis perd dans la situation réciproque.

Les résultats attendus restent distincts par moteur. Le Lab applique notamment ses facteurs historiques attaque/défense et expose le **coût de remplacement restant après 90 % de récupération** ; le simulateur public expose le **coût d’infirmerie égal à 90 % des pertes**. Le harnais documente et verrouille cette différence au lieu de conclure à tort à une parité fonctionnelle.

Les snapshots restent inchangés. Leur intégrité et les correspondances détaillées demeurent documentées dans les fichiers `LEGACY-COMPARISON.md` propres à chaque application.
