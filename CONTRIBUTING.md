# Contribuer

## Démarrer un changement

1. Partir de main et créer une branche dédiée.
2. Décrire clairement l'objectif et le périmètre dans la PR ou l'Issue associée.
3. Modifier les sources concernées sans introduire de secret, jeton réel ou fichier .env.
4. Ajouter ou mettre à jour les tests qui couvrent le comportement changé.
5. Exécuter les vérifications locales pertinentes.
6. Ouvrir une PR vers main avec un résumé et les commandes exécutées.

Les Issues et les PR sont la trace partagée du travail. Aucun état de projet n'est maintenu dans un fichier de tâches parallèle.

## Changements du simulateur

Le simulateur est un sous-projet de WAI. Toute modification de son interface, de son contrat ou de ses règles doit vérifier les trois surfaces concernées :

- simulator/waar-sim/ pour l'interface Vercel ;
- wai/supabase/functions/waar-simulate/ pour l'API Supabase ;
- wai/src/ et les tests lorsque le userscript construit ou consomme le contrat.

Les constantes de combat restent dans le code et ne deviennent pas des contrôles utilisateur.

## Vérifications minimales

cd simulator/waar-sim && npm ci && npm test && npm run build
cd ../../wai && npm ci && npm test
