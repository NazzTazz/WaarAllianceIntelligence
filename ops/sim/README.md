# Déploiement VPS de Waar Sim

Le simulateur public possède une unité de déploiement indépendante de WAI.

- release : `/opt/sim/releases/<sha>` ;
- pointeur actif : `/opt/sim/current` ;
- image : `waar-sim:<sha>` ;
- projet Compose : `sim-candidate` ;
- rollback : uniquement le conteneur et le pointeur SIM ;
- réseau public interne : `wai-edge`, alias `wai-sim` ;
- aucun port hôte, secret ou volume persistant.

Le workflow manuel **Deploy SIM candidate** construit et teste la stack SIM,
livre exclusivement la release SIM, puis vérifie `https://sim.waar-tools.fr/`.
Il réutilise les secrets SSH de l’environnement GitHub `wai-candidate`, mais
n’exécute aucun script WAI et ne redéploie ni l’API ni PostgreSQL.

Au premier déploiement indépendant, le nouveau conteneur devient sain avant que
`deploy.sh` retire l’ancien service SIM du projet Compose `wai-candidate`.
Cette migration ne touche pas aux services `api`, `postgres` ou `migrate`.

Rollback manuel :

```bash
export SIM_IMAGE=waar-sim:<sha-précédent>
sudo --preserve-env=SIM_IMAGE \
  docker compose -f /opt/sim/current/ops/sim/compose.yaml up -d --no-deps --no-build sim
```

Les tests de règles et de parité WAI/SIM restent transversaux en CI. Cette
mutualisation des tests ne crée aucune dépendance de déploiement.
