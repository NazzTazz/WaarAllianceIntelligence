import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const chart = {
  version: '4.5.1',
  sri: 'sha384-jb8JQMbMoBUzgWatfe6COACi2ljcDdZQ2OxczGA3bGNeWe+6DChMTBJemed7ZnvJ',
};
chart.url = `https://cdn.jsdelivr.net/npm/chart.js@${chart.version}/dist/chart.umd.min.js#${chart.sri}`;
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const metadata = fs.readFileSync(path.join(root, 'src/userscript.meta.js'), 'utf8');
if (pkg.devDependencies?.['chart.js'] !== chart.version) throw new Error('Chart.js doit rester verrouillé à 4.5.1.');
if (!metadata.includes(`// @require      ${chart.url}`)) throw new Error('L’URL @require Chart.js ne correspond pas au manifeste verrouillé.');
const bytes = fs.readFileSync(path.join(root, 'node_modules/chart.js/dist/chart.umd.min.js'));
const actual = `sha384-${crypto.createHash('sha384').update(bytes).digest('base64')}`;
if (actual !== chart.sri) throw new Error(`Intégrité Chart.js invalide: ${actual}`);
console.log(`Chart.js ${chart.version} vérifié (${chart.sri}).`);
