import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { validateReleaseRef } from '../tools/verify-release-ref.mjs';

const root = path.resolve(import.meta.dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const expectedTag = `wai-v${packageJson.version}`;

test('the published userscript keeps operator import as an in-panel fallback without an embedded credential', () => {
  const script = fs.readFileSync(path.join(root, 'waar-wai-collector.user.js'), 'utf8');
  assert.doesNotMatch(script, /REPLACE_WITH_WAI_TOKEN|const TOKEN/);
  assert.match(script, /waar-alliance-intel:credential:v1/);
  assert.match(script, /\/v1\/register/);
  assert.match(script, /wai-import-credential/);
  assert.doesNotMatch(script, /GM.registerMenuCommand/);
  assert.doesNotMatch(fs.readFileSync(new URL('../src/runtime/storage-client.js', import.meta.url), 'utf8'), /generateCredential|getRandomValues/);
  assert.equal(fs.existsSync(path.join(root, 'tools/build-release.mjs')), false);
  assert.equal(Object.hasOwn(packageJson.scripts, 'release:build'), false);
});

test('metadata applies the pinned SHA-384 to the resource actually loaded', () => {
  const metadata = fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8');
  assert.match(metadata, /@require\s+https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.5\.1\/dist\/chart\.umd\.min\.js#sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe\+6DChMTBJemed7ZnvJ/);
});

test('metadata uses the public WAI distribution without exposing GitHub', () => {
  const metadata = fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8');
  assert.match(metadata, /@updateURL\s+https:\/\/static\.waar-tools\.fr\/wai\/waar-wai-collector\.meta\.js/);
  assert.match(metadata, /@downloadURL\s+https:\/\/static\.waar-tools\.fr\/wai\/waar-wai-collector\.user\.js/);
  assert.doesNotMatch(metadata, /github\.com/i);
});

test('official release tags are refused unless their commit is integrated into main', () => {
  const sha = 'a'.repeat(40);
  assert.equal(validateReleaseRef({ releaseTag: expectedTag, taggedSha: sha, isAncestor: true }), true);
  assert.throws(() => validateReleaseRef({ releaseTag: 'wai-v0.0.0', taggedSha: sha, isAncestor: true }), /exactement/);
  assert.throws(() => validateReleaseRef({ releaseTag: expectedTag, taggedSha: sha, isAncestor: false }), /pas intégré/);
  assert.throws(() => validateReleaseRef({ releaseTag: expectedTag, taggedSha: 'court', isAncestor: true }), /SHA Git complet/);
});
