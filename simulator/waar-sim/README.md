# Waar Sim

Simulateur public du moteur de combat actuel de Waar.

Le moteur est volontairement fermé : les constantes de jeu ne sont pas éditables dans l’interface. Les seuls paramètres de scénario sont les armées des camps, la composition PNJ éventuelle, ainsi que le moral, le boost et la caserne connus du camp attaquant.

## Commandes

\`\`\`sh
npm ci
npm test
npm run build
\`\`\`

Le calcul pur se trouve dans \`src/engine.ts\`. L’interface est dans \`src/main.ts\`. Les simulations Monte-Carlo parcourent toutes les météos définies par le moteur.
