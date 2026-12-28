import { cancelOrderInCode } from "../orders/order.service.js";

export const runCancelOrder = async (args = {}, context) => {
  const result = await cancelOrderInCode({
    rawOrderId: args.orderId,
    verifiedOrders: context.verifiedOrders,
    customerConfirmed: args.customerConfirmed,
  });

  if (result.ok) {
    context.activeOrderId = result.orderId;
    context.onOrderUpdated?.(result.orderId, result.status);
  }

  return result;
};
