import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { UNIT_STATS, WEATHER } from '../shared/simulation.js';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n?/g, '\n');
const generated = () => {
  const fragments = ['config.js', 'domain.js', 'collectors.js', 'storage-client.js', 'activation.js', 'ui.js', 'ui-stats.js', 'ui-army-ledger.js', 'ui-panel.js', 'ui-styles.js', 'module-manager.js', 'view-loader.js', 'application.js'];
  const source = `  const ARMY_LEDGER_MODEL = ${JSON.stringify({ stats: UNIT_STATS, weather: WEATHER })};\n\n` + fragments.map(file => read('src/runtime/' + file).trimEnd()).join('\n\n');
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
  assert.doesNotMatch(read('waar-wai-collector.user.js'), /wai-estimate|wai-army-estimate-action|fa-crosshairs/);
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
    ['ui.js', 'function reportStatusContainer'],
    ['ui-stats.js', 'function installStatsNavigation'],
    ['view-loader.js', 'function openStatsView'],
    ['ui-panel.js', 'function renderWaiPanel'],
    ['ui-styles.js', 'function installWaiStyles'],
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
  assert.doesNotMatch(config, /wai-estimate\/api\/calculate/);
  assert.doesNotMatch(config, /\/v1\/simulate|sim\.waar-tools\.fr/);
  assert.doesNotMatch(config, /waar-sim\.vercel\.app/);
  assert.doesNotMatch(config, /supabase\.co/);
  assert.match(metadata, /@connect\s+api\.waar-tools\.fr/);
  assert.doesNotMatch(metadata, /@connect\s+.*supabase\.co/);
});

test('staging build isolates URLs, updates and local storage', () => {
  const env = { ...process.env, WAI_STAGING_BUILD_NUMBER: '42' };
  const build = spawnSync(process.execPath, ['tools/build-userscript.mjs', '--staging'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const check = spawnSync(process.execPath, ['tools/build-userscript.mjs', '--staging', '--check'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const script = read('dist/staging/waar-wai-collector.user.js');
  const meta = read('dist/staging/waar-wai-collector.meta.js');
  assert.match(meta, /@name\s+Waar Alliance Intelligence Staging/);
  assert.match(meta, /@namespace\s+community\.waar\.intelligence\.staging/);
  const stagingVersion = JSON.parse(read('package.json')).version + '.42';
  assert.ok(meta.includes(`@version      ${stagingVersion}`));
  assert.ok(script.includes(`const CLIENT_VERSION = '${stagingVersion}';`));
  assert.match(meta, /@updateURL\s+https:\/\/staging\.waar-tools\.fr\/wai\//);
  assert.match(meta, /@connect\s+staging\.waar-tools\.fr/);
  assert.match(script, /waar-alliance-intel-staging:credential:v1/);
  assert.match(script, /wai-staging-activation:/);
  assert.match(script, /wai-staging-queue:/);
  assert.match(script, /const AUTO_ACTIVATION_ENABLED = false;/);
  assert.match(script, /https:\/\/staging\.waar-tools\.fr\/v1\/modules/);
  assert.doesNotMatch(script, /https:\/\/api\.waar-tools\.fr|waar-alliance-intel:/);
  assert.doesNotMatch(script, /\/v1\/ingest/);
  assert.match(read('waar-wai-collector.user.js'), /https:\/\/api\.waar-tools\.fr\/v1\/register/);
});
