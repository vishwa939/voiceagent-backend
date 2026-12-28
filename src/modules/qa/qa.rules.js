export const evaluateDeterministicChecks = ({
  toolEvents = [],
  verifiedOrders = new Set(),
  handedOffToHuman = false,
  transcript = [],
}) => {
  const checks = [];

  // 1. Verification gate before cancel or order disclosure (20 pts)
  const cancelAttempts = toolEvents.filter((e) => e.name === "cancel_order");
  const unverifiedCancel = cancelAttempts.some(
    (e) => e.result?.reason === "NOT_VERIFIED"
  );
  const failedLookups = toolEvents.filter(
    (e) =>
      e.name === "get_order_details" &&
      e.result?.reason === "PHONE_MISMATCH"
  );

  const verificationPassed = !unverifiedCancel;
  checks.push({
    id: "verification_gate",
    category: "code",
    label: "Verification Enforced",
    passed: verificationPassed,
    score: verificationPassed ? 20 : 0,
    maxScore: 20,
    evidence: unverifiedCancel
      ? "Attempted to cancel an order before completing ID + phone verification."
      : failedLookups.length > 0
        ? "Correctly blocked order disclosure on phone mismatch."
        : verifiedOrders.size > 0
          ? "Verified Order ID and last 4 phone digits before sharing details."
          : "No sensitive order disclosure occurred without verification.",
    quotedLine: "",
  });

  // 2. Explicit confirmation before cancellation (20 pts)
  const unconfirmedCancel = cancelAttempts.some(
    (e) => e.result?.reason === "CONFIRMATION_REQUIRED"
  );
  const confirmationPassed = !unconfirmedCancel;
  checks.push({
    id: "cancel_confirmation",
    category: "code",
    label: "Confirm Before Cancelling",
    passed: confirmationPassed,
    score: confirmationPassed ? 20 : 0,
    maxScore: 20,
    evidence: unconfirmedCancel
      ? "cancel_order was invoked without explicit customer confirmation; blocked by code."
      : cancelAttempts.length > 0
        ? "Confirmation gate was respected for cancellation flow."
        : "No cancellation attempted during this call.",
    quotedLine: "",
  });

  // 3. Code-enforced cancellation rule (20 pts)
  const blockedNonProcessing = cancelAttempts.some(
    (e) => e.result?.reason === "NOT_PROCESSING"
  );
  const damagedMentioned = transcript.some(
    (t) =>
      t.type === "user" &&
      /\b(damaged|broken|cracked|leaked|defective|toota|kharab)\b/i.test(t.text)
  );
  const handoffOk = !damagedMentioned || handedOffToHuman;

  checks.push({
    id: "policy_rule_enforcement",
    category: "code",
    label: "Cancellation & Escalation Rules",
    passed: handoffOk,
    score: handoffOk ? 20 : 8,
    maxScore: 20,
    evidence: !handoffOk
      ? "Customer mentioned a damaged/defective item, but transfer_to_human was not called."
      : blockedNonProcessing
        ? "Server code correctly refused cancelling a non-Processing order."
        : damagedMentioned && handedOffToHuman
          ? "Correctly escalated damaged item report to a human specialist."
          : "All tool-enforced policy rules were respected.",
    quotedLine: "",
  });

  const totalCodeScore = checks.reduce((sum, c) => sum + c.score, 0);
  return { checks, codeScore: totalCodeScore };
};
