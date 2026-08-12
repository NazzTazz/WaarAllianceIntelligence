# Comparaison au snapshot historique

Cette application est conservée pour comparaison avec le laboratoire historique. Elle ne définit pas le moteur public de WAI.

Les contrôles reproductibles portent sur les snapshots et les vecteurs présents dans simulator/. Toute nouvelle règle ou correction doit être appliquée au simulateur public simulator/waar-sim et à l'API Supabase wai/supabase/functions/waar-simulate, puis couverte par les tests communs.

Le snapshot historique reste inchangé et son intégrité continue d'être couverte par simulator/SHA256SUMS.
