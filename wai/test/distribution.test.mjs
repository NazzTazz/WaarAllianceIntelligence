import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildConfiguredRelease, configureRelease, expectedTag } from '../tools/build-release.mjs';
import { validateReleaseRef } from '../tools/verify-release-ref.mjs';

const placeholder = 'REPLACE_WITH_WAI_TOKEN';
const token = 'wai_fixture_1234567890abcdef';

test('release configuration replaces exactly one placeholder and rejects unsafe credentials', () => {
  assert.equal(configureRelease(`const TOKEN = '${placeholder}';`, token), `const TOKEN = '${token}';`);
  assert.throws(() => configureRelease('sans placeholder', token), /exactement un placeholder/);
  assert.throws(() => configureRelease(placeholder, 'court'), /24 à 256/);
  assert.throws(() => configureRelease(placeholder, `${token}\nleak`), /24 à 256/);
});

test('configured release is private, ignored, and tied to the exact version tag', () => {
  const root = path.resolve(import.meta.dirname, '..');
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^dist\/$/m);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'wai-release-'));
  const sourcePath = path.join(temporary, 'source.user.js');
  const destinationDir = path.join(temporary, 'dist');
  fs.writeFileSync(sourcePath, `const TOKEN = '${placeholder}';\n`);
  assert.throws(() => buildConfiguredRelease({ token, releaseTag: 'wai-v0', sourcePath, destinationDir }), /exactement/);
  const output = buildConfiguredRelease({ token, releaseTag: expectedTag, sourcePath, destinationDir });
  assert.equal(fs.readFileSync(output, 'utf8').includes(placeholder), false);
  assert.equal(fs.readFileSync(output, 'utf8').includes(token), true);
  assert.equal(fs.statSync(output).mode & 0o777, 0o600);
  fs.rmSync(temporary, { recursive: true, force: true });
});

test('metadata applies the pinned SHA-384 to the resource actually loaded', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const metadata = fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8');
  assert.match(metadata, /@require\s+https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@4\.5\.1\/dist\/chart\.umd\.min\.js#sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe\+6DChMTBJemed7ZnvJ/);
});

test('official release tags are refused unless their commit is integrated into main', () => {
  const sha = 'a'.repeat(40);
  assert.equal(validateReleaseRef({ releaseTag: expectedTag, taggedSha: sha, isAncestor: true }), true);
  assert.throws(() => validateReleaseRef({ releaseTag: 'wai-v0.0.0', taggedSha: sha, isAncestor: true }), /exactement/);
  assert.throws(() => validateReleaseRef({ releaseTag: expectedTag, taggedSha: sha, isAncestor: false }), /pas intégré/);
  assert.throws(() => validateReleaseRef({ releaseTag: expectedTag, taggedSha: 'court', isAncestor: true }), /SHA Git complet/);
});
