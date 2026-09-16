// Local, synthetic API only. Run with Node 24: node tools/module-probe.mjs
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildApp } from '../server/src/app.ts';
import { parseConfig } from '../server/src/config.ts';
import { hashBearerToken } from '../server/src/auth.ts';

const token = 'a'.repeat(64); // Public synthetic fixture; never a production credential.
const rows = values => ({ rows: values, rowCount: values.length, fields: [], command: 'SELECT', oid: 0 });
const database = {
  async query(sql, values) {
    if (sql.includes('from public.ingestion_credentials')) return rows(values[0] === hashBearerToken(token) ? [{ found: 1 }] : []);
    if (sql.includes('wai_internal.membership_identity')) return rows([{ player_id: values[0] === hashBearerToken(token) ? '900001' : null, role: 'maintainer', blocked: false }]);
    if (sql.includes('blocked_players')) return rows([{ blocked_players: '0', denied_alliances: '0', responsibles: '1' }]);
    if (sql.includes('from wai_internal.admin_messages')) return rows([
      { key: 'account_blocked', body: 'Compte bloqué (fixture)', version: '1' },
      { key: 'alliance_denied', body: 'Alliance refusée (fixture)', version: '1' }
    ]);
    if (sql.includes('with ids as')) return rows([]);
    throw new Error('Probe database: unsupported query');
  },
  async end() {}
};
const manager = readFileSync(new URL('../src/runtime/module-manager.js', import.meta.url), 'utf8');
const script = `// ==UserScript==
// @name         WAI - Sonde import distant (fixture locale)
// @namespace    community.waar.intelligence.probe
// @version      0.1.0
// @description  Diagnostic technique sans credential WAI ni action de jeu.
// @match        https://waar.me/*
// @grant        GM.xmlHttpRequest
// @grant        GM_info
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==
(async function () {
  'use strict';
  const MODULE_DISCOVERY_API_URL = 'http://127.0.0.1:18765/v1/modules';
  const MODULE_HOST_CONTRACT_VERSION = 2;
  const MODULE_DISCOVERY_REFRESH_MS = 30000;
  ${manager}
  const controller = new AbortController();
  let cleanup;
  const box = document.createElement('aside');
  box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;background:#fff;color:#111;padding:16px;border:2px solid #555;max-width:460px;font:14px sans-serif;';
  const button = document.createElement('button');
  button.textContent = 'Tester le module distant WAI';
  const close = document.createElement('button');
  close.textContent = 'Fermer la sonde';
  const output = document.createElement('pre');
  output.style.cssText = 'white-space:pre-wrap;color:inherit;';
  const root = document.createElement('div');
  const report = text => { output.textContent += text + '\\n'; };
  box.append(button, close, output, root);
  document.body.append(box);
  report(navigator.userAgent);
  report('Tampermonkey ' + GM_info.version);
  close.onclick = () => { controller.abort(); cleanup?.(); box.remove(); };
  button.onclick = async () => {
    button.disabled = true;
    const signal = controller.signal;
    const token = '${token}';
    try {
      const discovery = JSON.parse((await moduleRequest('', token, signal)).responseText);
      const descriptor = authorizedModuleDescriptor(discovery);
      report('1. Découverte authentifiée : OK');
      const response = await moduleRequest('/' + descriptor.id + '/' + descriptor.version + '/code', token, signal);
      report('2. Code téléchargé : ' + new TextEncoder().encode(response.responseText).length + ' octets');
      const module = await importWaiModule(response.responseText, descriptor, signal);
      report('3. SHA-256 et import natif : OK');
      cleanup = await module.mount(Object.freeze({
        contractVersion: 2, root, signal, playerId: 900001, role: descriptor.role,
        getProof: async () => {
          const proof = JSON.parse((await moduleRequest('/' + descriptor.id + '/proof', token, signal)).responseText);
          return Object.freeze({ playerId: proof.player_id, role: proof.role });
        },
        request: async (operation, options = {}) => {
          const query = new URLSearchParams(options.query ?? {});
          const suffix = query.size ? '?' + query : '';
          const response = await moduleRequest('/' + descriptor.id + '/api/' + operation + suffix, token, signal,
            { method: options.method ?? 'GET', body: options.body });
          const payload = JSON.parse(response.responseText);
          if (response.status < 200 || response.status >= 300 || !payload.ok) throw new Error(payload?.error?.message ?? 'API module indisponible');
          return payload;
        }
      }));
      report('4. Module monté : OK — ouvrir Admin WAI');
    } catch (error) {
      controller.abort(); cleanup?.();
      report('ÉCHEC : ' + error.name + ' — ' + error.message);
    }
  };
})();
`;
export async function buildModuleProbe() {
  const app = await buildApp({
    config: parseConfig({ DATABASE_URL: 'postgresql://fixture:fixture@localhost/unused', WAI_ALLOWED_ORIGIN: 'https://waar.me' }),
    database, logger: false
  });
  app.get('/probe.user.js', async (_request, reply) => reply.type('text/javascript; charset=utf-8').send(script));
  return app;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const app = await buildModuleProbe();
  await app.listen({ host: '127.0.0.1', port: 18765 });
  console.log('Sonde locale : http://127.0.0.1:18765/probe.user.js');
  console.log('Installer manuellement dans Tampermonkey, ouvrir Waar, cliquer Tester. Ctrl+C pour arrêter.');
}
