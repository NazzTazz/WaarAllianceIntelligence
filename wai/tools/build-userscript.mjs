import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const fragments = ['config.js', 'domain.js', 'collectors.js', 'storage-client.js', 'ui.js', 'application.js'];
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8').trimEnd();
const body = fragments.map(file => read(`src/runtime/${file}`)).join('\n\n');
const output = `${read('src/userscript.meta.js')}\n\n(async function () {\n  'use strict';\n\n${body}\n})();\n`;
const destination = path.join(root, 'waar-nazz-collector.user.js');

if (process.argv.includes('--check')) {
  if (fs.readFileSync(destination, 'utf8') !== output) {
    console.error('Le userscript généré ne correspond pas aux sources modulaires. Lancez npm run build.');
    process.exitCode = 1;
  }
} else {
  fs.writeFileSync(destination, output);
}
