# Comparaison au snapshot legacy

Oracle : `simulator/legacy/waar-lab/production-2026-08-09/`, déploiement Vercel `dpl_GD8cr9k326kr6auCiw8TQfrtPWce`.

## Correspondance fonctionnelle

| Fonction | Bundle legacy | Source reconstruite |
|---|---|---|
| Trois presets | `inferred`, `neutral`, `tactical` dans le chunk applicatif | `src/presets.ts` |
| Moteur actuel | gagnant `1,25`, perdant `0,90` | mêmes constantes, contrôlées par les vecteurs communs |
| Contres et ExtraBall | matrices 4 × 4 éditables | matrices typées et éditeur React |
| Monte-Carlo | FNV-1a + Mulberry32, Box-Muller au-delà de 119 essais | même ordre RNG et mêmes algorithmes dans `src/model.ts` |
| Comparaison A/B | même armée, même graine, référence séparée | comportement préservé |
| Import/export | JSON de configuration brut | format préservé et migration de `lossExponent` maintenue |
| Persistance | `waar-combat-lab:v1` | clé inchangée |

## Contrôles reproductibles

- `npm test` vérifie les cinq vecteurs de `simulator/vectors/current-model-v1.json`, les constantes, les puissances de référence, la reproductibilité et la migration des exports historiques.
- `npm run build` établit qu’une application statique peut être reconstruite depuis les sources et le lockfile.
- Le snapshot legacy reste inchangé et son intégrité continue d’être couverte par `simulator/SHA256SUMS`.

## Limites de comparaison

La reconstruction est comportementale : elle ne prétend pas retrouver les noms de composants ou l’organisation exacte des sources React perdues. Le CSS, les libellés, les presets et les contrôles visibles sont conservés. Les hashes du nouveau build diffèrent nécessairement du bundle Next.js historique.
