# Dette du simulateur WAI

## Priorités

1. Maintenir la parité entre simulator/waar-sim et wai/supabase/functions/waar-simulate.
2. Couvrir par des tests le contrat JSON, la météo actuelle et la répartition PNJ.
3. Conserver un build Vercel reproductible et lié à un commit.
4. Garder les snapshots du laboratoire uniquement comme références historiques.
5. Retirer progressivement les anciens déploiements qui ne sont plus des surfaces publiques.

Le moteur réel de Waar est la référence métier. Les valeurs de combat ne doivent pas redevenir des paramètres configurables.
