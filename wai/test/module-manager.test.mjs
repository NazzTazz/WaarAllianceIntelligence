import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const adminModuleSource = read('src/runtime/admin-module.js');
const managerSource = read('src/runtime/module-manager.js');

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function authorizedResponse(options, role) {
  const proof = new URL(options.url).pathname.endsWith('/poc');
  queueMicrotask(() => options.onload({
    status: 200,
    finalUrl: options.url,
    responseText: JSON.stringify(proof ? {
      ok: true,
      module: 'wai-admin',
      module_version: '0.1.0-poc.1',
      host_contract_version: 1,
      player_id: 900001,
      role
    } : {
      ok: true,
      schema_version: 1,
      host_contract_version: 1,
      modules: [{ id: 'wai-admin', version: '0.1.0-poc.1', host_contract_version: 1, role }]
    })
  }));
}

function harness() {
  const dom = new JSDOM('<!doctype html><html><body><aside id="wai-panel"><div class="wai-panel-body"></div></aside></body></html>', {
    url: 'https://waar.me/', runScripts: 'dangerously'
  });
  const { window } = dom;
  let currentPlayer = { id: 900001, name: 'Fixture' };
  let responder = options => authorizedResponse(options, 'administrator');
  const requests = [];
  window.GM = {
    xmlHttpRequest(options) {
      requests.push(options);
      let aborted = false;
      responder({
        ...options,
        onload: response => { if (!aborted) options.onload(response); },
        onerror: error => { if (!aborted) options.onerror(error); }
      });
      return { abort() { aborted = true; options.onabort?.(); } };
    }
  };
  window.eval(`
    const MODULE_DISCOVERY_API_URL = 'https://api.waar-tools.fr/v1/modules';
    const MODULE_PROOF_API_URL = 'https://api.waar-tools.fr/v1/modules/wai-admin/poc';
    const MODULE_HOST_CONTRACT_VERSION = 1;
    const MODULE_DISCOVERY_REFRESH_MS = 30000;
    let sourcePlayer = { id: 900001, name: 'Fixture' };
    function accountFrom() { return globalThis.__currentPlayer(); }
    async function credentialToken() { return '${'a'.repeat(64)}'; }
    ${adminModuleSource}
    ${managerSource}
    globalThis.__waiModuleTest = {
      refreshAuthorizedModules,
      deactivateWaiModules,
      active: () => activeWaiModule
    };
  `);
  window.__currentPlayer = () => currentPlayer;
  return {
    window,
    requests,
    hooks: window.__waiModuleTest,
    setPlayer(player) { currentPlayer = player; },
    respondWith(nextResponder) { responder = nextResponder; },
    close() { window.__waiModuleTest.deactivateWaiModules(); dom.window.close(); }
  };
}

for (const role of ['administrator', 'maintainer']) {
  test(`the ${role} module mounts only after authenticated discovery and cleans up on removal`, async () => {
    const env = harness();
    env.respondWith(options => authorizedResponse(options, role));
    await env.hooks.refreshAuthorizedModules();
    const rootElement = env.window.document.querySelector('[data-wai-module="wai-admin"]');
    assert.ok(rootElement);
    assert.equal(env.requests.length, 2);
    assert.equal(env.requests[0].url, 'https://api.waar-tools.fr/v1/modules');
    assert.equal(env.requests[0].anonymous, true);
    assert.equal(env.requests[0].redirect, 'error');
    assert.equal(env.requests[0].headers.Authorization, `Bearer ${'a'.repeat(64)}`);
    assert.equal(env.requests[0].url.includes('a'.repeat(64)), false);
    assert.equal(env.requests[1].url, 'https://api.waar-tools.fr/v1/modules/wai-admin/poc');
    assert.equal(env.requests[1].headers.Authorization, `Bearer ${'a'.repeat(64)}`);
    assert.equal(env.requests[1].url.includes('a'.repeat(64)), false);
    rootElement.querySelector('button').click();
    assert.equal(rootElement.querySelector('.wai-admin-poc-view').hidden, false);
    assert.match(rootElement.textContent, role === 'maintainer' ? /Mainteneur/ : /Administrateur/);

    env.respondWith(options => queueMicrotask(() => options.onload({
      status: 200, finalUrl: options.url,
      responseText: JSON.stringify({ ok: true, schema_version: 1, host_contract_version: 1, modules: [] })
    })));
    await env.hooks.refreshAuthorizedModules();
    assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
    assert.equal(env.hooks.active(), null);
    env.close();
  });
}

test('ordinary, incompatible and network responses never leave a privileged surface behind', async () => {
  const env = harness();
  env.respondWith(options => queueMicrotask(() => options.onload({
    status: 200, finalUrl: options.url,
    responseText: JSON.stringify({ ok: true, schema_version: 1, host_contract_version: 1, modules: [] })
  })));
  await env.hooks.refreshAuthorizedModules();
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);

  env.respondWith(options => queueMicrotask(() => options.onload({
    status: 200, finalUrl: options.url,
    responseText: JSON.stringify({
      ok: true, schema_version: 1, host_contract_version: 2,
      modules: [{ id: 'wai-admin', version: '0.1.0-poc.1', host_contract_version: 2, role: 'administrator' }]
    })
  })));
  await env.hooks.refreshAuthorizedModules();
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);

  env.respondWith(options => queueMicrotask(() => options.onerror(new Error('offline'))));
  await env.hooks.refreshAuthorizedModules();
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  env.close();
});

test('an entitlement removed between discovery and the privileged proof prevents mounting', async () => {
  const env = harness();
  env.respondWith(options => {
    if (new URL(options.url).pathname.endsWith('/poc')) {
      queueMicrotask(() => options.onload({ status: 403, finalUrl: options.url, responseText: '{}' }));
      return;
    }
    authorizedResponse(options, 'administrator');
  });
  await env.hooks.refreshAuthorizedModules();
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  assert.equal(env.hooks.active(), null);
  env.close();
});

test('late discovery responses cannot mount after an account change', async () => {
  const env = harness();
  let deliver;
  env.respondWith(options => { deliver = () => options.onload({
    status: 200, finalUrl: options.url,
    responseText: JSON.stringify({
      ok: true, schema_version: 1, host_contract_version: 1,
      modules: [{ id: 'wai-admin', version: '0.1.0-poc.1', host_contract_version: 1, role: 'maintainer' }]
    })
  }); });
  const pending = env.hooks.refreshAuthorizedModules();
  await tick();
  env.setPlayer({ id: 900002, name: 'Autre compte' });
  env.hooks.deactivateWaiModules();
  deliver();
  await pending;
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  env.close();
});

test('an in-flight privileged proof is aborted and removed on account change', async () => {
  const env = harness();
  let deliverProof;
  env.respondWith(options => {
    if (new URL(options.url).pathname.endsWith('/poc')) {
      deliverProof = () => options.onload({
        status: 200, finalUrl: options.url,
        responseText: JSON.stringify({
          ok: true, module: 'wai-admin', module_version: '0.1.0-poc.1',
          host_contract_version: 1, player_id: 900001, role: 'maintainer'
        })
      });
      return;
    }
    authorizedResponse(options, 'maintainer');
  });
  const pending = env.hooks.refreshAuthorizedModules();
  await tick();
  assert.equal(typeof deliverProof, 'function');
  env.setPlayer({ id: 900002, name: 'Autre compte' });
  env.hooks.deactivateWaiModules();
  deliverProof();
  await pending;
  assert.equal(env.window.document.querySelector('[data-wai-module]'), null);
  env.close();
});

test('the runtime contains no string evaluation or page credential bridge', () => {
  const implementation = `${adminModuleSource}\n${managerSource}`;
  assert.doesNotMatch(implementation, /\beval\s*\(|new\s+Function\s*\(|unsafeWindow|postMessage/);
  assert.doesNotMatch(adminModuleSource, /Authorization|credential|token/i);
});
