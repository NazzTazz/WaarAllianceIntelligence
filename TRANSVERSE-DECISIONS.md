# Décisions transversales Waar

## 2026-08-09 — GitHub comme source de vérité du travail

Statut : décidé.

- Les Issues GitHub constituent l'unique registre vivant des tâches et de leur état partagé.
- Les documents canoniques sont suivis sans suffixe semver dans le repository ; Git porte leur historique.
- `WAAR-TASKS.md` ne conserve plus d'état vivant.
- Un Worker matérialise ses changements d'état et ses résultats sur GitHub, pas uniquement dans sa conversation.

## 2026-08-09 — Séparation des simulateurs

Statut : décidé.

- `waar-sim` reproduit le moteur de production actuel.
- `waar-lab` expérimente les variantes et le futur moteur.
- WAI génère ses liens vers `waar-sim`, jamais vers le Lab.

## 2026-08-09 — Loi canonique du moteur actuel

Statut : décidé et confirmé par les données WAI.

- `g = max(r, 1/r)`.
- Gagnant : `k / g^1,25`.
- Perdant : `k × g^0,90`.
- `k = 1,246 %`.
- Le modèle cubique du preset legacy du Lab est rejeté.
- Le modèle linéaire de l'ancienne archive API `v1.0.0` est obsolète.

Implémentation :

- `waar-sim` : conforme avant cette décision documentaire ;
- API `waar-simulate` : v6 déjà conforme ; source récupérée, fonction de taux isolée et redéployée en v7 après tests ;
- preset legacy du Lab : corrigé le 9 août 2026 avec deux exposants distincts et attribution gagnant/perdant.

## 2026-08-09 — Contrat météo

Statut : décidé.

- WAI transmet la météo actuelle lorsqu'elle est connue.
- WAI ne transmet pas les prévisions et ne génère pas `forecast`.
- Le simulateur détermine seul les météos favorables.
- La recherche temporelle du climat reste à la charge du joueur.

## 2026-08-09 — Sources et reproductibilité

Statut : partiellement réalisé.

- La source active de l'API est récupérée avec des tests de loi communs.
- L'artefact publié du Lab est récupéré et redéployable.
- Les sources React originales du Lab restent à restaurer ou reconstruire proprement.
- Le snapshot JSON complet et versionné du Lab reste à implémenter ; l'export actuel transporte seulement la configuration moteur.
