import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const fragments = ['config.js', 'domain.js', 'collectors.js', 'storage-client.js', 'activation.js', 'ui.js', 'ui-stats.js', 'ui-panel.js', 'ui-styles.js', 'module-manager.js', 'view-loader.js', 'application.js'];
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8').trimEnd();
const metadataSource = fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8');
const metadata = `${metadataSource.trimEnd()}\n`;
const body = fragments.map(file => read(`src/runtime/${file}`)).join('\n\n');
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
const artifacts = new Map([
  [path.join(root, 'waar-wai-collector.meta.js'), metadataSource],
  [path.join(root, 'waar-wai-collector.user.js'), output],
  [path.join(root, 'modules/collector.mjs'), collector],
]);

if (process.argv.includes('--check')) {
  for (const [destination, expected] of artifacts) {
    if (!fs.existsSync(destination) || fs.readFileSync(destination, 'utf8') !== expected) {
      console.error(`${path.basename(destination)} ne correspond pas aux sources modulaires. Lancez npm run build.`);
      process.exitCode = 1;
    }
  }
} else {
  for (const [destination, content] of artifacts) fs.writeFileSync(destination, content);
}
