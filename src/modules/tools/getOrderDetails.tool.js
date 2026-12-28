import { verifyAndGetOrder } from "../orders/order.service.js";

export const runGetOrderDetails = async (args = {}, context) => {
  const result = await verifyAndGetOrder(args.orderId, args.phoneLast4);

  if (result.verified && result.order) {
    context.verifiedOrders.add(result.order.orderId);
    context.verifiedOrderOwners?.set(
      result.order.orderId,
      result.order.customerName
    );
    context.verifiedCustomerName = result.order.customerName;
    context.activeOrderId = result.order.orderId;
    context.failedVerifyCount = 0;
    return result;
  }

  if (result.reason === "PHONE_MISMATCH") {
    context.failedVerifyCount = (context.failedVerifyCount || 0) + 1;
    if (context.failedVerifyCount >= 2) {
      return {
        ...result,
        suggestHandoff: true,
        message:
          "Phone verification has failed twice. Still share NO order details. Empathetically offer to connect the customer to a human specialist using transfer_to_human.",
      };
    }
  }

  return result;
};
