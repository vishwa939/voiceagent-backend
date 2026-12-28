import { normalizeOrderId } from "../../core/utils/orderNormalizer.js";

export const runTransferToHuman = async (args = {}, context) => {
  const normalizedOrderId = args.orderId
    ? normalizeOrderId(args.orderId)
    : context.activeOrderId || null;

  const matchesActiveVerifiedOrder =
    Boolean(context.verifiedCustomerName) &&
    (!normalizedOrderId || normalizedOrderId === context.activeOrderId);

  const handoffPayload = {
    customerName: matchesActiveVerifiedOrder
      ? context.verifiedCustomerName
      : "Unverified Customer",
    orderId: normalizedOrderId,
    reason: (args.reason || "Escalated to human specialist").trim(),
    summary: (args.summary || "Customer requested assistance from a human agent.").trim(),
    transferredAt: new Date().toISOString(),
  };

  context.handedOffToHuman = true;
  context.handoffPayload = handoffPayload;
  context.onHandoffCreated?.(handoffPayload);

  return {
    ok: true,
    transferred: true,
    handoff: handoffPayload,
    message:
      "Human handoff initiated. Politely tell the customer you are connecting them to a support specialist and that their details have been shared.",
  };
};
