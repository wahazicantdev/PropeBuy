import prisma from "../config/prismaClient.js";
import { cleanInt } from "../utils/format.helper.js";
import { logAdmin } from "../utils/adminLog.helper.js";
import {
  STAFF_TOPICS,
  TOPIC_LABEL,
  PERSON,
  MESSAGE_INCLUDE,
  storeLabel,
  preview,
  cleanBody,
  isUnreadForStaff,
  shapeMessage,
  pushMessage,
  pushConversationUpdate,
} from "../utils/message.helper.js";
import { notifySupportReply } from "../utils/notification.helper.js";

// ── PROPEBUY SUPPORT INBOX (12-07) ─────────────────────
// One shared inbox for super admins and moderators. Members see the team
// as "PropeBuy Support"; which staff member answered is kept here and in
// the activity log. A staff member claims a chat so two people do not
// answer the same one. Barangay verifiers have no access, the same as
// the Reports queue.
// Routes: /api/admin/support (routes/admin.routes.js)

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

// Member details staff need to help: role, contact, status, barangay
const MEMBER_FOR_STAFF = {
  ...PERSON,
  email: true,
  accountStatus: true,
  barangay: { select: { name: true } },
};

// Display name of the member for staff screens
const memberLabel = (member) => (member?.role === "SELLER" ? storeLabel(member) : member?.name || "Member");

// One row of the staff inbox
const shapeRow = (c) => ({
  id: c.id,
  topic: c.topic,
  topicLabel: TOPIC_LABEL[c.topic] || "Other",
  status: c.status,
  member: { id: c.member.id, name: memberLabel(c.member), realName: c.member.name, role: c.member.role },
  assignedTo: c.assignedTo ? { id: c.assignedTo.id, name: c.assignedTo.name } : null,
  lastMessageAt: c.lastMessageAt,
  lastMessageText: c.lastMessageText,
  lastFromStaff: c.lastSenderId !== c.memberId,
  unread: isUnreadForStaff(c),
  relatedConversationId: c.relatedConversationId,
});

// Load a support chat with its people, or null
const loadSupport = (id) =>
  prisma.conversation.findFirst({
    where: { id, type: "SUPPORT" },
    include: { member: { select: MEMBER_FOR_STAFF }, assignedTo: { select: { id: true, name: true } } },
  });

// ── INBOX ──────────────────────────────────────────────
// ?status=OPEN|RESOLVED|ALL (default OPEN), ?mine=1 for claimed by me
export const listSupport = async (req, res) => {
  const status = ["OPEN", "RESOLVED"].includes(req.query.status) ? req.query.status : req.query.status === "ALL" ? null : "OPEN";
  const where = { type: "SUPPORT", ...(status ? { status } : {}), ...(req.query.mine === "1" ? { assignedToId: req.user.id } : {}) };

  const [rows, grouped] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 300,
      include: { member: { select: PERSON }, assignedTo: { select: { id: true, name: true } } },
    }),
    prisma.conversation.groupBy({ by: ["status"], where: { type: "SUPPORT" }, _count: { _all: true } }),
  ]);

  const counts = { OPEN: 0, RESOLVED: 0 };
  grouped.forEach((g) => (counts[g.status] = g._count._all));
  res.status(200).json({ success: true, counts, data: rows.map(shapeRow) });
};

// ── UNREAD BADGE ───────────────────────────────────────
// Open chats where the member wrote after staff last looked
export const getSupportUnread = async (req, res) => {
  const rows = await prisma.conversation.findMany({
    where: { type: "SUPPORT", status: "OPEN" },
    select: { type: true, memberId: true, lastSenderId: true, lastMessageAt: true, staffReadAt: true },
  });
  res.status(200).json({ success: true, data: { total: rows.filter(isUnreadForStaff).length } });
};

// ── OPEN ONE ───────────────────────────────────────────
export const getSupport = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadSupport(id);
  if (!conversation) return bad(res, "Support chat not found", 404);

  const newest = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: MESSAGE_INCLUDE,
  });
  await prisma.conversation.update({ where: { id }, data: { staffReadAt: new Date() } });
  pushConversationUpdate(conversation);

  const m = conversation.member;
  res.status(200).json({
    success: true,
    data: {
      ...shapeRow(conversation),
      unread: false,
      memberDetails: {
        id: m.id,
        name: m.name,
        storeName: m.storeName,
        role: m.role,
        email: m.email,
        accountStatus: m.accountStatus,
        barangay: m.barangay?.name || null,
      },
      messages: newest.reverse().map((msg) => shapeMessage(msg, { forStaff: true })),
    },
  });
};

// Save a staff message: the chat moves up, the member gets an unread
// badge, a bell notice and the live message
const saveStaffMessage = async (conversation, staff, body, started = false) => {
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.message.create({ data: { conversationId: conversation.id, senderId: staff.id, body }, include: MESSAGE_INCLUDE }),
    prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: now,
        lastMessageText: preview(body),
        lastSenderId: staff.id,
        staffReadAt: now,
        // Whoever answers first owns the chat
        ...(conversation.assignedToId ? {} : { assignedToId: staff.id }),
      },
    }),
  ]);
  // Members get the team name; the live push is the member's version
  pushMessage(conversation, shapeMessage(message));
  notifySupportReply(conversation.memberId, conversation.member.role, conversation.id, started);
  return shapeMessage(message, { forStaff: true });
};

// ── REPLY ──────────────────────────────────────────────
// { body }
export const replySupport = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadSupport(id);
  if (!conversation) return bad(res, "Support chat not found", 404);
  if (conversation.status === "RESOLVED") return bad(res, "Reopen this chat before replying");
  const { body, error } = cleanBody(req.body.body);
  if (error) return bad(res, error);

  const message = await saveStaffMessage(conversation, req.user, body);
  logAdmin(req, "SUPPORT_REPLIED", "SUPPORT", id, `${memberLabel(conversation.member)}, ${TOPIC_LABEL[conversation.topic]}: ${preview(body)}`);
  res.status(201).json({ success: true, data: message });
};

// ── CLAIM, RESOLVE, REOPEN ─────────────────────────────
// { action: "CLAIM" | "RESOLVE" | "REOPEN" }
export const updateSupport = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await loadSupport(id);
  if (!conversation) return bad(res, "Support chat not found", 404);

  const action = String(req.body.action || "");
  const changes = {
    CLAIM: { assignedToId: req.user.id },
    RESOLVE: { status: "RESOLVED" },
    REOPEN: { status: "OPEN" },
  }[action];
  if (!changes) return bad(res, "Choose claim, resolve or reopen");
  if (action === "RESOLVE" && conversation.status === "RESOLVED") return bad(res, "This chat is already resolved");
  if (action === "REOPEN" && conversation.status === "OPEN") return bad(res, "This chat is already open");

  const updated = await prisma.conversation.update({ where: { id }, data: changes });
  pushConversationUpdate(updated);
  logAdmin(req, `SUPPORT_${action === "CLAIM" ? "CLAIMED" : action === "RESOLVE" ? "RESOLVED" : "REOPENED"}`, "SUPPORT", id, `${memberLabel(conversation.member)}, ${TOPIC_LABEL[conversation.topic]}`);
  res.status(200).json({ success: true, message: "Support chat updated", data: { id, status: updated.status, assignedToId: updated.assignedToId } });
};

// ── STAFF START A CHAT ─────────────────────────────────
// { email, topic, body } — e.g. "Your barangay certificate is blurry,
// please upload a clearer one". Buyers and sellers only, never staff.
export const startSupportAsStaff = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const topic = String(req.body.topic || "");
  if (!email) return bad(res, "Type the member's email");
  if (!STAFF_TOPICS.includes(topic)) return bad(res, "Choose what the message is about");
  const { body, error } = cleanBody(req.body.body);
  if (error) return bad(res, error);

  const member = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true, name: true, storeName: true } });
  if (!member || member.role === "ADMIN") return bad(res, "No buyer or seller has that email", 404);

  const created = await prisma.conversation.create({
    data: { type: "SUPPORT", memberId: member.id, topic, assignedToId: req.user.id },
  });
  const conversation = await loadSupport(created.id);
  await saveStaffMessage(conversation, req.user, body, true);
  logAdmin(req, "SUPPORT_STARTED", "SUPPORT", created.id, `${memberLabel(member)}, ${TOPIC_LABEL[topic]}: ${preview(body)}`);
  res.status(201).json({ success: true, message: "Message sent", data: { id: created.id } });
};

// ── READ A REPORTED CHAT ───────────────────────────────
// Staff may read a buyer-seller chat only after one side reported it
// (RA 10173: no reading private chats "just to check"). Every opening
// goes to the activity log, like opening an ID document.
export const viewReportedConversation = async (req, res) => {
  const id = cleanInt(req.params.id);
  const conversation = await prisma.conversation.findFirst({
    where: { id, type: "DIRECT" },
    include: {
      member: { select: { ...PERSON, email: true, accountStatus: true } },
      seller: { select: { ...PERSON, email: true, accountStatus: true } },
    },
  });
  if (!conversation) return bad(res, "Chat not found", 404);
  if (!conversation.reportedAt) return bad(res, "Staff can only read a chat after it was reported", 403);

  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: MESSAGE_INCLUDE,
  });

  logAdmin(req, "CONVERSATION_VIEWED", "CONVERSATION", id, `Reported chat: ${conversation.member.name} and ${storeLabel(conversation.seller)}`);

  res.status(200).json({
    success: true,
    data: {
      id,
      reportedAt: conversation.reportedAt,
      buyer: { id: conversation.member.id, name: conversation.member.name, email: conversation.member.email, accountStatus: conversation.member.accountStatus },
      seller: { id: conversation.seller.id, name: storeLabel(conversation.seller), realName: conversation.seller.name, email: conversation.seller.email, accountStatus: conversation.seller.accountStatus },
      messages: messages.map((m) => shapeMessage(m, { forStaff: true })),
    },
  });
};
