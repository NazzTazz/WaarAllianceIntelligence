import assert from 'node:assert/strict';
import test from 'node:test';
import { CI_GROUPS, classifyChangedPaths } from '../tools/classify-ci-changes.mjs';

const enabled = (...paths) => Object.entries(classifyChangedPaths(paths))
  .filter(([name, value]) => name !== 'has_changes' && value)
  .map(([name]) => name)
  .sort();

test('un changement UI du userscript ne lance que sa propre suite', () => {
  assert.deepEqual(enabled('wai/src/runtime/ui.js'), ['wai_userscript']);
});

test('le serveur et PostgreSQL ne déclenchent la pile que lorsqu’elle peut être affectée', () => {
  assert.deepEqual(enabled('wai/server/src/app.ts'), ['wai_server', 'wai_stack']);
  assert.deepEqual(enabled('wai/postgres/migrations/0003_example.sql'), ['wai_postgres', 'wai_stack']);
});

test('un module distant vérifie son hôte, sa distribution serveur et son image', () => {
  assert.deepEqual(enabled('wai/modules/admin.mjs'), ['wai_server', 'wai_stack', 'wai_userscript']);
  assert.deepEqual(enabled('wai/test/module-manager.test.mjs'), ['wai_userscript']);
  assert.deepEqual(enabled('wai/test/collector-loader.test.mjs'), ['wai_userscript']);
  assert.deepEqual(enabled('wai/test/collector-runtime.test.mjs'), ['wai_userscript']);
  assert.deepEqual(enabled('wai/tools/module-probe.mjs'), ['wai_server']);
});

test('le moteur partagé vérifie tous ses consommateurs sans lancer les opérations', () => {
  assert.deepEqual(enabled('wai/shared/simulation.js'), [
    'vectors', 'waar_lab', 'waar_sim', 'wai_legacy', 'wai_server', 'wai_stack',
  ]);
});

test('Caddy reste séparé de la pile PostgreSQL', () => {
  assert.deepEqual(enabled('ops/wai/Caddyfile.example'), ['wai_ops']);
  assert.deepEqual(enabled('ops/wai/finalize-candidate.sh'), ['wai_ops']);
  assert.deepEqual(enabled('ops/wai/compose.yaml'), ['wai_ops', 'wai_stack']);
});

test('les opérations du simulateur ont leur propre pile', () => {
  assert.deepEqual(enabled('ops/sim/compose.yaml'), ['sim_stack']);
  assert.deepEqual(enabled('simulator/waar-sim/src/main.ts'), ['sim_stack', 'waar_sim']);
  assert.deepEqual(enabled('simulator/waar-lab/src/App.tsx'), ['waar_lab']);
});

test('le routeur et son workflow exercent volontairement toute la matrice', () => {
  assert.deepEqual(enabled('.github/workflows/simulator-ci.yml'), [...CI_GROUPS].sort());
  assert.deepEqual(enabled('wai/tools/classify-ci-changes.mjs'), [...CI_GROUPS].sort());
});

test('un fichier documentaire sans dépendance ne consomme aucun job lourd', () => {
  assert.deepEqual(enabled('docs/README.md'), []);
  assert.equal(classifyChangedPaths(['docs/README.md']).has_changes, true);
  assert.equal(classifyChangedPaths([]).has_changes, false);
});
