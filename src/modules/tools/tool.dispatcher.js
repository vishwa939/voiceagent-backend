import { runGetOrderDetails } from "./getOrderDetails.tool.js";
import { runCancelOrder } from "./cancelOrder.tool.js";
import { runTransferToHuman } from "./transferToHuman.tool.js";

const TOOL_HANDLERS = {
  get_order_details: runGetOrderDetails,
  cancel_order: runCancelOrder,
  transfer_to_human: runTransferToHuman,
};

export const dispatchToolCall = async (functionCall, context) => {
  const name = functionCall?.name;
  const args = functionCall?.args || {};
  const startedAt = Date.now();
  const handler = TOOL_HANDLERS[name];

  if (!handler) {
    const unknownResult = {
      ok: false,
      reason: "UNKNOWN_TOOL",
      message: `Tool '${name}' is not supported.`,
    };
    const event = {
      name,
      args,
      result: unknownResult,
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
    context.toolEvents.push(event);
    context.onToolEvent?.(event);
    return unknownResult;
  }

  try {
    const result = await handler(args, context);
    const event = {
      name,
      args,
      result,
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
    if (!context.toolsUsed.includes(name)) {
      context.toolsUsed.push(name);
    }
    context.toolEvents.push(event);
    context.onToolEvent?.(event);
    return result;
  } catch (err) {
    const errResult = {
      ok: false,
      reason: "TOOL_EXECUTION_ERROR",
      message: `Tool execution failed: ${err.message}`,
    };
    const event = {
      name,
      args,
      result: errResult,
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
    context.toolEvents.push(event);
    context.onToolEvent?.(event);
    return errResult;
  }
};
