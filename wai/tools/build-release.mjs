import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const placeholder = 'REPLACE_WITH_WAI_TOKEN';
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
export const expectedTag = `wai-v${packageJson.version}`;

export function configureRelease(source, token) {
  if (!/^[A-Za-z0-9._~+/=-]{24,256}$/.test(token ?? '') || token === placeholder) {
    throw new Error('WAI_TOKEN doit contenir 24 à 256 caractères sûrs et ne peut pas être le placeholder.');
  }
  const occurrences = source.split(placeholder).length - 1;
  if (occurrences !== 1) throw new Error(`Le livrable doit contenir exactement un placeholder, reçu: ${occurrences}.`);
  return source.replace(placeholder, token);
}

export function buildConfiguredRelease({ token, releaseTag, sourcePath, destinationDir } = {}) {
  if (releaseTag !== expectedTag) throw new Error(`WAI_RELEASE_TAG doit être exactement ${expectedTag}.`);
  const source = fs.readFileSync(sourcePath ?? path.join(root, 'waar-nazz-collector.user.js'), 'utf8');
  const configured = configureRelease(source, token);
  const outputDir = destinationDir ?? path.join(root, 'dist');
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const output = path.join(outputDir, `waar-alliance-intelligence-${packageJson.version}.configured.user.js`);
  fs.writeFileSync(output, configured, { mode: 0o600 });
  fs.chmodSync(output, 0o600);
  return output;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const output = buildConfiguredRelease({ token: process.env.WAI_TOKEN, releaseTag: process.env.WAI_RELEASE_TAG });
    console.log(`Livrable configuré écrit hors Git : ${path.relative(root, output)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
