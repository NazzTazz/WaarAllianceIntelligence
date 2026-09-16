import { buildApp } from "./app.ts";
import { parseConfig } from "./config.ts";
import { activationConfig } from "./activation.ts";
import { createDatabasePool } from "./database.ts";
import { membershipConfig } from "./membership.ts";
import { moduleDiscoveryConfig } from "./modules.ts";

async function run(): Promise<void> {
  const config = parseConfig(process.env);
  const database = createDatabasePool(config);
  const activation = activationConfig(process.env);
  const bot = activation ?? (process.env.WAI_MEMBERSHIP_ENABLED === "1"
    ? activationConfig({ ...process.env, WAI_ACTIVATION_ENABLED: "1" }) : undefined);
  const membership = membershipConfig(process.env, bot);
  const modules = moduleDiscoveryConfig(process.env);
  const app = await buildApp({ config, database, ...(activation ? { activation } : {}),
    ...(membership ? { membership } : {}), modules });
  let closing = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "Stopping WAI API");
    await app.close();
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    { host: config.host, port: config.port, allowed_origin: config.allowedOrigin },
    "WAI API listening"
  );
}

try {
  await run();
} catch (error) {
  const errorType = error instanceof Error ? error.constructor.name : "UnknownError";
  process.stderr.write(`WAI API startup failed (${errorType})\n`);
  process.exitCode = 1;
}
