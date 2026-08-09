const units = ['soldier', 'lancer', 'archer', 'knight'] as const;
const weather = new Set(['clear', 'cloudy', 'sunny', 'rain', 'downpour', 'wind', 'blizzard']);

export function validateCatalogs(engineCatalog: any, scenarioCatalog: any) {
  if (engineCatalog?.type !== 'waar-simulator-engine-configs' || engineCatalog.schemaVersion !== 1 || engineCatalog.version !== 1) throw new Error('Catalogue moteur v1 invalide');
  if (scenarioCatalog?.type !== 'waar-simulator-scenarios' || scenarioCatalog.schemaVersion !== 1 || scenarioCatalog.version !== 1) throw new Error('Catalogue scénarios v1 invalide');
  if (scenarioCatalog.engineConfigVersion !== engineCatalog.version) throw new Error('Version de configuration moteur incompatible');
  const engineIds = new Set<string>();
  for (const engine of engineCatalog.engines ?? []) {
    if (!engine.id || engineIds.has(engine.id)) throw new Error('Identifiant moteur absent ou dupliqué');
    if (!['waar-sim', 'waar-lab'].includes(engine.adapter)) throw new Error(`Adaptateur inconnu: ${engine.adapter}`);
    engineIds.add(engine.id);
  }
  const scenarioIds = new Set<string>();
  for (const scenario of scenarioCatalog.scenarios ?? []) {
    if (!scenario.id || scenarioIds.has(scenario.id)) throw new Error('Identifiant scénario absent ou dupliqué');
    scenarioIds.add(scenario.id);
    if (!scenario.seed || !weather.has(scenario.weather)) throw new Error(`Seed ou météo invalide: ${scenario.id}`);
    if (!Number.isInteger(scenario.iterations) || scenario.iterations < 100 || scenario.iterations > 10_000) throw new Error(`Itérations invalides: ${scenario.id}`);
    for (const side of ['attacker', 'defender']) for (const unit of units) if (!Number.isInteger(scenario[side]?.[unit]) || scenario[side][unit] < 0) throw new Error(`Armée invalide: ${scenario.id}/${side}/${unit}`);
    for (const engineId of engineIds) if (!scenario.expected?.[engineId]) throw new Error(`Résultat ${engineId} absent: ${scenario.id}`);
  }
  if (!scenarioIds.size || !engineIds.size) throw new Error('Catalogue vide');
}
