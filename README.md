# Waar

Dépôt commun du projet Waar Alliance Intelligence (WAI) et de ses simulateurs.
WAI collecte les observations visibles dans Waar, les consolide dans Supabase et
ouvre un simulateur de combat public sans automatiser d'action dans le jeu.

## Composants actifs

| Chemin | Rôle |
|---|---|
| `wai/src/` | sources modulaires du userscript Tampermonkey |
| `wai/waar-nazz-collector.user.js` | artefact généré et assaini du userscript |
| `wai/supabase/` | schéma, migrations, Edge Functions et tests serveur |
| `simulator/waar-sim/` | simulateur public TypeScript déployé sur Vercel |
| `simulator/waar-lab/` | reproduction du moteur courant et presets expérimentaux |
| `simulator/vectors/` | corpus canonique des règles de combat vérifiées |
| `simulator/scenarios/` | scénarios reproductibles communs au public et au Lab |
| `simulator/legacy/` | snapshots historiques immuables |

Le moteur Symfony réellement utilisé par Waar est l'autorité métier. Les facteurs
météo restent une approximation documentée lorsque l'interface du jeu n'expose pas
le taux d'impact exact.

## Démarrage rapide

Prérequis : Node.js 22 pour reproduire la CI ; Docker, Deno et la CLI Supabase pour
les tests serveur complets.

```bash
cd wai
npm ci
npm run build
npm run check
npm test

cd ../simulator
npm test

cd waar-sim
npm ci
npm test
npm run test:scenarios
npm run build

cd ../waar-lab
npm ci
npm run check
```

## Documentation de référence

- [`DEVELOPMENT-WORKFLOW.md`](DEVELOPMENT-WORKFLOW.md) — workflow normatif,
  sources de vérité, artefacts, migrations, tests et releases ;
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — checklist courte pour contribuer ;
- [`ARCHITECTURE-WAI.md`](ARCHITECTURE-WAI.md) — composants et frontières ;
- [`WAI-SIMULATOR-CONTRACT.md`](WAI-SIMULATOR-CONTRACT.md) — contrat entre le
  userscript, l'API et le simulateur ;
- [`TRANSVERSE-DECISIONS.md`](TRANSVERSE-DECISIONS.md) — décisions stabilisées ;
- [`wai/README.md`](wai/README.md) et [`simulator/README.md`](simulator/README.md)
  — documentation de chaque sous-projet.

Les Issues et pull requests GitHub suivent le travail en cours. Aucun fichier de
tâches parallèle n'est maintenu dans le dépôt.
