# Dette technique WAI — snapshot RC0.12

Inventaire établi lors de l'import initial dans GitHub, le 9 août 2026.

## Dette constatée

1. **Userscript monolithique** — `waar-nazz-collector.user.js` regroupe collecte,
   parsing HTML, stockage, réseau, enrichissement DOM, panneau et graphiques sur
   1 629 lignes. Le fichier est simultanément source et livrable.
2. **Couverture serveur à élargir** — la pile locale couvre maintenant les trois
   handlers, l'authentification, l'isolation inter-alliance, la concurrence,
   l'idempotence, les conflits et le rollback. Il reste à ajouter des scénarios
   métier plus riches pour les séries temporelles et l'inférence du simulateur.
3. **Schéma reproductible à confronter à la production** — la migration complète,
   ses contraintes, index et protections RLS sont versionnés. Avant tout déploiement,
   un `db diff` contrôlé doit encore confirmer l'absence d'écart avec la base active.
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

- extraire progressivement parsing, modèle d'événements, client API, stockage et
  UI en modules testables ;
- produire le userscript par un build reproductible ;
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
