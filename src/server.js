import http from "http";
import { createApp } from "./app.js";
import { env, getMissingProviders } from "./core/config/env.js";
import { connectDB, disconnectDB } from "./core/config/db.js";
import { logger } from "./core/utils/logger.js";
import { ensureOrdersSeeded } from "./modules/orders/order.service.js";
import { getSettings } from "./modules/settings/settings.service.js";
import { attachVoiceSocket } from "./modules/voice/voice.socket.js";

const bootstrap = async () => {
  const missing = getMissingProviders();
  if (missing.length > 0) {
    logger.warn("Missing AI provider API keys in .env", { missing });
  }

  await connectDB();
  await ensureOrdersSeeded();
  await getSettings();

  const app = createApp();
  const server = http.createServer(app);
  attachVoiceSocket(server);

  server.listen(env.port, () => {
    logger.info(`Backend server running on http://localhost:${env.port}`);
  });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
};

bootstrap().catch((err) => {
  logger.error("Failed to start server", { error: err.message });
  process.exit(1);
});
