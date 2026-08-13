# Comparaison aux snapshots legacy

Le harnais relie les modules reconstruits aux références immuables suivantes :

| Adaptateur | Module exécuté | Snapshot de comparaison |
|---|---|---|
| `public-current` | `waar-sim/src/engine.ts` | `legacy/waar-sim/production-2026-08-07/` |
| `lab-current` | `waar-lab/src/model.ts` avec le preset `inferred` | `legacy/waar-lab/production-2026-08-09/` |

Les configurations neutralisent la variance mais conservent les autres règles observables. Les deux scénarios utilisent la même graine, 100 itérations et une météo claire : l’attaquant gagne avec 1 000 soldats contre 100, puis perd dans la situation réciproque.

Le preset courant du Lab et le simulateur public appliquent désormais les mêmes puissances, la même courbe Symfony et le même coût théorique de soin. Leurs moyennes peuvent différer légèrement car leurs séquences pseudo-aléatoires ne consomment pas les tirages au même endroit ; les ratios, issues et règles restent identiques.

Les snapshots restent inchangés. Leur intégrité et les correspondances détaillées demeurent documentées dans les fichiers `LEGACY-COMPARISON.md` propres à chaque application.
