import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
export const expectedTag = `wai-v${packageJson.version}`;

export function validateReleaseRef({ releaseTag, taggedSha, isAncestor }) {
  if (releaseTag !== expectedTag) throw new Error(`Le tag doit être exactement ${expectedTag}.`);
  if (!/^[0-9a-f]{40}$/i.test(taggedSha ?? '')) throw new Error('GITHUB_SHA doit être un SHA Git complet.');
  if (!isAncestor) throw new Error(`Le commit tagué ${taggedSha} n’est pas intégré à origin/main.`);
  return true;
}

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

export function verifyCurrentReleaseRef(env = process.env) {
  const fetched = git(['fetch', '--no-tags', 'origin', 'main:refs/remotes/origin/main']);
  if (fetched.status !== 0) throw new Error(`Impossible de récupérer origin/main : ${fetched.stderr.trim()}`);
  const ancestry = git(['merge-base', '--is-ancestor', env.GITHUB_SHA ?? '', 'origin/main']);
  if (![0, 1].includes(ancestry.status)) throw new Error(`Vérification d’ascendance impossible : ${ancestry.stderr.trim()}`);
  return validateReleaseRef({
    releaseTag: env.GITHUB_REF_NAME,
    taggedSha: env.GITHUB_SHA,
    isAncestor: ancestry.status === 0,
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    verifyCurrentReleaseRef();
    console.log(`${process.env.GITHUB_REF_NAME} pointe sur un commit intégré à origin/main.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
