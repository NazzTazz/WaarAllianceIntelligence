import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CI_GROUPS = Object.freeze([
  'vectors',
  'waar_sim',
  'waar_lab',
  'sim_stack',
  'wai_userscript',
  'wai_legacy',
  'wai_postgres',
  'wai_server',
  'wai_ops',
  'wai_stack',
]);

const exact = (...values) => value => values.includes(value);
const under = (...prefixes) => value => prefixes.some(prefix => value.startsWith(prefix));
const any = (...predicates) => value => predicates.some(predicate => predicate(value));

const sharedEngine = under('wai/shared/');
const simulatorContract = exact('WAI-SIMULATOR-CONTRACT.md');
const rootPackage = exact('wai/package.json', 'wai/package-lock.json');

const rules = Object.freeze({
  vectors: any(
    under('simulator/tests/', 'simulator/vectors/', 'simulator/scenarios/'),
    exact('simulator/package.json'),
    sharedEngine,
    simulatorContract,
  ),
  waar_sim: any(
    under('simulator/waar-sim/', 'simulator/vectors/', 'simulator/scenarios/'),
    sharedEngine,
    simulatorContract,
  ),
  waar_lab: any(
    under('simulator/waar-lab/', 'simulator/vectors/', 'simulator/scenarios/'),
    sharedEngine,
    simulatorContract,
  ),
  sim_stack: any(under('ops/sim/', 'simulator/waar-sim/')),
  wai_userscript: any(
    under('wai/src/', 'wai/modules/', 'wai/test/fixtures/'),
    exact(
      'wai/waar-wai-collector.meta.js',
      'wai/waar-wai-collector.user.js',
      'wai/tools/build-userscript.mjs',
      'wai/tools/verify-dependencies.mjs',
      'wai/tools/verify-release-ref.mjs',
      'wai/test/build.test.mjs',
      'wai/test/distribution.test.mjs',
      'wai/test/userscript.test.mjs',
      'wai/test/manual-credentials.test.mjs',
      'wai/test/module-manager.test.mjs',
      'wai/test/collector-loader.test.mjs',
      'wai/test/collector-runtime.test.mjs',
    ),
    rootPackage,
    simulatorContract,
  ),
  wai_legacy: any(
    under('wai/supabase/'),
    exact('wai/test/simulator.test.mjs'),
    sharedEngine,
    rootPackage,
    simulatorContract,
  ),
  wai_postgres: any(under('wai/postgres/'), exact('wai/compose.local.yaml')),
  wai_server: any(under('wai/server/', 'wai/modules/'), exact('wai/tools/module-probe.mjs', 'ops/wai/provision-player.sh', 'ops/wai/test-provision-player.sh'), sharedEngine, rootPackage, simulatorContract),
  wai_ops: any(
    under('ops/wai/'),
    exact(
      '.github/workflows/deploy-wai-candidate.yml',
      '.github/workflows/wai-release.yml',
      'wai/tools/verify-release-ref.mjs',
    ),
  ),
  wai_stack: any(
    under('wai/server/', 'wai/modules/', 'wai/postgres/', 'wai/shared/', 'ops/wai/migration/'),
    rootPackage,
    exact(
      'ops/wai/Dockerfile',
      'ops/wai/compose.yaml',
      'ops/wai/bootstrap-database.sh',
      'ops/wai/test-stack.sh',
    ),
  ),
});

const routingFiles = new Set([
  '.github/workflows/simulator-ci.yml',
  'wai/tools/classify-ci-changes.mjs',
  'wai/test/ci-changes.test.mjs',
]);

function normalize(value) {
  return String(value).trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

export function classifyChangedPaths(values) {
  const paths = [...new Set(values.map(normalize).filter(Boolean))];
  const result = Object.fromEntries(CI_GROUPS.map(group => [group, false]));
  if (paths.some(value => routingFiles.has(value))) {
    for (const group of CI_GROUPS) result[group] = true;
  } else {
    for (const group of CI_GROUPS) {
      result[group] = paths.some(rules[group]);
    }
  }
  return { has_changes: paths.length > 0, ...result };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const changedPaths = fs.readFileSync(0, 'utf8').split(/\r?\n/);
  const result = classifyChangedPaths(changedPaths);
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    for (const [name, enabled] of Object.entries(result)) {
      process.stdout.write(`${name}=${enabled}\n`);
    }
  }
}
