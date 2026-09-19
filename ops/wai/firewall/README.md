# Blocage entrant d'AS202412

`as202412.py` maintient une chaîne `WAI-AS202412` dans la table **raw** de
`iptables` et `ip6tables`, appelée depuis `PREROUTING`. Les paquets provenant des
préfixes annoncés par AS202412 sont supprimés avant conntrack et avant le DNAT
Docker : le filtrage couvre donc l'hôte, SSH, HTTP, HTTPS et QUIC, ainsi que les
ports publiés des conteneurs. Les règles UFW/Docker existantes ne sont pas
remplacées. Les commandes `ufw status` ne montrent pas cette chaîne iptables ;
utiliser les compteurs ci-dessous. Il ne s'agit pas d'une politique de filtrage
des destinations sortantes.

Source : [RIPE RIS prefixes](https://stat.ripe.net/docs/data-api/api-endpoints/ris-prefixes),
préfixes **originating**, IPv4 et IPv6, dernier snapshot disponible. Les préfixes
transités ne sont pas bloqués. La liste n'est pas figée dans Git : elle reste
dans `/var/lib/wai-firewall/as202412.json`, avec sa date et sa source.

## Installation opérateur explicite

Depuis un checkout identifié, sur un hôte Debian disposant de Python 3,
iptables/ip6tables et systemd :

```sh
sudo install -m 0755 ops/wai/firewall/as202412.py /usr/local/sbin/wai-as202412
sudo install -m 0644 ops/wai/systemd/wai-as202412*.service /etc/systemd/system/
sudo install -m 0644 ops/wai/systemd/wai-as202412-refresh.timer /etc/systemd/system/
# Ajouter l'IP publique d'administration comme garde contre une attribution RIPE erronée.
sudo /usr/local/sbin/wai-as202412 refresh --protect-ip "${SSH_CONNECTION%% *}"
sudo systemctl daemon-reload
sudo systemctl enable --now wai-as202412.service wai-as202412-refresh.timer
```

Avant la première application, sauvegarder `iptables-save` et `ip6tables-save`
sur le serveur, vérifier les préfixes RIPE et conserver une deuxième session SSH.
Après application, vérifier une nouvelle connexion SSH et les trois domaines WAI.
Un rollback temporisé peut être armé avec `systemd-run --on-active=5m` exécutant
`/usr/local/sbin/wai-as202412 remove`, puis annulé une fois l'accès confirmé.

Le service de démarrage réapplique le cache **sans accès réseau**, avant
`network-pre.target` et Docker. Le timer actualise la liste chaque jour vers
04:00 UTC. Le chargement utilise `iptables-restore --noflush`, atomique par
famille ; si une famille échoue, les deux anciennes chaînes sont rétablies.
Un verrou sérialise les mises à jour. Le cache est remplacé après application
réussie. Les adresses locales et les IP d'administration protégées sont exclues
par validation : toute collision fait échouer la mise à jour, sans modifier les
règles existantes.

En cas d'échec RIPE, liste vide, données âgées de plus de 36 h, préfixe non public,
préfixe trop large, plus de 256 préfixes ou plus de 65 536 adresses IPv4, la mise
à jour échoue et conserve le dernier état valide. Examiner alors le journal du
service et la portée du changement. IPv6 est géré même si l'AS n'en annonce pas
au moment de l'installation. Aucun reboot de production n'est nécessaire.

## Vérification et retour arrière

```sh
sudo iptables -t raw -nvL WAI-AS202412
sudo ip6tables -t raw -nvL WAI-AS202412
sudo systemctl status wai-as202412.service wai-as202412-refresh.timer
sudo journalctl -u wai-as202412-refresh.service --since '7 days ago'
sudo cat /var/lib/wai-firewall/as202412.json

# Retirer uniquement ce blocage ; UFW et Docker restent en place.
sudo systemctl disable --now wai-as202412-refresh.timer wai-as202412.service
sudo /usr/local/sbin/wai-as202412 remove
```

Une désactivation manuelle d'UFW n'enlève pas ce blocage indépendant. Un flush
global explicite de la table raw l'enlèverait : réappliquer le service après une
telle opération. Les paquets bloqués ne parviennent plus à Caddy ; les compteurs
iptables donnent leur volume sans inonder les journaux.

## Tests

```sh
python3 ops/wai/firewall/test_as202412.py
sudo unshare --net python3 ops/wai/firewall/test_as202412.py --netns
```

Le second test crée uniquement des interfaces dans un espace réseau isolé :
aucun paquet de test ne sort sur Internet et aucune règle du pare-feu hôte n'est
modifiée. Il éprouve le DROP réel, un contrôle autorisé, les mises à jour,
l'idempotence, le rollback inter-familles et la préservation des autres règles.
