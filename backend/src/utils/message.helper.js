import { io } from "../index.js";
import prisma from "../config/prismaClient.js";

// ── MESSAGING HELPERS (12-07) ──────────────────────────
// Shared by the member side (controllers/message.controller.js) and the
// staff side (controllers/support.controller.js), so both sides agree on
// names, unread rules and live delivery.

// Longest message a user may send
export const MESSAGE_MAX = 1000;

// Support topics a member may pick. REPORTED_CHAT is created by the
// system when a seller reports a chat, so it is not in this list.
export const MEMBER_TOPICS = ["VERIFICATION", "ORDER_PROBLEM", "PAYOUT", "LISTING", "REPORT_APPEAL", "OTHER"];
// Topics staff may use when they start a chat
export const STAFF_TOPICS = [...MEMBER_TOPICS];

// Readable topic names for previews and notices
export const TOPIC_LABEL = {
  VERIFICATION: "Account verification",
  ORDER_PROBLEM: "Order or refund",
  PAYOUT: "Payout",
  LISTING: "Product or listing",
  REPORT_APPEAL: "Warning or removed product",
  REPORTED_CHAT: "Reported chat",
  OTHER: "Other",
};

// Name staff and members see for the support team. Staff names stay on
// the record (and in the activity log), never on the member's screen.
export const SUPPORT_NAME = "PropeBuy Support";

// Public name of a seller: the store name, never the real name (Yoy, 11-17)
export const storeLabel = (seller) => seller?.storeName || seller?.name || "Seller";

// Fields every chat query needs about the people in it
export const PERSON = { id: true, name: true, storeName: true, role: true, avatarUrl: true, adminLevel: true };

// Short text for list previews and notices
export const preview = (body) => {
  const text = String(body || "").replace(/\s+/g, " ").trim();
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

// Clean a message body. Returns { body } or { error }.
export const cleanBody = (raw) => {
  const body = String(raw ?? "").trim();
  if (!body) return { error: "Type a message first" };
  if (body.length > MESSAGE_MAX) return { error: `Keep messages under ${MESSAGE_MAX} characters` };
  return { body };
};

// Which side of a chat the user is on: "member", "seller" or null
export const sideOf = (conversation, userId) => {
  if (conversation.memberId === userId) return "member";
  if (conversation.type === "DIRECT" && conversation.sellerId === userId) return "seller";
  return null;
};

// When this side last opened the chat
const readAtOf = (conversation, side) =>
  side === "member" ? conversation.memberReadAt : side === "seller" ? conversation.sellerReadAt : conversation.staffReadAt;

// Unread for a member or seller: someone else spoke after they last looked
export const isUnreadFor = (conversation, userId) => {
  const side = sideOf(conversation, userId);
  if (!side || !conversation.lastSenderId || conversation.lastSenderId === userId) return false;
  const readAt = readAtOf(conversation, side);
  return !readAt || conversation.lastMessageAt > readAt;
};

// Unread for the support team: the member spoke after staff last looked
export const isUnreadForStaff = (conversation) => {
  if (conversation.type !== "SUPPORT" || conversation.lastSenderId !== conversation.memberId) return false;
  return !conversation.staffReadAt || conversation.lastMessageAt > conversation.staffReadAt;
};

// Ids of everyone on the support team: verified super admins and moderators
export const supportStaffIds = async () => {
  const staff = await prisma.user.findMany({
    where: { role: "ADMIN", accountStatus: "VERIFIED", adminLevel: { in: ["SUPER_ADMIN", "MODERATOR"] } },
    select: { id: true },
  });
  return staff.map((s) => s.id);
};

// ── LIVE DELIVERY ──────────────────────────────────────
// Sends a new message to every open page of the people in the chat,
// through the private user_{id} rooms the socket server already joins
// on login. Fire-and-forget: a failed push never fails the send, and the
// receiver still sees the message the next time the page loads.
export const pushMessage = async (conversation, message) => {
  try {
    const payload = { conversationId: conversation.id, type: conversation.type, message };
    // The sender's own other tabs, plus the other side of the chat
    const rooms = new Set([`user_${message.senderId}`, `user_${conversation.memberId}`]);
    if (conversation.type === "DIRECT" && conversation.sellerId) rooms.add(`user_${conversation.sellerId}`);
    // Support chats reach every staff member on the team
    if (conversation.type === "SUPPORT") (await supportStaffIds()).forEach((id) => rooms.add(`user_${id}`));
    rooms.forEach((room) => io.to(room).emit("message_new", payload));
  } catch (err) {
    console.error("Live message push failed:", err.message);
  }
};

// Tells everyone in the chat it changed (read, claimed, resolved), so
// open lists and badges refresh without a new message
export const pushConversationUpdate = async (conversation) => {
  try {
    const rooms = new Set([`user_${conversation.memberId}`]);
    if (conversation.sellerId) rooms.add(`user_${conversation.sellerId}`);
    if (conversation.type === "SUPPORT") (await supportStaffIds()).forEach((id) => rooms.add(`user_${id}`));
    rooms.forEach((room) => io.to(room).emit("conversation_update", { conversationId: conversation.id }));
  } catch (err) {
    console.error("Conversation update push failed:", err.message);
  }
};

// Shape one message for the screen. Staff appear as PropeBuy Support to
// members; staff screens also get the real staff name (staffName).
export const shapeMessage = (m, { forStaff = false } = {}) => ({
  id: m.id,
  conversationId: m.conversationId,
  senderId: m.senderId,
  body: m.body,
  createdAt: m.createdAt,
  fromStaff: m.sender?.role === "ADMIN",
  senderName:
    m.sender?.role === "ADMIN"
      ? SUPPORT_NAME
      : m.sender?.role === "SELLER"
        ? storeLabel(m.sender)
        : m.sender?.name || "Buyer",
  staffName: forStaff && m.sender?.role === "ADMIN" ? m.sender.name : undefined,
  product: m.product ? { id: m.product.id, name: m.product.name, imageUrl: m.product.imageUrl, price: m.product.price } : null,
  order: m.order ? { id: m.order.id, status: m.order.status, totalAmount: m.order.totalAmount } : null,
});

// What to load with each message
export const MESSAGE_INCLUDE = {
  sender: { select: PERSON },
  product: { select: { id: true, name: true, imageUrl: true, price: true } },
  order: { select: { id: true, status: true, totalAmount: true } },
};
