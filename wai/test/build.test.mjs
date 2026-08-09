import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('le build modulaire reproduit exactement le livrable et l’oracle RC0.12', () => {
  const check = spawnSync(process.execPath, ['tools/build-userscript.mjs', '--check'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
  assert.equal(read('waar-nazz-collector.user.js'), read('legacy/RC0.12.user.js'));
});

test('les responsabilités du runtime sont matérialisées et le secret reste hors Git', () => {
  const expectations = new Map([
    ['config.js', 'const API_URL'],
    ['domain.js', 'function accountFrom'],
    ['collectors.js', 'function parseCombat'],
    ['storage-client.js', 'function requestWaiStatus'],
    ['ui.js', 'function simulationLink'],
    ['application.js', 'async function collect'],
  ]);
  for (const [file, marker] of expectations) {
    const source = read(`src/runtime/${file}`);
    assert.match(source, new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(source, /BEGIN (?:RSA|OPENSSH) PRIVATE KEY|eyJ[a-zA-Z0-9_-]{20,}\./);
  }
  assert.match(read('src/userscript.meta.js'), /==UserScript==/);
  assert.match(read('src/runtime/config.js'), /REPLACE_WITH_WAI_TOKEN/);
});
