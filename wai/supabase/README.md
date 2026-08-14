# Supabase WAI

Ce dossier est la source reproductible du serveur WAI. Les trois Edge Functions
utilisent un jeton Bearer opaque validé côté serveur contre son empreinte SHA-256 ;
ce jeton n'est pas un JWT Supabase. Aucun navigateur n'accède directement aux tables.

## Environnements et secrets

Chaque environnement (`local`, `staging`, `production`) possède son propre projet,
ses propres données et ses propres secrets. Ne copiez jamais une clé de service ou
un jeton WAI dans Git.

Variables requises par les fonctions :

- `SUPABASE_URL` ;
- `SUPABASE_SERVICE_ROLE_KEY`.

Le jeton WAI brut n'est jamais stocké : seule son empreinte SHA-256 hexadécimale
est insérée dans `public.ingestion_credentials`. Chaque empreinte doit aussi avoir
au moins un couple autorisé dans `public.ingestion_credential_scopes` ; les trois
fonctions vérifient ce périmètre avant toute lecture ou écriture. Utilisez une
valeur distincte par environnement et désactivez une empreinte compromise avec
`active = false`.

## Validation locale

Prérequis : Docker et une version récente de la CLI Supabase.

```bash
supabase --version
supabase start
supabase db reset
supabase test db
npm test
supabase functions serve
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=<service-role-locale> \
npm run test:supabase:integration
```

`supabase db reset` applique toutes les migrations à une base vide. Le test pgTAP
vérifie la présence des neuf tables, RLS et l'absence de privilèges directs pour
`anon` et `authenticated`. Les tests Node couvrent les contrats réellement importés
par les Edge Functions. Les tests Deno appellent les handlers et la base réels :
authentification, périmètre de clé, concurrence, idempotence, quarantaine des
conflits, rollback d'une projection invalide et absence de fuite par
`evolution_detail`. Le workflow GitHub `WAI Supabase` reproduit cette séquence.

## Exécution des fonctions

Le fichier `config.toml` désactive volontairement la validation JWT de la gateway,
car WAI utilise son propre Bearer opaque. Chaque fonction effectue néanmoins la
même validation de longueur, vérifie l'empreinte active et impose son périmètre
`(source_player_id, alliance_key)` en base.

```bash
supabase functions serve --env-file supabase/.env.local
```

Le fichier `.env.local` est ignoré et ne doit contenir que les valeurs locales.

## Déploiement

Les migrations sont append-only dès qu'elles sont partagées : ne modifiez jamais
un fichier de migration fusionné ou appliqué. Ajoutez une nouvelle migration et
validez-la sur une reconstruction complète avec `supabase db reset`.

1. Lier explicitement la CLI au projet cible et vérifier son identifiant.
2. Comparer la liste des migrations locales et distantes.
3. Appliquer les migrations sur `staging`, exécuter les tests et les smoke tests HTTP.
4. Déployer séparément `waar-ingest`, `waar-status` et `waar-simulate`.
5. Répéter sur `production` uniquement après validation de staging.

```bash
supabase link --project-ref <project-ref>
supabase migration list
supabase db push
supabase functions deploy waar-ingest
supabase functions deploy waar-status
supabase functions deploy waar-simulate
```

Après déploiement, vérifier au minimum : OPTIONS, méthode refusée, Bearer absent,
Bearer invalide et une requête valide par fonction. Un déploiement de cette source
n'est pas automatique et nécessite les identifiants de l'environnement cible.

Le merge d'une PR valide la reproductibilité ; il n'autorise ni `db push` ni le
déploiement des fonctions en production. Ces opérations suivent explicitement la
séquence staging → production du workflow racine.
