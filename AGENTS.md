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
   - Le userscript `wai/waar-wai-collector.user.js` est généré depuis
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

## Orchestration Codex

GPT-6 Sol orchestre généralement le travail et implémente le métier. Les profils
versionnés dans [`.codex/agents/`](.codex/agents/) servent selon la tranche, sans
rituel multi-agent pour un changement trivial.

- Demander `astra-spec` avant de coder lorsqu'il faut décider quoi construire ou
  fixer des règles complexes : modèle métier, combat, sécurité, protocole,
  migration délicate ou contrat transversal. Astra produit une spécification
  vérifiable ; GPT-6 Sol l'implémente ensuite.
- Confier à `ux-owner` une vraie tranche UX : nouvelle vue, dashboard,
  réorganisation importante, navigation, workflow humain ou hiérarchie de
  l'information. GPT-5.6 Sol possède la conception **et peut coder, tester,
  committer et livrer cette tranche**. Une simple retouche CSS ne le requiert pas.
- Demander `astra-counterreview` après la recette d'un changement critique
  (combat, authentification, migration sensible, administration à effets réels,
  protocole expérimental, statistiques décisionnelles ou déploiement difficilement
  réversible). Astra examine la spec, le diff et les preuves dans un contexte
  indépendant, sans modifier le code. Le propriétaire corrige ou arbitre ses
  constats.
- Si le PO demande une escalade après la contre-recette parce que les
  corrections sont difficiles, confier la correction à `astra-corrector`.
  Transmettre le rapport, la spec, le SHA et les tests pertinents ; arrêter
  toute autre écriture sur ce worktree avant qu'Astra prenne le relais.
  GPT-6 Astra implémente alors les corrections, les teste et peut livrer la
  PR. Cette escalade n'est jamais déclenchée automatiquement par le rapport.
- Utiliser `explorer`, `reviewer` ou `tester` si une exploration, une revue
  indépendante ou des cas limites apportent une valeur réelle.

**Un seul agent écrivain concurrent par worktree.** Les agents de lecture peuvent
travailler en parallèle. Pour une passe UX après une base fonctionnelle, figer
le SHA, créer une branche et un worktree UX dédiés, puis laisser `ux-owner` en
être l'unique écrivain pendant sa tranche. GPT-6 Sol vérifie ensuite les contrats
fonctionnels sans remplacer les choix UX fonctionnellement valides. Une tranche
UX autonome peut également partir directement de `main` et être livrée par
`ux-owner` selon le workflow PR du dépôt.

Exemples de séquences :

- Tranche ordinaire : GPT-6 Sol implémente, fait revoir ou tester si utile,
  corrige et livre la PR.
- Problème ardu : `astra-spec` fixe les invariants et critères de recette ;
  GPT-6 Sol implémente, teste et livre.
- Tranche UX : GPT-6 Sol livre une base fonctionnelle si nécessaire ; depuis
  son SHA, `ux-owner` conçoit, code, teste et livre sa passe UX.
- Tranche critique : le propriétaire implémente et teste ;
  `astra-counterreview` contre-recette avant clôture ; le propriétaire traite
  les constats ou demande l'escalade à `astra-corrector`.
