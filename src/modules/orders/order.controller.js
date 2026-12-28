import { listOrders, resetDemoOrders } from "./order.service.js";

export const getOrders = async (_req, res, next) => {
  try {
    const orders = await listOrders();
    res.json({ success: true, data: orders });
  } catch (err) {
    next(err);
  }
};

export const resetOrders = async (_req, res, next) => {
  try {
    const orders = await resetDemoOrders();
    res.json({
      success: true,
      message: "Demo orders restored to original state.",
      data: orders,
    });
  } catch (err) {
    next(err);
  }
};
