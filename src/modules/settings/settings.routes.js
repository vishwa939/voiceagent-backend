import { Router } from "express";
import {
  handleGetSettings,
  handleResetSettings,
  handleUpdateSettings,
  handleVoicePreview,
} from "./settings.controller.js";

const router = Router();

router.get("/", handleGetSettings);
router.put("/", handleUpdateSettings);
router.post("/reset", handleResetSettings);
router.post("/preview", handleVoicePreview);

export default router;
