// ── MESSAGING LABELS (12-07) ───────────────────────────
// Same keys as the backend's SupportTopic enum

// Topics a member may pick when contacting PropeBuy Support. "who"
// limits a topic to buyers or sellers; no "who" means everyone.
export const SUPPORT_TOPICS = [
  { key: "VERIFICATION", label: "Account verification" },
  { key: "ORDER_PROBLEM", label: "An order, refund or a seller not answering" },
  { key: "PAYOUT", label: "My payouts", who: "SELLER" },
  { key: "LISTING", label: "A product or listing" },
  { key: "REPORT_APPEAL", label: "A warning or removed product", who: "SELLER" },
  { key: "OTHER", label: "Something else" },
];

// Short topic names for lists
export const TOPIC_LABEL = {
  VERIFICATION: "Account verification",
  ORDER_PROBLEM: "Order or refund",
  PAYOUT: "Payout",
  LISTING: "Product or listing",
  REPORT_APPEAL: "Warning or removed product",
  REPORTED_CHAT: "Reported chat",
  OTHER: "Other",
};

// Topics for the role, in menu order
export const topicsFor = (role) => SUPPORT_TOPICS.filter((t) => !t.who || t.who === role);

// "5 min ago" style time for inbox rows
export const ago = (iso) => {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
};

// Safety line under every buyer-seller chat (scams usually start by
// moving the payment outside the platform)
export const CHAT_SAFETY =
  "Keep payments inside PropeBuy. Never send GCash outside the checkout, and report anyone who asks you to.";
