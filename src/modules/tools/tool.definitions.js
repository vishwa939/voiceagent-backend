import { Type } from "@google/genai";

export const TOOL_DECLARATIONS = [
  {
    name: "get_order_details",
    description:
      "Look up and verify an Aura Skincare order. Requires BOTH the Order ID and the last 4 digits of the customer's phone number before sharing any order details.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "The customer's order ID, e.g., ORD-103.",
        },
        phoneLast4: {
          type: Type.STRING,
          description: "The last 4 digits of the customer's phone number, e.g., 1177.",
        },
      },
      required: ["orderId", "phoneLast4"],
    },
  },
  {
    name: "cancel_order",
    description:
      "Cancel an Aura Skincare order. Only call this AFTER verifying the order with get_order_details AND receiving an explicit 'yes' confirmation from the customer. The server code enforces that only Processing orders can be cancelled.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "The verified order ID to cancel, e.g., ORD-103.",
        },
        customerConfirmed: {
          type: Type.BOOLEAN,
          description:
            "True ONLY if Aria repeated the order ID and the customer clearly confirmed cancellation with a yes.",
        },
      },
      required: ["orderId", "customerConfirmed"],
    },
  },
  {
    name: "transfer_to_human",
    description:
      "Transfer the customer to a human support specialist. Use when the product arrived damaged/defective, the customer asks for a human, or the policies do not cover the question.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        orderId: {
          type: Type.STRING,
          description: "The order ID if known, otherwise an empty string.",
        },
        reason: {
          type: Type.STRING,
          description:
            "Short reason for escalation, e.g., 'Damaged item', 'Customer requested human', or 'Policy does not cover question'.",
        },
        summary: {
          type: Type.STRING,
          description:
            "Concise 1-2 sentence handoff summary so the customer does not have to repeat themselves.",
        },
      },
      required: ["reason", "summary"],
    },
  },
];
