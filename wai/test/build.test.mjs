import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const generated = () => {
  const fragments = ['config.js', 'domain.js', 'collectors.js', 'storage-client.js', 'activation.js', 'ui.js', 'ui-stats.js', 'ui-panel.js', 'ui-styles.js', 'module-manager.js', 'view-loader.js', 'application.js'];
  const source = fragments.map(file => read('src/runtime/' + file).trimEnd()).join('\n\n');
  return read('src/userscript.meta.js').trimEnd() + '\n\n(async function () {\n  \'use strict\';\n\n' + source + '\n})();\n';
};

test('le userscript distribué correspond aux sources modulaires', () => {
  const check = spawnSync(process.execPath, ['tools/build-userscript.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  assert.equal(read('waar-wai-collector.user.js'), generated());
  assert.equal(read('waar-wai-collector.meta.js'), read('src/userscript.meta.js'));
  assert.doesNotMatch(read('waar-wai-collector.user.js'), /wai-admin|wai-admin-poc|WAI_ADMIN_MODULE|Admin WAI|Module d’administration/);
  assert.doesNotMatch(read('waar-wai-collector.user.js'), /wai-detail-summary|Combats enregistrés/);
  assert.match(read('modules/admin.mjs'), /export default module/);
  assert.match(read('modules/stats.mjs'), /export default module/);
  assert.match(read('modules/collector.mjs'), /export default module/);
  assert.doesNotMatch(read('modules/stats.mjs'), /\bGM\.|\bfetch\s*\(|\bAuthorization\b/);
});

test('les responsabilités du runtime sont matérialisées et le secret reste hors Git', () => {
  const expectations = new Map([
    ['config.js', 'const MODULE_DISCOVERY_API_URL'],
    ['domain.js', 'function accountFrom'],
    ['collectors.js', 'function parseCombat'],
    ['storage-client.js', 'function requestWaiStatus'],
    ['ui.js', 'function simulationLink'],
    ['ui-stats.js', 'function installStatsNavigation'],
    ['view-loader.js', 'function openStatsView'],
    ['ui-panel.js', 'function renderWaiPanel'],
    ['ui-styles.js', 'function installSimulationStyles'],
    ['module-manager.js', 'function refreshAuthorizedModules'],
    ['application.js', 'async function flush'],
  ]);
  for (const [file, marker] of expectations) {
    const source = read('src/runtime/' + file);
    assert.ok(source.includes(marker), file + ' missing ' + marker);
    assert.doesNotMatch(source, /BEGIN (?:RSA|OPENSSH) PRIVATE KEY|eyJ[a-zA-Z0-9_-]{20,}\./);
  }
  assert.match(read('src/userscript.meta.js'), /==UserScript==/);
  assert.doesNotMatch(read('src/runtime/config.js'), /REPLACE_WITH_WAI_TOKEN|const TOKEN/);
  assert.match(read('src/runtime/config.js'), /const REGISTER_API_URL/);
  assert.match(read('src/runtime/storage-client.js'), /function ensureRegistered/);
});


test('la release de bascule utilise exclusivement l’API VPS publique', () => {
  const config = read('src/runtime/config.js');
  const metadata = read('src/userscript.meta.js');
  assert.match(config, /https:\/\/api\.waar-tools\.fr\/v1\/register/);
  assert.doesNotMatch(config, /\/v1\/ingest/);
  assert.doesNotMatch(read('waar-wai-collector.user.js'), /\/v1\/ingest/);
  assert.match(read('src/modules/collector-runtime.js'), /async function collect/);
  assert.match(config, /https:\/\/api\.waar-tools\.fr\/v1\/status/);
  assert.match(config, /https:\/\/api\.waar-tools\.fr\/v1\/simulate/);
  assert.match(config, /https:\/\/sim\.waar-tools\.fr\//);
  assert.doesNotMatch(config, /waar-sim\.vercel\.app/);
  assert.doesNotMatch(config, /supabase\.co/);
  assert.match(metadata, /@connect\s+api\.waar-tools\.fr/);
  assert.doesNotMatch(metadata, /@connect\s+.*supabase\.co/);
});
