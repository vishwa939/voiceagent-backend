import { Router } from "express";
import { getOrders, resetOrders } from "./order.controller.js";

const router = Router();

router.get("/", getOrders);
router.post("/reset", resetOrders);

export default router;
