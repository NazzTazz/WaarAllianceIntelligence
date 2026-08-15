# Waar Sim

Sous-projet public de WAI, construit dans une image immuable et servi sur le VPS à l’adresse https://sim.waar-tools.fr/. L’ancien déploiement Vercel reste temporairement disponible pour le rollback.

Le moteur de combat est fixe et suit le moteur réellement utilisé par Waar. Les paramètres de jeu ne sont pas configurables dans l'interface. Le joueur renseigne :

- l'armée du camp A ;
- l'armée du camp B lorsqu'elle est connue ;
- la population et la composition PNJ automatique éventuelle ;
- la caserne, le boost et le moral du camp A ;
- la météo actuelle, lorsqu'elle est fournie par WAI.

Le camp B est la cible : aucune caserne, aucun boost ni moral adverse n'est inventé. Un bouton lance la simulation ; les simulations parallèles comparent les météos prévues par le modèle.

## Commandes

```bash
npm ci
npm test
npm run test:scenarios
npm run build
```

Le calcul pur se trouve dans src/engine.ts, le modèle fixe dans src/model.ts et l'interface dans src/main.ts.

Le contenu de `dist/` est généré localement et n'est pas une source à committer.
Une évolution du moteur public doit rester cohérente avec l'API WAI, le preset
courant du Lab et les vecteurs communs selon `DEVELOPMENT-WORKFLOW.md`.
