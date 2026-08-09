# Dette technique WAI — snapshot RC0.12

Inventaire établi lors de l'import initial dans GitHub, le 9 août 2026.

## Dette constatée

1. **Modules userscript encore couplés à une fermeture commune** — collecte,
   domaine, stockage/client, UI et orchestration sont maintenant séparés sous
   `src/runtime`, avec un build reproductible identique à l'oracle RC0.12. Leur
   portée commune Tampermonkey limite encore les tests unitaires très fins ; les
   extractions suivantes pourront introduire des interfaces explicites par petits lots.
2. **Couverture serveur absente** — les trois Edge Functions Supabase n'ont pas
   de tests automatisés importés. Authentification, cloisonnement d'alliance,
   déduplication/conflits, fraîcheur et inférence reposent sur des validations
   manuelles.
3. **Schéma non reproductible** — seul un fragment `schema-preview` est présent ;
   les migrations complètes de la base et les politiques RLS ne sont pas encore
   matérialisées dans Git.
4. **Fixture DOM fragile** — la non-régression userscript repose sur une fixture
   synthétique reproduisant le Journal et sur un unique scénario intégré.
5. **Configuration du livrable manuelle** — la clé partagée est injectée dans la
   copie distribuée du userscript. Le dépôt ne contient qu'un placeholder afin
   d'éviter toute fuite.
6. **Dépendances externes non verrouillées de bout en bout** — Chart.js est chargé
   depuis un CDN et les imports Deno utilisent des specifiers npm distants.

## Plan de remboursement priorisé

### P0 — sécuriser et rendre le serveur reproductible

- publier les migrations Supabase complètes et les politiques RLS sans données ;
- ajouter des tests des Edge Functions couvrant auth, isolation inter-alliance,
  idempotence, conflits et validation des entrées ;
- documenter la configuration et le déploiement par environnements.

### P1 — séparer les responsabilités du userscript

- rendre progressivement autonomes les fragments parsing, événements, client API,
  stockage et UI déjà séparés par le build ;
- conserver ce snapshot RC0.12 comme oracle de comportement, sans le faire évoluer
  parallèlement aux nouvelles sources.

### P1 — élargir la non-régression

- ajouter des fixtures minimales par page Waar et des scénarios attaque, météo,
  armée, mine, pagination AJAX, erreurs réseau et réouverture de la vue Stats ;
- partager les vecteurs de simulation avec `owner:sim` et faire vérifier la parité
  par `owner:x`.

### P2 — durcir la chaîne de distribution

- automatiser la génération du userscript assaini et l'injection du secret hors Git ;
- vérifier l'intégrité des dépendances front distantes ou les embarquer au build ;
- rattacher chaque livrable de production à un tag ou une GitHub Release.

Chaque chantier non trivial doit être suivi dans une Issue WAI dédiée et livré
par petits changements préservant le comportement observable.
