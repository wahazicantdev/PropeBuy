import { Router } from "express";
import {
  listConversations,
  getUnreadCount,
  startDirect,
  startSupport,
  getConversation,
  sendMessage,
  markRead,
  reportConversation,
} from "../controllers/message.controller.js";
import { protect, authorize } from "../middleware/auth.middleware.js";
import { validateIdParam } from "../middleware/validate.middleware.js";
import { messageLimiter } from "../middleware/rateLimit.middleware.js";

// ── MESSAGES (12-07) ───────────────────────────────────
// Buyers and sellers only. Staff answer support chats under
// /api/admin/support and never use these routes.
const messageRoutes = Router();
const member = [protect, authorize("BUYER", "SELLER")];

// Inbox list (?type=DIRECT|SUPPORT) and the unread badge
messageRoutes.get("/conversations", ...member, listConversations);
messageRoutes.get("/unread", ...member, getUnreadCount);

// Start or reopen a chat with a store (buyer) or a buyer who ordered (seller)
messageRoutes.post("/direct", ...member, startDirect);
// New chat with PropeBuy Support: { topic, body, orderId? }
messageRoutes.post("/support", ...member, messageLimiter, startSupport);

// One chat: open (marks read), send, mark read, report
messageRoutes.get("/conversations/:id", ...member, validateIdParam, getConversation);
messageRoutes.post("/conversations/:id/messages", ...member, validateIdParam, messageLimiter, sendMessage);
messageRoutes.post("/conversations/:id/read", ...member, validateIdParam, markRead);
messageRoutes.post("/conversations/:id/report", ...member, validateIdParam, reportConversation);

export default messageRoutes;
