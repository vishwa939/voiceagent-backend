import { verifyAndGetOrder } from "../orders/order.service.js";

export const runGetOrderDetails = async (args = {}, context) => {
  const result = await verifyAndGetOrder(args.orderId, args.phoneLast4);

  if (result.verified && result.order) {
    context.verifiedOrders.add(result.order.orderId);
    context.verifiedCustomerName = result.order.customerName;
    context.activeOrderId = result.order.orderId;
  }

  return result;
};
