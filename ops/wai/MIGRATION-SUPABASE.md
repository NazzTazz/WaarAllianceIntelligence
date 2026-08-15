# Migration finale Supabase vers PostgreSQL

Cette procédure réalise la bascule de l'issue #63. Elle ne migre que les neuf
tables WAI v2 et d'autorisation utilisées par l'API autonome. Les cinq tables
legacy restent dans Supabase et ne sont pas recopiées.

Le script ne reçoit jamais de dump versionné : il exporte les données dans un
répertoire temporaire `0700`, supprime le mot de passe source avant l'import,
compare les comptes et empreintes de contenu dans la transaction cible, puis
efface les fichiers à sa sortie.

## Connexion source

Dans le tableau de bord Supabase, ouvrir **Connect**, sélectionner le
**Session pooler** sur le port `5432`, puis relever l'hôte et l'utilisateur. Le
mot de passe n'est ni placé dans la ligne de commande ni conservé dans Git.

```bash
export WAI_SUPABASE_HOST='<session-pooler-host>'
export WAI_SUPABASE_USER='postgres.<project-ref>'
export WAI_SUPABASE_PORT=5432
export WAI_SUPABASE_DATABASE=postgres
```

Sans `WAI_SUPABASE_PASSWORD_FILE`, le script demande le mot de passe sans
l'afficher. Pour une exécution non interactive, fournir un fichier `0600`
lisible uniquement par l'opérateur :

```bash
export WAI_SUPABASE_PASSWORD_FILE=/root/.config/wai/supabase_password
```

## Import à blanc

Le dry-run crée une base jetable, applique la lignée PostgreSQL autonome,
exporte les neuf tables dans un snapshot `REPEATABLE READ`, importe et vérifie
chaque compte et empreinte, puis supprime la base et les fichiers temporaires.
La base `wai` n'est pas modifiée.

```bash
cd /opt/wai/current
sudo --preserve-env=WAI_SUPABASE_HOST,WAI_SUPABASE_USER,WAI_SUPABASE_PORT,WAI_SUPABASE_DATABASE,WAI_SUPABASE_PASSWORD_FILE \
  ops/wai/migrate-from-supabase.sh dry-run
```

`WAI_KEEP_DRY_RUN_DATABASE=1` conserve exceptionnellement la base de contrôle
pour une inspection manuelle. Elle doit ensuite être supprimée explicitement.

## Bascule finale

1. Désactiver temporairement le userscript ou fermer toutes les pages Waar afin
   d'arrêter l'ingestion Supabase.
2. Conserver une copie désactivée du userscript Supabase actuel dans
   Tampermonkey : elle constitue le retour immédiat côté client.
3. Vérifier que l'heure du dernier événement Supabase ne bouge plus.
4. Exécuter l'import final :

```bash
cd /opt/wai/current
export WAI_CUTOVER_CONFIRMED=api.waar-tools.fr
sudo --preserve-env=WAI_SUPABASE_HOST,WAI_SUPABASE_USER,WAI_SUPABASE_PORT,WAI_SUPABASE_DATABASE,WAI_SUPABASE_PASSWORD_FILE,WAI_CUTOVER_CONFIRMED \
  ops/wai/migrate-from-supabase.sh cutover
```

Le mode `cutover` refuse toute cible non vide, produit d'abord une sauvegarde
locale chiffrée, puis importe dans une transaction unique. Un écart de compte ou
d'empreinte annule intégralement la transaction.

5. Installer le userscript régénéré qui pointe vers
   `https://api.waar-tools.fr` et valider ingestion, statut et simulation depuis
   Waar.
6. Garder Supabase intact pendant la période d'observation.

## Retour arrière

Avant toute nouvelle écriture sur le VPS, désactiver le nouveau userscript et
réactiver la copie Supabase suffit. Si le VPS a déjà accepté des événements,
arrêter d'abord toute collecte et réconcilier ce delta : aucun retour arrière ne
doit abandonner silencieusement des observations.

La base VPS pré-import peut être reconstruite à partir de la sauvegarde chiffrée
annoncée par le script. Supabase n'est ni modifié ni mis en lecture seule par la
procédure.
