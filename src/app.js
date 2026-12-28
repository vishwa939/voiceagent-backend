import express from "express";
import cors from "cors";
import { env, getMissingProviders } from "./core/config/env.js";
import { errorHandler } from "./core/middleware/errorHandler.js";
import { notFound } from "./core/middleware/notFound.js";
import orderRoutes from "./modules/orders/order.routes.js";
import settingsRoutes from "./modules/settings/settings.routes.js";
import callRoutes from "./modules/calls/call.routes.js";

export const createApp = () => {
  const app = express();

  app.use(
    cors({
      origin: env.frontendUrl === "*" ? true : env.frontendUrl.split(","),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    const missingProviders = getMissingProviders();
    res.json({
      success: true,
      status: "ok",
      service: "aura-voice-agent-backend",
      wsPath: "/ws/call",
      missingProviders,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/orders", orderRoutes);
  app.use("/api/settings", settingsRoutes);
  app.use("/api/calls", callRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
};
