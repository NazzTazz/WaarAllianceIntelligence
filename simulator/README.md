# Simulateur WAI

Le simulateur est un sous-projet public de WAI.

- waar-sim/ : interface TypeScript déployable sur Vercel ;
- ../wai/supabase/functions/waar-simulate/ : API Supabase publique ;
- vectors/ et tests/ : vérifications du modèle de combat ;
- scenarios/ : scénarios reproductibles et compatibilité historique ;
- legacy/ : snapshots immuables, uniquement pour comparaison.

Le moteur de combat est fixe. L'interface accepte les armées des camps A et B, la répartition automatique d'une armée PNJ, ainsi que la caserne, le boost et le moral connus du camp A. Le camp B reste une cible dont les paramètres privés sont inconnus.

## Vérification

Avec Node.js 20 ou supérieur :

cd simulator
npm test

cd waar-sim
npm ci
npm test
npm run build
npm run test:scenarios

Les simulations du simulateur parcourent les météos en parallèle. La météo actuelle peut être fournie par WAI dans le contrat JSON ; les prévisions ne sont jamais exigées.
