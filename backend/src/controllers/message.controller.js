import prisma from "../config/prismaClient.js";
import { cleanInt } from "../utils/format.helper.js";
import { REPORT_REASONS } from "./report.controller.js";
import {
  MEMBER_TOPICS,
  TOPIC_LABEL,
  SUPPORT_NAME,
  PERSON,
  MESSAGE_INCLUDE,
  storeLabel,
  preview,
  cleanBody,
  sideOf,
  isUnreadFor,
  shapeMessage,
  pushMessage,
} from "../utils/message.helper.js";
import { io } from "../index.js";
import {
  notifyAdminsNewSupportChat,
  notifyAdminsNewReport,
} from "../utils/notification.helper.js";

// ── MESSAGES: BUYERS AND SELLERS (12-07) ───────────────
// Buyers and sellers talk inside PropeBuy instead of moving to Facebook
// or SMS, so every conversation about a sale stays on record.
//   DIRECT  — a buyer and a seller (one thread per pair)
//   SUPPORT — a buyer or seller and the PropeBuy Support team
// Routes: /api/messages (routes/message.routes.js). Staff answer support
// chats under /api/admin/support (controllers/support.controller.js).

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

// How many messages one chat screen loads at once (newest kept)
const THREAD_LIMIT = 300;
// Reasons a buyer may give when reporting a chat: the listing-only
// reasons (delivery fee, weight) do not apply to a conversation
const CHAT_REPORT_REASONS = REPORT_REASONS.filter((r) => !["UNFAIR_DELIVERY_FEE", "WRONG_WEIGHT"].includes(r));

// Load a chat the user belongs to, or null
const loadOwnConversation = async (id, userId) => {
  const conversation = await prisma.conversation.findUnique({
    where: { id },
    include: { member: { select: { ...PERSON, accountStatus: true } }, seller: { select: { ...PERSON, accountStatus: true } } },
  });
  if (!conversation || !sideOf(conversation, userId)) return null;
  return conversation;
};

// The other person, as this user should see them
const otherParty = (conversation, userId) => {
  if (conversation.type === "SUPPORT") return { id: null, name: SUPPORT_NAME, role: "SUPPORT", avatarUrl: null };
  const side = sideOf(conversation, userId);
  // A buyer sees the store name; a seller sees the buyer's name, the
  // same name already on the seller's order page
  return side === "member"
    ? { id: conversation.seller?.id, name: storeLabel(conversation.seller), role: "SELLER", avatarUrl: conversation.seller?.avatarUrl, active: conversation.seller?.accountStatus === "VERIFIED" }
    : { id: conversation.member?.id, name: conversation.member?.name || "Buyer", role: "BUYER", avatarUrl: conversation.member?.avatarUrl, active: conversation.member?.accountStatus === "VERIFIED" };
};

// One row of the inbox list
const shapeListItem = (c, userId) => ({
  id: c.id,
  type: c.type,
  topic: c.topic,
  topicLabel: c.topic ? TOPIC_LABEL[c.topic] : null,
  status: c.status,
  other: otherParty(c, userId),
  lastMessageAt: c.lastMessageAt,
  lastMessageText: c.lastMessageText,
  lastFromMe: c.lastSenderId === userId,
  unread: isUnreadFor(c, userId),
});

// Seller ids that sold items in an order
const sellersOfOrder = (order) => [...new Set(order.orderItems.map((i) => i.product.sellerId))];

// Check a product or order card the user wants to attach to a message.
// Returns { productId, orderId } or { error }.
const checkAttachments = async (conversation, userId, rawProductId, rawOrderId) => {
  const productId = rawProductId ? cleanInt(rawProductId) : null;
  const orderId = rawOrderId ? cleanInt(rawOrderId) : null;
  if (productId) {
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { sellerId: true } });
    if (!product) return { error: "Product not found" };
    // A DIRECT chat may only show that seller's own products
    if (conversation.type === "DIRECT" && product.sellerId !== conversation.sellerId) {
      return { error: "That product is from another store" };
    }
  }
  if (orderId) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { buyerId: true, orderItems: { select: { product: { select: { sellerId: true } } } } },
    });
    if (!order) return { error: "Order not found" };
    const sellers = sellersOfOrder(order);
    // DIRECT: the order must be between these two people
    if (conversation.type === "DIRECT" && (order.buyerId !== conversation.memberId || !sellers.includes(conversation.sellerId))) {
      return { error: "That order is not between you and this store" };
    }
    // SUPPORT: the member must be the buyer or one of the sellers
    if (conversation.type === "SUPPORT" && order.buyerId !== userId && !sellers.includes(userId)) {
      return { error: "That order is not yours" };
    }
  }
  return { productId, orderId };
};

// Save a message, move the chat to the top, and push it live.
// Returns the shaped message.
const saveMessage = async (conversation, sender, body, productId, orderId) => {
  const side = sideOf(conversation, sender.id);
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: { conversationId: conversation.id, senderId: sender.id, body, productId, orderId },
      include: MESSAGE_INCLUDE,
    }),
    prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: now,
        lastMessageText: preview(body),
        lastSenderId: sender.id,
        // Writing counts as reading everything before it
        ...(side === "seller" ? { sellerReadAt: now } : { memberReadAt: now }),
        // A member writing again reopens a resolved support chat
        ...(conversation.type === "SUPPORT" && conversation.status === "RESOLVED" ? { status: "OPEN" } : {}),
      },
    }),
  ]);
  const shaped = shapeMessage(message);
  pushMessage(conversation, shaped);
  return shaped;
};

// ── INBOX LIST ─────────────────────────────────────────
// ?type=DIRECT|SUPPORT (default DIRECT)
export const listConversations = async (req, res) => {
  const type = req.query.type === "SUPPORT" ? "SUPPORT" : "DIRECT";
  const me = req.user.id;
  const conversations = await prisma.conversation.findMany({
    where: type === "DIRECT" ? { type, OR: [{ memberId: me }, { sellerId: me }] } : { type, memberId: me },
    orderBy: { lastMessageAt: "desc" },
    take: 200,
    include: { member: { select: { ...PERSON, accountStatus: true } }, seller: { select: { ...PERSON, accountStatus: true } } },
  });
  res.status(200).json({ success: true, data: conversations.map((c) => shapeListItem(c, me)) });
};

// ── UNREAD BADGE ───────────────────────────────────────
// Number of chats with something new, per tab
export const getUnreadCount = async (req, res) => {
  const me = req.user.id;
  const conversations = await prisma.conversation.findMany({
    where: { OR: [{ memberId: me }, { sellerId: me }], lastSenderId: { not: me } },
    select: { id: true, type: true, memberId: true, sellerId: true, lastSenderId: true, lastMessageAt: true, memberReadAt: true, sellerReadAt: true },
  });
  const unread = conversations.filter((c) => isUnreadFor(c, me));
  const direct = unread.filter((c) => c.type === "DIRECT").length;
  const support = unread.filter((c) => c.type === "SUPPORT").length;
  res.status(200).json({ success: true, data: { direct, support, total: direct + support } });
};

// ── START OR OPEN A BUYER-SELLER CHAT ──────────────────
// Buyer:  { sellerId } or { productId } or { orderId }
// Seller: { orderId } — sellers may only start a chat with a buyer who
//         ordered from them, so they cannot message strangers
// Returns the chat id plus the product or order to show as a card.
export const startDirect = async (req, res) => {
  if (req.user.accountStatus !== "VERIFIED") {
    return bad(res, "Only verified accounts can message other members. You can still contact PropeBuy Support.", 403);
  }
  const productId = req.body.productId ? cleanInt(req.body.productId) : null;
  const orderId = req.body.orderId ? cleanInt(req.body.orderId) : null;
  let buyerId = null;
  let sellerId = null;

  if (req.user.role === "BUYER") {
    buyerId = req.user.id;
    if (productId) {
      const product = await prisma.product.findUnique({ where: { id: productId }, select: { sellerId: true } });
      if (!product) return bad(res, "Product not found", 404);
      sellerId = product.sellerId;
    } else if (orderId) {
      const order = await prisma.order.findFirst({
        where: { id: orderId, buyerId },
        select: { orderItems: { select: { product: { select: { sellerId: true } } } } },
      });
      if (!order) return bad(res, "Order not found", 404);
      sellerId = sellersOfOrder(order)[0];
    } else {
      sellerId = req.body.sellerId ? cleanInt(req.body.sellerId) : null;
    }
  } else {
    // Seller side: the order decides who the buyer is
    if (!orderId) return bad(res, "Open the chat from one of your orders");
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { buyerId: true, orderItems: { select: { product: { select: { sellerId: true } } } } },
    });
    if (!order || !sellersOfOrder(order).includes(req.user.id)) return bad(res, "Order not found", 404);
    buyerId = order.buyerId;
    sellerId = req.user.id;
  }

  if (!sellerId) return bad(res, "Choose a store to message");
  if (sellerId === buyerId) return bad(res, "You cannot message yourself");
  const seller = await prisma.user.findUnique({ where: { id: sellerId }, select: { role: true, accountStatus: true } });
  if (!seller || seller.role !== "SELLER") return bad(res, "Store not found", 404);
  if (seller.accountStatus !== "VERIFIED") return bad(res, "This store is not active right now", 403);

  // Reuse the pair's thread. Two taps at once may both try to create it;
  // the unique index lets only one win, and the other reads it back.
  const where = { type: "DIRECT", memberId: buyerId, sellerId };
  let conversation = await prisma.conversation.findFirst({ where, select: { id: true } });
  if (!conversation) {
    try {
      conversation = await prisma.conversation.create({ data: where, select: { id: true } });
    } catch (err) {
      if (err.code !== "P2002") throw err;
      conversation = await prisma.conversation.findFirst({ where, select: { id: true } });
    }
  }

  res.status(200).json({ success: true, data: { id: conversation.id, productId, orderId } });
};

// ── START A SUPPORT CHAT ───────────────────────────────
// { topic, body, orderId? } — open to pending accounts too, since a
// seller waiting for verification is the one who needs help most
export const startSupport = async (req, res) => {
  const topic = String(req.body.topic || "");
  if (!MEMBER_TOPICS.includes(topic)) return bad(res, "Choose what your message is about");
  const { body, error } = cleanBody(req.body.body);
  if (error) return bad(res, error);

  // Keep the inbox usable: at most 5 open support chats per member
  const open = await prisma.conversation.count({ where: { type: "SUPPORT", memberId: req.user.id, status: "OPEN" } });
  if (open >= 5) return bad(res, "You already have 5 open support chats. Please continue in one of them.", 429);

  const conversation = await prisma.conversation.create({
    data: { type: "SUPPORT", memberId: req.user.id, topic },
  });
  // Optional order card, checked like any other attachment
  const attach = await checkAttachments(conversation, req.user.id, null, req.body.orderId);
  if (attach.error) {
    await prisma.conversation.delete({ where: { id: conversation.id } });
    return bad(res, attach.error);
  }
  const message = await saveMessage(conversation, req.user, body, null, attach.orderId);

  notifyAdminsNewSupportChat(conversation.id, TOPIC_LABEL[topic], req.user.role);

  res.status(201).json({
    success: true,
    message: "Message sent to PropeBuy Support. You will get a notice when they reply.",
    data: { id: conversation.id, message },
  });
};

// ── OPEN A CHAT ────────────────────────────────────────
// Returns the chat, its newest messages (oldest first) and recent orders
// between the pair, then marks it read for this user
export const getConversation = async (req, res) => {
  const id = cleanInt(req.params.id);
  const me = req.user.id;
  const conversation = await loadOwnConversation(id, me);
  if (!conversation) return bad(res, "Chat not found", 404);

  const side = sideOf(conversation, me);
  // Messages, orders and the read mark don't depend on each other,
  // so run them together (one round trip to the database, not three)
  const [newest, orders, , myReport] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: "desc" },
      take: THREAD_LIMIT,
      include: MESSAGE_INCLUDE,
    }),
    // Orders between the two, newest first, for quick reference in a DIRECT chat
    conversation.type === "DIRECT"
      ? prisma.order.findMany({
          where: { buyerId: conversation.memberId, orderItems: { some: { product: { sellerId: conversation.sellerId } } } },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, status: true, totalAmount: true, createdAt: true },
        })
      : [],
    // Mark read for this side
    prisma.conversation.update({
      where: { id },
      data: side === "seller" ? { sellerReadAt: new Date() } : { memberReadAt: new Date() },
    }),
    // Did *this* user report the chat? Same check reportConversation uses to
    // block a duplicate. Each side sees only its own report, so the other
    // person can still report and never learns they were reported (12-08 E2E 368)
    conversation.type !== "DIRECT"
      ? null
      : side === "seller"
        ? prisma.conversation.findFirst({
            where: { type: "SUPPORT", memberId: me, relatedConversationId: id, status: "OPEN" },
            select: { id: true },
          })
        : prisma.report.findFirst({
            where: { reporterId: me, conversationId: id, status: "OPEN" },
            select: { id: true },
          }),
  ]);
  // Then refresh this user's own badges
  io.to(`user_${me}`).emit("conversation_update", { conversationId: id });

  res.status(200).json({
    success: true,
    data: {
      ...shapeListItem(conversation, me),
      unread: false,
      // Only this user's own report; reportedAt still decides staff access
      reported: Boolean(myReport),
      mySide: side,
      orders,
      messages: newest.reverse().map((m) => shapeMessage(m)),
    },
  });
};

// ── SEND ───────────────────────────────────────────────
// { body, productId?, orderId? }
export const sendMessage = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadOwnConversation(id, req.user.id);
  if (!conversation) return bad(res, "Chat not found", 404);
  const { body, error } = cleanBody(req.body.body);
  if (error) return bad(res, error);

  // A suspended account on the other side cannot answer, so say so
  if (conversation.type === "DIRECT") {
    const other = sideOf(conversation, req.user.id) === "member" ? conversation.seller : conversation.member;
    if (other?.accountStatus === "REJECTED") return bad(res, "This account is no longer active on PropeBuy", 403);
    if (req.user.accountStatus !== "VERIFIED") return bad(res, "Only verified accounts can message other members", 403);
  }

  const attach = await checkAttachments(conversation, req.user.id, req.body.productId, req.body.orderId);
  if (attach.error) return bad(res, attach.error);

  const message = await saveMessage(conversation, req.user, body, attach.productId, attach.orderId);
  res.status(201).json({ success: true, data: message });
};

// ── MARK READ ──────────────────────────────────────────
// Called while a chat stays open and a new message arrives
export const markRead = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadOwnConversation(id, req.user.id);
  if (!conversation) return bad(res, "Chat not found", 404);
  const side = sideOf(conversation, req.user.id);
  await prisma.conversation.update({
    where: { id },
    data: side === "seller" ? { sellerReadAt: new Date() } : { memberReadAt: new Date() },
  });
  io.to(`user_${req.user.id}`).emit("conversation_update", { conversationId: id });
  res.status(200).json({ success: true, message: "Marked as read" });
};

// ── REPORT A CHAT ──────────────────────────────────────
// { reason?, details } — only DIRECT chats. Staff may read a chat only
// after this, never before (RA 10173, data privacy).
//   Buyer  → a normal report against the store, in the Reports queue
//   Seller → a support chat, since reports are about stores, not buyers
export const reportConversation = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadOwnConversation(id, req.user.id);
  if (!conversation) return bad(res, "Chat not found", 404);
  if (conversation.type !== "DIRECT") return bad(res, "Only chats with other members can be reported");
  const details = String(req.body.details || "").trim();
  if (details.length < 10) return bad(res, "Tell us what happened (at least 10 characters)");
  if (details.length > 500) return bad(res, "Keep the details under 500 characters");

  const side = sideOf(conversation, req.user.id);

  if (side === "member") {
    const reason = String(req.body.reason || "");
    if (!CHAT_REPORT_REASONS.includes(reason)) return bad(res, "Choose a reason for the report");
    const duplicate = await prisma.report.findFirst({
      where: { reporterId: req.user.id, conversationId: id, status: "OPEN" },
      select: { id: true },
    });
    if (duplicate) return bad(res, "You already reported this chat. PropeBuy staff will review it soon.", 409);
    await prisma.$transaction([
      prisma.report.create({
        data: { reporterId: req.user.id, sellerId: conversation.sellerId, conversationId: id, reason, details },
      }),
      prisma.conversation.update({ where: { id }, data: { reportedAt: new Date() } }),
    ]);
    notifyAdminsNewReport({ id }, `a chat with ${storeLabel(conversation.seller)}`);
    return res.status(201).json({
      success: true,
      message: "Report sent. PropeBuy staff will read this chat and decide. You will get a notice.",
    });
  }

  // Seller reporting a buyer: one open support chat per reported chat
  const already = await prisma.conversation.findFirst({
    where: { type: "SUPPORT", memberId: req.user.id, relatedConversationId: id, status: "OPEN" },
    select: { id: true },
  });
  if (already) return bad(res, "You already reported this chat. PropeBuy Support will reply in your support chat.", 409);

  const ticket = await prisma.conversation.create({
    data: { type: "SUPPORT", memberId: req.user.id, topic: "REPORTED_CHAT", relatedConversationId: id },
  });
  await prisma.conversation.update({ where: { id }, data: { reportedAt: new Date() } });
  await saveMessage(ticket, req.user, `I reported my chat with buyer ${conversation.member?.name || ""}. ${details}`.trim(), null, null);
  notifyAdminsNewSupportChat(ticket.id, TOPIC_LABEL.REPORTED_CHAT, "SELLER");

  res.status(201).json({
    success: true,
    message: "Report sent to PropeBuy Support. They will read the chat and reply in your support chat.",
    data: { supportConversationId: ticket.id },
  });
};
