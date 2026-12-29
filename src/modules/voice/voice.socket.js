import { WebSocketServer } from "ws";
import { logger } from "../../core/utils/logger.js";
import { CallSession } from "./callSession.js";

export const attachVoiceSocket = (httpServer) => {
  const wss = new WebSocketServer({
    server: httpServer,
    path: "/ws/call",
  });

  wss.on("connection", (ws) => {
    logger.info("Voice WebSocket client connected");

    const send = (payload) => {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const session = new CallSession(send);

    ws.on("message", async (data, isBinary) => {
      try {
        if (isBinary) {
          session.handleAudioChunk(data);
          return;
        }

        const msg = JSON.parse(data.toString());

        switch (msg.type) {
          case "call.start":
            await session.start(msg.settings);
            break;
          case "user.text":
            await session.processUserTurn(msg.text);
            break;
          case "settings.update":
            session.updateLiveSettings(msg.settings);
            break;
          case "barge_in":
            session.handleBargeIn();
            break;
          case "playback.done":
            session.enterListeningMode();
            break;
          case "call.end":
            await session.end("user_hangup");
            break;
          default:
            send({
              type: "error",
              code: "UNKNOWN_EVENT",
              message: `Unknown WebSocket event: ${msg.type}`,
            });
        }
      } catch (err) {
        logger.error("WebSocket message handling error", { error: err.message });
        send({
          type: "error",
          code: err.code || "WS_ERROR",
          message: err.message || "Unexpected WebSocket error.",
        });
      }
    });

    ws.on("close", async () => {
      logger.info("Voice WebSocket client disconnected");
      if (!session.ended && session.transcript.length > 0) {
        await session.end("disconnect");
      } else {
        session.clearSilenceTimer();
        session.clearPlaybackFallbackTimer();
        session.clearUtteranceFlushTimer();
        session.abortController?.abort();
        session.abortController = null;
        session.sttStream?.close();
      }
    });

    ws.on("error", (err) => {
      logger.error("Voice WebSocket error", { error: err.message });
    });
  });

  logger.info("WebSocket voice server attached at /ws/call");
  return wss;
};
