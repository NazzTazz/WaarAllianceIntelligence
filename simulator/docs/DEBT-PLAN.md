# Dette des simulateurs WAI

État après l'alignement du 14 août 2026.

## Dette active

1. **Météo catégorielle** — le taux d'impact exact n'est pas exposé par l'interface
   Waar. Les facteurs sévère `0,75` et modéré `0,875` restent des approximations
   explicites à remplacer si le moteur fournit un jour la valeur exacte.
2. **Deux implémentations du calcul courant** — l'API JavaScript et le moteur
   TypeScript public appliquent les mêmes vecteurs, mais ne partagent pas encore un
   paquet runtime unique. La CI protège leur parité comportementale.
3. **Séquences pseudo-aléatoires distinctes** — le public et le Lab appliquent le
   même arrondi Symfony mais peuvent consommer les tirages à des moments différents.
   Les invariants et distributions sont prioritaires sur l'identité de chaque tirage.
4. **Déploiements historiques** — les snapshots restent utiles pour la provenance,
   mais ne doivent plus être confondus avec une surface active.

## Règles de remboursement

- rattacher chaque correction à un cas reproductible ;
- modifier API, public et preset courant du Lab dans la même PR ;
- faire évoluer le corpus plutôt que dupliquer des valeurs dans un test isolé ;
- conserver les presets expérimentaux explicitement séparés du moteur courant ;
- ne jamais éditer `simulator/legacy/` pour faire passer un test.

Les chantiers sont suivis dans les Issues GitHub, pas dans une liste de tâches
parallèle. Le workflow normatif est `DEVELOPMENT-WORKFLOW.md` à la racine.
