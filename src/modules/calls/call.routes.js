import { Router } from "express";
import { handleGetCallById, handleListCalls } from "./call.controller.js";

const router = Router();

router.get("/", handleListCalls);
router.get("/:id", handleGetCallById);

export default router;
