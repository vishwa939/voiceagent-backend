import { Order } from "./order.model.js";
import { SEED_ORDERS } from "./order.seed.js";
import { ORDER_STATUS } from "../../core/config/constants.js";
import {
  normalizeOrderId,
  normalizePhoneLast4,
} from "../../core/utils/orderNormalizer.js";

export const ensureOrdersSeeded = async () => {
  const count = await Order.countDocuments();
  if (count === 0) {
    await Order.insertMany(SEED_ORDERS);
  }
};

export const listOrders = async () => {
  return Order.find().sort({ orderId: 1 }).lean();
};

export const resetDemoOrders = async () => {
  await Order.deleteMany({});
  const inserted = await Order.insertMany(SEED_ORDERS);
  return inserted.map((doc) => doc.toObject());
};

export const verifyAndGetOrder = async (rawOrderId, rawPhoneLast4) => {
  const orderId = normalizeOrderId(rawOrderId);
  const phoneLast4 = normalizePhoneLast4(rawPhoneLast4);

  if (!orderId || !/^ORD-\d+$/i.test(orderId)) {
    return {
      ok: false,
      found: false,
      verified: false,
      reason: "INVALID_ORDER_ID",
      message: "Please ask the customer to repeat their valid Order ID (e.g., ORD-103).",
    };
  }

  if (!phoneLast4 || phoneLast4.length !== 4) {
    return {
      ok: false,
      found: false,
      verified: false,
      orderId,
      reason: "MISSING_PHONE_DIGITS",
      message: "Please ask the customer for the last 4 digits of their phone number.",
    };
  }

  const order = await Order.findOne({ orderId }).lean();
  if (!order) {
    return {
      ok: false,
      found: false,
      verified: false,
      orderId,
      reason: "ORDER_NOT_FOUND",
      message: `No order found with ID ${orderId}. Do not guess; ask the customer to check the Order ID.`,
    };
  }

  if (order.phoneLast4 !== phoneLast4) {
    return {
      ok: false,
      found: true,
      verified: false,
      orderId,
      reason: "PHONE_MISMATCH",
      message:
        "The last 4 phone digits do not match this order. Do NOT share any order details. Ask the customer to re-verify.",
    };
  }

  return {
    ok: true,
    found: true,
    verified: true,
    order: {
      orderId: order.orderId,
      customerName: order.customerName,
      item: order.item,
      value: order.value,
      paymentMethod: order.paymentMethod,
      status: order.status,
      notes: order.notes,
      deliveredDaysAgo: order.deliveredDaysAgo,
      withinReturnWindow:
        order.status === ORDER_STATUS.DELIVERED &&
        order.deliveredDaysAgo !== null &&
        order.deliveredDaysAgo <= 7,
      withinDamageWindow:
        order.status === ORDER_STATUS.DELIVERED &&
        order.deliveredDaysAgo !== null &&
        order.deliveredDaysAgo <= 2,
    },
  };
};

export const cancelOrderInCode = async ({
  rawOrderId,
  verifiedOrders,
  customerConfirmed,
}) => {
  const orderId = normalizeOrderId(rawOrderId);

  if (!orderId || !/^ORD-\d+$/i.test(orderId)) {
    return {
      ok: false,
      reason: "INVALID_ORDER_ID",
      message: "Order ID is missing or invalid. Ask the customer again.",
    };
  }

  if (!verifiedOrders?.has(orderId)) {
    return {
      ok: false,
      orderId,
      reason: "NOT_VERIFIED",
      message:
        "Order is not verified yet. Call get_order_details with the Order ID and last 4 phone digits before cancelling.",
    };
  }

  if (customerConfirmed !== true) {
    return {
      ok: false,
      orderId,
      reason: "CONFIRMATION_REQUIRED",
      message:
        "Customer has not explicitly confirmed cancellation yet. Repeat the Order ID and wait for a clear 'yes' before cancelling.",
    };
  }

  const order = await Order.findOne({ orderId });
  if (!order) {
    return {
      ok: false,
      orderId,
      reason: "ORDER_NOT_FOUND",
      message: `No order found with ID ${orderId}.`,
    };
  }

  if (order.status === ORDER_STATUS.CANCELLED) {
    return {
      ok: false,
      orderId,
      status: order.status,
      reason: "ALREADY_CANCELLED",
      message: `Order ${orderId} is already cancelled.`,
    };
  }

  // HARD CODE RULE: only orders in Processing can be cancelled
  if (order.status !== ORDER_STATUS.PROCESSING) {
    return {
      ok: false,
      orderId,
      status: order.status,
      reason: "NOT_PROCESSING",
      message: `Cannot cancel ${orderId} because its status is '${order.status}'. Only 'Processing' orders can be cancelled. Tell the customer they may refuse the delivery at the door.`,
    };
  }

  order.status = ORDER_STATUS.CANCELLED;
  order.notes = `${order.notes} Cancelled via Aria voice support.`.trim();
  await order.save();

  return {
    ok: true,
    orderId: order.orderId,
    customerName: order.customerName,
    status: order.status,
    message: `Order ${order.orderId} has been successfully cancelled.`,
  };
};
