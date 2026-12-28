export const BRAND_NAME = "Aura Skincare";
export const AGENT_NAME = "Aria";

export const POLICIES = {
  shipping:
    "Free shipping on orders of ₹499 and above. Below ₹499, shipping is ₹50. Delivery takes 3–5 business days.",
  returns:
    "Returns are accepted within 7 days of delivery, only for unopened, unused items in their original packaging.",
  damagedOrDefective:
    "Damaged or defective items must be reported within 48 hours of delivery, with photos, for a replacement. Always offer to connect the customer to a human specialist.",
  cancellation:
    "Cancellation is allowed only while the order is in Processing status. Once it is Shipped or Out for Delivery, it cannot be cancelled, though the customer may refuse it at the door.",
  cod: "Cash on Delivery (COD) is available for orders up to ₹2,500. Customers can pay via Cash or UPI at the door.",
  discounts:
    "Only mention a discount or promotional offer if the manager has explicitly added it in Custom instructions. Never invent offers.",
  skinAndHealth:
    "Never give medical or dermatological advice. Always politely suggest consulting a doctor or dermatologist.",
};

export const POLICY_TEXT_BLOCK = [
  `1. Shipping: ${POLICIES.shipping}`,
  `2. Returns: ${POLICIES.returns}`,
  `3. Damaged or defective items: ${POLICIES.damagedOrDefective}`,
  `4. Cancellation: ${POLICIES.cancellation}`,
  `5. Cash on Delivery (COD): ${POLICIES.cod}`,
  `6. Discounts: ${POLICIES.discounts}`,
  `7. Skin and health questions: ${POLICIES.skinAndHealth}`,
].join("\n");
