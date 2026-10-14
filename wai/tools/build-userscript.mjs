import fs from 'node:fs';
import path from 'node:path';
import { UNIT_STATS, WEATHER } from '../shared/simulation.js';

const root = path.resolve(import.meta.dirname, '..');
const staging = process.argv.includes('--staging');
const buildNumber = process.env.WAI_STAGING_BUILD_NUMBER || '0';
if (staging && !/^\d+$/.test(buildNumber)) throw new Error('WAI_STAGING_BUILD_NUMBER must be numeric');
const fragments = ['config.js', 'domain.js', 'collectors.js', 'storage-client.js', 'activation.js', 'ui.js', 'ui-stats.js', 'ui-army-ledger.js', 'ui-panel.js', 'ui-styles.js', 'module-manager.js', 'view-loader.js', 'application.js'];
const normalizeLineEndings = content => content.replace(/\r\n?/g, '\n');
const read = relative => normalizeLineEndings(fs.readFileSync(path.join(root, relative), 'utf8')).trimEnd();
const metadataSource = normalizeLineEndings(fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8'));
const stagingTransform = content => content
  .replace(/(const CLIENT_VERSION = ')([^']+)(';)/, (_, prefix, version, suffix) => `${prefix}${version}.${buildNumber}${suffix}`)
  .replaceAll('https://api.waar-tools.fr', 'https://staging.waar-tools.fr')
  .replaceAll('https://static.waar-tools.fr', 'https://staging.waar-tools.fr')
  .replaceAll('waar-alliance-intel:', 'waar-alliance-intel-staging:')
  .replaceAll('wai-activation:', 'wai-staging-activation:')
  .replaceAll('wai-queue:', 'wai-staging-queue:')
  .replace('const AUTO_ACTIVATION_ENABLED = true;', 'const AUTO_ACTIVATION_ENABLED = false;');
const stageMetadata = stagingTransform(metadataSource)
  .replace('Waar Alliance Intelligence RC0', 'Waar Alliance Intelligence Staging')
  .replace('community.waar.intelligence', 'community.waar.intelligence.staging')
  .replace(/(\/\/ @version\s+)(\S+)/, (_, prefix, version) => `${prefix}${version}.${buildNumber}`)
  .replace('@connect      api.waar-tools.fr', '@connect      staging.waar-tools.fr');
const selectedMetadata = staging ? stageMetadata : metadataSource;
const metadata = `${selectedMetadata.trimEnd()}\n`;
const ledgerModel = `  const ARMY_LEDGER_MODEL = ${JSON.stringify({ stats: UNIT_STATS, weather: WEATHER })};\n\n`;
const body = ledgerModel + fragments.map(file => staging ? stagingTransform(read(`src/runtime/${file}`)) : read(`src/runtime/${file}`)).join('\n\n');
const output = `${metadata}\n(async function () {\n  'use strict';\n\n${body}\n})();\n`;
const collectorBody = ['src/modules/collector-domain.js', 'src/modules/collector-parsers.js', 'src/modules/collector-runtime.js']
  .map(file => read(file)).join('\n\n');
const collector = `// Generated from src/modules/collector-domain.js, collector-parsers.js and collector-runtime.js.\n` +
  `const module = { id: 'wai-collector', version: '0.1.0', hostContractVersion: 4, mount(host) {\n` +
  `  const JOURNAL_PAGE_SIZE = 10, MAX_JOURNAL_PAGES = 100, REPORT_ACK_VERSION = 1;\n` +
  `  const UNITS = ['soldats', 'lanciers', 'archers', 'chevaliers'];\n` +
  `  let sourcePlayer = { id: host.playerId, name: host.playerName || null };\n` +
  `  let sourceAlliance = null, sourceArmy = null, sourceWeather = null, sourceBarracks = null;\n` +
  `${collectorBody}\n  return startCollector();\n} };\nexport default module;\n`;
const destination = staging ? path.join(root, 'dist/staging') : root;
const artifacts = new Map([
  [path.join(destination, 'waar-wai-collector.meta.js'), selectedMetadata],
  [path.join(destination, 'waar-wai-collector.user.js'), output],
  ...staging ? [] : [[path.join(root, 'modules/collector.mjs'), collector]],
]);
if (staging && (!body.includes('https://staging.waar-tools.fr/v1/') || !body.includes('const AUTO_ACTIVATION_ENABLED = false;') || body.includes('https://api.waar-tools.fr') || body.includes('waar-alliance-intel:') || selectedMetadata.includes('api.waar-tools.fr'))) {
  throw new Error('Staging userscript is not isolated from production');
}

if (process.argv.includes('--check')) {
  for (const [destination, expected] of artifacts) {
    if (!fs.existsSync(destination) || fs.readFileSync(destination, 'utf8') !== expected) {
      console.error(`${path.basename(destination)} ne correspond pas aux sources modulaires. Lancez npm run build.`);
      process.exitCode = 1;
    }
  }
} else {
  fs.mkdirSync(destination, { recursive: true });
  for (const [destination, content] of artifacts) fs.writeFileSync(destination, content);
}
