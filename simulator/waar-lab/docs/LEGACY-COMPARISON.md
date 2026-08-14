# Comparaison au snapshot historique du Lab

Référence immuable : `simulator/legacy/waar-lab/production-2026-08-09/`.

Le snapshot documente le laboratoire observé le 9 août 2026. L'application
maintenue dans `simulator/waar-lab/` possède désormais un preset « Moteur actuel
Symfony » aligné sur les vecteurs communs ; ses autres presets restent
expérimentaux.

Une correction du moteur courant s'effectue dans les sources React/TypeScript,
l'API WAI et le simulateur public, puis dans les vecteurs et scénarios. Le snapshot
historique ne doit jamais être modifié pour suivre le produit actuel. Son intégrité
reste couverte par `simulator/SHA256SUMS`.
