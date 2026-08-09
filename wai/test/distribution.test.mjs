import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildConfiguredRelease, configureRelease, expectedTag } from '../tools/build-release.mjs';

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
