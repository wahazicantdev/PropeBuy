import api from "./axios.js";

// ── MESSAGES (12-07) ───────────────────────────────────
// Buyers and sellers: chats with each other (DIRECT) and with the
// PropeBuy Support team (SUPPORT). Staff calls are further down.

// Inbox list, type = "DIRECT" | "SUPPORT"
export const fetchConversations = async (type = "DIRECT") => {
  const res = await api.get("/messages/conversations", { params: { type } });
  return res.data;
};

// Unread chats: { direct, support, total }
export const fetchUnreadMessages = async () => {
  const res = await api.get("/messages/unread");
  return res.data;
};

// Start or reopen a chat with a store or buyer.
// Buyer: { sellerId } | { productId } | { orderId }. Seller: { orderId }.
// Returns { id, productId, orderId }.
export const startDirectChat = async (target) => {
  const res = await api.post("/messages/direct", target);
  return res.data;
};

// New support chat: { topic, body, orderId? }
export const startSupportChat = async (payload) => {
  const res = await api.post("/messages/support", payload);
  return res.data;
};

// One chat with its messages (also marks it read)
export const fetchConversation = async (id) => {
  const res = await api.get(`/messages/conversations/${id}`);
  return res.data;
};

// Send: { body, productId?, orderId? }
export const sendChatMessage = async (id, payload) => {
  const res = await api.post(`/messages/conversations/${id}/messages`, payload);
  return res.data;
};

// Mark read while the chat stays open
export const markChatRead = async (id) => {
  const res = await api.post(`/messages/conversations/${id}/read`);
  return res.data;
};

// Report a chat: { reason?, details }
export const reportChat = async (id, payload) => {
  const res = await api.post(`/messages/conversations/${id}/report`, payload);
  return res.data;
};

// ── STAFF: PROPEBUY SUPPORT INBOX ──────────────────────

// status = "OPEN" | "RESOLVED" | "ALL", mine = only chats I claimed
export const fetchSupportInbox = async (status = "OPEN", mine = false) => {
  const res = await api.get("/admin/support", { params: { status, ...(mine ? { mine: 1 } : {}) } });
  return res.data;
};

// Open chats waiting for staff: { total }
export const fetchSupportUnread = async () => {
  const res = await api.get("/admin/support/unread");
  return res.data;
};

export const fetchSupportChat = async (id) => {
  const res = await api.get(`/admin/support/${id}`);
  return res.data;
};

export const replySupportChat = async (id, body) => {
  const res = await api.post(`/admin/support/${id}/messages`, { body });
  return res.data;
};

// action = "CLAIM" | "RESOLVE" | "REOPEN"
export const updateSupportChat = async (id, action) => {
  const res = await api.patch(`/admin/support/${id}`, { action });
  return res.data;
};

// Staff start a chat with a member: { email, topic, body }
export const startSupportAsStaff = async (payload) => {
  const res = await api.post("/admin/support/start", payload);
  return res.data;
};

// A reported buyer-seller chat, read-only
export const fetchReportedChat = async (id) => {
  const res = await api.get(`/admin/conversations/${id}`);
  return res.data;
};
