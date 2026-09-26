import assert from "node:assert/strict";
import test from "node:test";
import { compareClientVersions } from "./operations.ts";
import { parseOperationsTarget } from "./config.ts";

test("Operations semantic versions order numeric prerelease identifiers and reject malformed observations",()=>{
  assert.equal(compareClientVersions("3.1.0-rc.9","3.1.0-rc.10"),-1);
  assert.equal(compareClientVersions("3.1.0","3.1.0-rc.10"),1);
  assert.equal(compareClientVersions("3.2.0","3.1.0"),1);
  assert.equal(compareClientVersions("3.1.0-rc.01","3.1.0-rc.2"),null);
  assert.equal(compareClientVersions("malformed","3.1.0"),null);
  assert.equal(compareClientVersions("9007199254740992.0.0","1.0.0"),null);
  assert.equal(compareClientVersions(`3.1.0-rc.${"9".repeat(41)}`,"3.1.0-rc.2"),null);
});

test("Operations target requires a configured version and the approved environment URL",()=>{
  assert.equal(parseOperationsTarget({}),undefined);
  const prod="https://static.waar-tools.fr/wai/waar-wai-collector.user.js";
  const staging="https://staging.waar-tools.fr/wai/waar-wai-collector.user.js";
  assert.deepEqual(parseOperationsTarget({WAI_OPERATIONS_TARGET_VERSION:"3.1.0-rc.2",WAI_OPERATIONS_TARGET_URL:prod}),
    {version:"3.1.0-rc.2",url:prod});
  assert.deepEqual(parseOperationsTarget({WAI_OPERATIONS_STAGE:"staging",WAI_OPERATIONS_TARGET_VERSION:"3.1.0-rc.2",WAI_OPERATIONS_TARGET_URL:staging}),
    {version:"3.1.0-rc.2",url:staging});
  assert.throws(()=>parseOperationsTarget({WAI_OPERATIONS_TARGET_VERSION:"3.1.0-rc.2",WAI_OPERATIONS_TARGET_URL:staging}));
  assert.throws(()=>parseOperationsTarget({WAI_OPERATIONS_TARGET_VERSION:"3.1.0-rc.2"}));
});
