# Consignes de travail pour les agents

Ces règles s'appliquent à tout le dépôt. Le workflow détaillé et normatif est
décrit dans [`DEVELOPMENT-WORKFLOW.md`](DEVELOPMENT-WORKFLOW.md).
Le périmètre du projet est fixé dans
[`PROJECT-BOUNDARIES.md`](PROJECT-BOUNDARIES.md).
La cible et les invariants du portage VPS sont fixés dans
[`VPS-MIGRATION-ARCHITECTURE.md`](VPS-MIGRATION-ARCHITECTURE.md).

## Règles non négociables

1. Partir de `main`, travailler sur une branche dédiée et livrer par pull request.
2. Ne jamais modifier directement un artefact généré.
   - Le userscript `wai/waar-nazz-collector.user.js` est généré depuis
     `wai/src/userscript.meta.js` et `wai/src/runtime/*.js`.
   - Modifier les sources modulaires, exécuter `npm run build` dans `wai/`, puis
     committer ensemble les sources et le userscript régénéré.
   - `npm run check` doit refuser toute divergence entre source et artefact.
3. Ne jamais committer `dist/`, `node_modules/`, un fichier `.env`, un jeton, une
   clé Supabase ou des données réelles de joueur.
4. Ne pas modifier les snapshots de `simulator/legacy/`. Ils sont immuables ; une
   nouvelle référence se place dans un nouveau dossier daté avec ses empreintes.
5. Ne jamais réécrire une migration Supabase déjà partagée. Ajouter une nouvelle
   migration et valider une reconstruction depuis une base vide.
6. Ne jamais importer ou publier de source privée, dump, secret ou donnée joueur
   provenant de Waar. Aucun contrôle WAI ne doit exiger l'accès à son dépôt privé.
7. Toute règle de combat modifiée doit être confrontée aux preuves disponibles et,
   lorsqu'un accès est explicitement autorisé, au moteur Waar. Elle est ensuite
   répercutée sur l'API, le simulateur public et le preset courant du Lab, puis
   couverte par les vecteurs et scénarios communs. Sa date et son niveau de preuve
   sont documentés.
8. Ne pas présenter une hypothèse, un snapshot legacy ou un preset expérimental
   comme une règle du moteur actuel.
9. Pendant l'epic #55, livrer les issues #56 à #63 dans l'ordre par PR atomiques
   repartant du `main` précédent. Supabase reste le chemin actif jusqu'à #63 : ne
   pas supprimer ou présenter comme active une surface remplacée seulement en
   cible.

## Vérifications avant PR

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

Si `wai/supabase/**` change, exécuter aussi la pile locale décrite dans
[`wai/supabase/README.md`](wai/supabase/README.md). Documenter dans la PR les
commandes réellement exécutées et toute vérification impossible localement.
