# Waar

Sources communes du projet Waar et de son outillage WAI.

## Organisation actuelle

- wai/ est le produit WAI : userscript, collecte, API Supabase et intégration du simulateur.
- simulator/waar-sim/ est le sous-projet public WAI du simulateur de combat, déployé sur Vercel.
- WAI-SIMULATOR-CONTRACT.md définit l'interface entre WAI, l'API Supabase et le simulateur.
- ARCHITECTURE-WAI.md décrit les responsabilités et les frontières actuelles.
- TRANSVERSE-DECISIONS.md conserve les décisions stabilisées.
- Les Issues GitHub suivent le travail ; aucun fichier de tâches parallèle n'est maintenu.

Le moteur de combat réellement utilisé par Waar est la référence métier. Le simulateur ne rend pas ses constantes configurables : l'utilisateur fournit les armées, le cas PNJ éventuel et les seuls paramètres connus du camp A.
