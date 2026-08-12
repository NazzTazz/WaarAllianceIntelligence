# Scénarios reproductibles

Le catalogue décrit des situations de combat et leurs résultats attendus. Il ne constitue pas une interface de réglage du moteur.

Un scénario contient les armées, la météo, la graine, le nombre d'itérations et les résultats attendus. Les constantes et les effets de combat sont ceux du moteur réel de Waar ; ils ne sont pas fournis par le scénario.

## Exécution

Après installation des dépendances du simulateur :

cd simulator/waar-sim
npm ci
npm run test:scenarios

Les scénarios couvrent les deux issues possibles et les météos pertinentes. Toute évolution de l'interface JSON doit mettre à jour WAI-SIMULATOR-CONTRACT.md et les tests associés.
