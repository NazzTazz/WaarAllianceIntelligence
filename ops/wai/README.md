# Stack WAI sur VPS

L'[activation par MP WaarTools](ACTIVATION.md) utilise un overlay explicite,
désactivé par défaut, avec deux secrets supplémentaires hors Git.

Statut : stack de production Fastify/PostgreSQL depuis la bascule #63. Le nom
Compose `wai-candidate` et le nom du workflow **Deploy WAI candidate** sont
conservés comme identifiants opérationnels ; ils ne désignent plus un backend
Supabase actif.

## Invariants

Le provisionnement manuel individuel, l'installation client, la révocation et
l'audit historique sont décrits dans [CREDENTIALS.md](CREDENTIALS.md).

- Caddy est le seul service publiant des ports hôte ; le Compose applicatif ne
  contient aucune section `ports`. La passerelle versionnée
  `caddy-compose.yaml` publie uniquement 80/443.
- `postgres` vit uniquement sur le réseau interne `wai-data`.
- `api` rejoint `wai-data` et le réseau Caddy externe `wai-edge`.
- les trois secrets montés sont hors Git, dans un répertoire hôte `0700 root` ;
  leurs fichiers sont `0644` car Compose conserve les permissions des bind
  mounts et l'API s'exécute sans privilèges. Le répertoire interdit leur lecture
  sur l'hôte et ils ne figurent pas dans `docker inspect` comme variables.
- l'image applicative s'exécute avec l'utilisateur non-root `node`, un système
  de fichiers en lecture seule, toutes les capabilities supprimées et des
  limites mémoire, CPU et PID.
- Les commandes de ce dossier ne manipulent pas l'ancien projet Supabase.

## Préparation unique du VPS

Le réseau externe `wai-edge` doit exister avant le démarrage de l'API. La
finalisation provisionne ensuite la passerelle Caddy versionnée sous
`/opt/gateway/caddy` si aucune passerelle n'y existe encore.

```bash
sudo install -d -m 0750 -o root -g docker /opt/wai/releases
sudo install -d -m 0700 -o root -g root /opt/backups/wai
sudo docker network create wai-edge 2>/dev/null || true
```

Au premier déploiement, `initialize-secrets.sh` génère directement sur le VPS
les credentials PostgreSQL et applicatif ainsi que la passphrase de sauvegarde.
Les valeurs ne transitent jamais par GitHub et ne sont pas journalisées. Les
redéploiements réutilisent le jeu existant ; un jeu partiel provoque un arrêt
explicite afin de ne jamais recomposer une URL avec un mot de passe différent.

Les trois fichiers montés par Compose sont `0644` dans le répertoire hôte
`0700 root`; la passphrase de sauvegarde demeure `0600`.

Le mot de passe du rôle applicatif est réappliqué par le job de migration à
chaque déploiement. Le runner de migrations utilise le superutilisateur interne
uniquement ; l'API se connecte comme `wai_api`, membre du rôle restreint
`wai_app`.

## Domaine et Caddy

Les vhosts de production sont `api.waar-tools.fr`, `sim.waar-tools.fr` et
`static.waar-tools.fr`. `Caddyfile.example` utilise `api.example.invalid` pour
les installations neuves : ne pas le prendre pour la configuration active.

La finalisation explicite du workflow **Deploy WAI candidate** provisionne
`caddy-compose.yaml` si `/opt/gateway/caddy` est absent, installe
un bloc géré pour `api.waar-tools.fr`, `sim.waar-tools.fr` et
`static.waar-tools.fr`, valide la configuration avant démarrage
ou rechargement et restaure le Caddyfile précédent si l'opération échoue. Si une
passerelle est déjà présente, ses fichiers sont d'abord préservés. Un fichier
manquant est complété sans remplacer l'autre, puis le service Compose `caddy`,
le raccordement à `wai-edge`, la publication de 443 et le listener HTTPS du
Caddyfile sont validés avant tout démarrage. Si un ancien Compose HTTP seul est
détecté, il n'est migré vers `caddy-compose.yaml` que lorsque Caddy est son
unique service et que le Caddyfile ne contient aucune configuration hors du bloc
WAI. Le Compose précédent est sauvegardé et restauré avec le Caddyfile sur échec.

Le conteneur Caddy doit être attaché de façon persistante au même réseau externe
`wai-edge`. Les cibles internes sont `wai-api:3000` et `wai-sim:8080`; elles ne sont jamais accessibles
depuis Internet par un port Docker publié.

`static.waar-tools.fr` sert uniquement les fichiers
`/wai/waar-wai-collector.meta.js` et
`/wai/waar-wai-collector.user.js` depuis le volume persistant Caddy. La
racine et tout autre chemin répondent `404`. Le workflow tagué **WAI release**
installe les deux fichiers dans un répertoire immuable puis bascule
atomiquement le lien `current`. Une vérification de mise à jour ne peut donc
jamais observer deux versions différentes.

## Déploiement versionné

Depuis un checkout propre du commit à promouvoir :

```bash
cd /opt/wai/current
export WAI_API_IMAGE="wai-api:$(git rev-parse --verify HEAD)"
export WAI_SECRETS_DIR=/opt/wai/secrets
sudo --preserve-env=WAI_API_IMAGE,WAI_SECRETS_DIR ops/wai/deploy.sh
sudo --preserve-env=WAI_API_IMAGE,WAI_SECRETS_DIR ops/wai/diagnose.sh
```

`deploy.sh` valide Compose, construit uniquement l’image API, attend PostgreSQL, exécute les migrations verrouillées et idempotentes, puis remplace seulement l’API. Il attend `/ready`. Si la nouvelle image échoue, il restaure automatiquement l’image API précédente. Les migrations doivent donc rester compatibles
avec la version N-1 ; elles ne sont jamais annulées automatiquement.

### Livraison depuis GitHub Actions

Le workflow manuel **Deploy WAI candidate** livre toujours le commit courant de
`main`. Il ne reçoit aucun ref arbitraire et l'environnement GitHub
`wai-candidate` permet d'ajouter une approbation obligatoire. Configurer ces
quatre secrets dans cet environnement :

| Secret | Contenu |
|---|---|
| `WAI_VPS_HOST` | adresse IPv4 ou nom DNS du VPS |
| `WAI_VPS_USER` | utilisateur SSH disposant du `sudo` non interactif requis |
| `WAI_VPS_SSH_PRIVATE_KEY` | clé privée OpenSSH dédiée au déploiement |
| `WAI_VPS_KNOWN_HOSTS` | ligne `known_hosts` vérifiée du VPS |

Pour une release qui modifie le userscript, publier d'abord le tag `wai-v<version>`
sur le commit intégré et attendre la réussite de **WAI release**. Déclencher ensuite
**Deploy WAI candidate** avec `operations_target_version=<version>` : le workflow
compare les deux fichiers publics aux artefacts du commit, puis met à jour les
deux variables de cible dans `/opt/wai/activation.env` avant de démarrer l'API.
Une valeur vide conserve la cible précédente. Le fichier persistant doit déjà
exister ; le déploiement refuse de créer une politique d'activation implicite.

L'empreinte doit être comparée depuis la console OVH ou une session déjà fiable ;
ne pas accepter aveuglément le résultat d'un premier `ssh-keyscan`. Le workflow
refuse de désactiver la vérification d'hôte.

La livraison transfère une archive du commit exact et vérifie son SHA-256 avant
extraction dans `/opt/wai/releases/<sha>`. Le lien `/opt/wai/current` est
remplacé atomiquement, puis le déploiement existant est exécuté. En cas d'échec,
l'image applicative et le lien de release précédents sont restaurés. Ce workflow
ne modifie ni le userscript de production ni Supabase.

Pour une nouvelle installation ou une reprise explicite de la passerelle,
le workflow accepte `finalize_candidate` et `reboot_vps`. Cette opération
éprouve la sauvegarde locale, restaure celle-ci dans une base jetable, raccorde
Caddy, vérifie les endpoints HTTPS, redémarre le VPS puis répète les diagnostics.
Un reboot sans finalisation préalable est refusé. Ces options ne font pas partie
d'un déploiement applicatif ordinaire.

La sortie reste visible en direct dans GitHub Actions et est simultanément
conservée sur le VPS. Depuis une session SSH séparée, suivre le déploiement avec :

```bash
sudo tail -F /var/log/wai/current.log
```

Chaque exécution conserve également son journal sous
`/var/log/wai/deploy-<sha>.log` avec des permissions `0640 root:docker`. Aucun
secret n'est écrit par les scripts de déploiement.

Rollback manuel vers une image locale connue :

```bash
export WAI_API_IMAGE=wai-api:<commit-précédent>
sudo --preserve-env=WAI_API_IMAGE,WAI_SECRETS_DIR \
  docker compose -f ops/wai/compose.yaml up -d --no-deps --no-build api
```

Docker `restart: unless-stopped` redémarre API et PostgreSQL avec le VPS. Le job
`migrate` est ponctuel et doit réussir avant chaque démarrage de nouvelle image.

## Nouvelle ère Waar

Les courbes, compteurs joueur, estimations et le bilan d'armée ne lisent que les
observations de l'ère en cours. Rien n'est supprimé : les observations antérieures
restent en base et dans les sauvegardes.

À chaque ère, enregistrer sa date de début réelle (heure de Paris), relevée dans
Waar. Une date future peut être inscrite à l'avance : elle ne s'applique qu'une
fois atteinte.

```bash
cd /opt/wai/current
export WAI_API_IMAGE="wai-api:$(cat .wai-release-sha)"
sudo --preserve-env=WAI_API_IMAGE docker compose -f ops/wai/compose.yaml exec -T postgres sh -c \
  'export PGPASSWORD=$(cat /run/secrets/postgres_password); exec psql -X -v ON_ERROR_STOP=1 -U wai_migrator -d wai' <<'SQL'
insert into wai_internal.eras (number, starts_at)
values (28, '2027-02-22 00:41:16 Europe/Paris');
SQL
```

L'heure ci-dessus est un exemple à confirmer. Pour corriger une date déjà inscrite :
`update wai_internal.eras set starts_at = '…' where number = 28;`.
Si l'inscription est oubliée, WAI
continue simplement de mélanger la nouvelle ère à la précédente.

Ne pas utiliser `reset-era.sh` pour un changement d'ère : ce script vide toutes
les observations et tous les accès des joueurs.

## Sauvegarde locale et restauration

Installer l'unité et son timer, puis déclencher une première sauvegarde :

```bash
sudo install -m 0644 ops/wai/systemd/wai-backup.service /etc/systemd/system/
sudo install -m 0644 ops/wai/systemd/wai-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wai-backup.timer
sudo systemctl start wai-backup.service
sudo systemctl status wai-backup.service --no-pager
```

`backup.sh` produit un dump custom chiffré AES-256/PBKDF2 et son SHA-256 dans
`/opt/backups/wai`, avec 14 jours de rétention par défaut. La finalisation de
#77 a vérifié cette sauvegarde locale et sa restauration. La copie hors site est
une décision d'exploitation distincte ; vérifier sa configuration effective avant
de considérer la reprise complète.

La restauration de contrôle refuse la base `wai` et toute base déjà existante :

```bash
sudo WAI_RESTORE_FILE=/opt/backups/wai/wai-<date>.dump.enc \
  WAI_RESTORE_DATABASE=wai_restore_$(date +%Y%m%d) \
  ops/wai/restore-test.sh
```

Après comparaison des compteurs et invariants, supprimer manuellement cette
base de contrôle. Ne jamais transformer ce test en restauration de production
implicite.

## Historique de la migration Supabase

La procédure opérateur utilisée pour #63 est conservée dans
[`MIGRATION-SUPABASE.md`](MIGRATION-SUPABASE.md). Le dry-run utilise une base
jetable et le mode de bascule refuse toute cible non vide ; les deux modes
vérifient les comptes et empreintes avant de conserver l’import.

## Vérification locale et CI

`test-stack.sh` construit l’image API, crée une base vide et des secrets jetables,
exécute deux fois les migrations, attend `/ready` et prouve que ni l'API ni
PostgreSQL ne publient de port hôte :

```bash
ops/wai/test-stack.sh
```

Le script détruit uniquement son projet, son volume et son réseau de test à la
fin. Il ne manipule jamais la stack de production persistante.


Le simulateur possède désormais sa propre unité de déploiement sous `ops/sim/`. Les tests transversaux restent communs, mais aucun déploiement WAI ne construit ni ne remplace SIM.
## Operations : cible de mise à jour

La cible est une configuration explicite par environnement :
`WAI_OPERATIONS_TARGET_VERSION` et `WAI_OPERATIONS_TARGET_URL` en production,
`WAI_STAGING_OPERATIONS_TARGET_VERSION` et `WAI_STAGING_OPERATIONS_TARGET_URL`
en staging. Deux valeurs absentes laissent la catégorie « cible indisponible »
et désactivent les rappels. Une configuration partielle est refusée au démarrage.
L'URL doit correspondre exactement au userscript publié pour l'environnement :
`https://static.waar-tools.fr/wai/waar-wai-collector.user.js` en production,
`https://staging.waar-tools.fr/wai/waar-wai-collector.user.js` en staging.
Le 2026-09-26, la meta publique de production annonçait `3.1.0-rc.2` ; ce
constat daté ne renseigne pas automatiquement la cible d'un déploiement. Avant
activation, l'opérateur vérifie que la version choisie est effectivement publiée
à cette URL. Aucun MP réel ne fait partie de la recette locale.

Pour la production, inscrire les deux variables dans le fichier persistant
`/opt/wai/activation.env` avant une promotion de l'image API, par exemple via
l'entrée `operations_target_version` du workflow après publication vérifiée du
userscript. `deployment-compose.sh` donne la priorité
à ce fichier sur l'environnement appelant. Pour la recette staging,
`activate-staging-release.sh` lit la version dans la meta vérifiée par empreinte
et fournit cette version ainsi que l'URL staging fixe à Compose. Après
publication, vérifier que la meta servie annonce cette cible. La présence d'une
cible ne suffit pas à envoyer un MP : la stack WaarTools opt-in et ses secrets
de fichier doivent aussi être configurés. La recette locale utilise seulement
un adaptateur simulé.
