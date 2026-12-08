import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import Icon from "../../components/Icon.jsx";
import Spinner from "../../components/Spinner.jsx";
import ChatThread from "../../components/chat/ChatThread.jsx";
import SupportStartModal from "../../components/chat/SupportStartModal.jsx";
import ChatReportModal from "../../components/chat/ChatReportModal.jsx";
import { useAuthStore } from "../../stores/auth.store.js";
import { useChatEvents, useChatTick } from "../../hooks/useSocket.js";
import { useMessageUnread } from "../../hooks/useUnread.js";
import { fetchConversations, fetchConversation, sendChatMessage, markChatRead } from "../../api/message.api.js";
import { SUPPORT_TOPICS, TOPIC_LABEL, ago, CHAT_SAFETY } from "../../utils/messages.js";

// Order status in plain words, for the order chips
const ORDER_STATUS = { RESERVED: "Reserved", PROCESSING: "Processing", FULFILLED: "Fulfilled", CANCELLED: "Cancelled" };

// Round avatar: photo when there is one, otherwise an icon for the role
const Avatar = ({ person, size = "w-10 h-10" }) => (
  <span className={`${size} rounded-full bg-surface shrink-0 overflow-hidden flex items-center justify-center text-black/60`}>
    {person?.avatarUrl ? (
      <img src={person.avatarUrl} alt="" className="w-full h-full object-cover" />
    ) : (
      <Icon name={person?.role === "SUPPORT" ? "support_agent" : person?.role === "SELLER" ? "storefront" : "person"} size={20} />
    )}
  </span>
);

// Small count bubble for the tabs
const Count = ({ n }) =>
  n > 0 ? (
    <span className="ml-1.5 min-w-5 h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold inline-flex items-center justify-center">{n}</span>
  ) : null;

// ── MESSAGES (12-07) ───────────────────────────────────
// Buyers (/messages) and sellers (/seller/messages) share this page.
//   Chats   — buyer and seller talk about a product or an order
//   Support — the member and the PropeBuy Support team
// Desktop shows the list and the open chat side by side; a phone shows
// one at a time. New messages arrive live through the socket.
// base — "/messages" for buyers, "/seller/messages" for sellers
const Messages = ({ base }) => {
  const { id } = useParams();
  const activeId = id ? Number(id) : null;
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isSeller = user?.role === "SELLER";

  // ?support=TOPIC opens the support form (from Earnings, an order, etc.)
  const presetTopic = SUPPORT_TOPICS.some((t) => t.key === params.get("support")) ? params.get("support") : "";
  const presetOrder = params.get("order") ? Number(params.get("order")) : null;

  const [tab, setTab] = useState(params.get("support") || params.get("tab") === "support" ? "SUPPORT" : "DIRECT");
  const [list, setList] = useState(null);
  const [thread, setThread] = useState(null);
  const [supportOpen, setSupportOpen] = useState(Boolean(params.get("support")));
  const [reportOpen, setReportOpen] = useState(false);
  // Product or order the next message carries, passed in by "Message seller"
  const [attach, setAttach] = useState(location.state?.attach || null);
  const [attachFor, setAttachFor] = useState(location.key);
  // A new navigation brings its own attachment (or none)
  if (attachFor !== location.key) {
    setAttachFor(location.key);
    setAttach(location.state?.attach || null);
  }

  const chatTick = useChatTick();
  const unread = useMessageUnread();

  // Inbox list for the open tab, refreshed on every chat event
  useEffect(() => {
    let active = true;
    fetchConversations(tab)
      .then((res) => active && setList(res.data || []))
      .catch(() => active && setList([]));
    return () => {
      active = false;
    };
  }, [tab, chatTick]);

  // Open chat. Its tab follows the chat type, so a link from a notice lands right.
  useEffect(() => {
    if (!activeId) return undefined;
    let active = true;
    fetchConversation(activeId)
      .then((res) => {
        if (!active) return;
        setThread(res.data);
        setTab(res.data.type);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(err.response?.data?.message || "Could not open this chat");
        navigate(base, { replace: true });
      });
    return () => {
      active = false;
    };
  }, [activeId, base, navigate]);

  // Live: append new messages to the open chat and mark it read
  useChatEvents(({ type, conversationId, message }) => {
    if (type !== "message_new" || conversationId !== activeId || !message) return;
    setThread((t) => (t && !t.messages.some((m) => m.id === message.id) ? { ...t, messages: [...t.messages, message] } : t));
    if (message.senderId !== user?.id) markChatRead(activeId).catch(() => {});
  });

  // Status changes (e.g. staff resolved it) come with the list refresh
  const listItem = list?.find((c) => c.id === activeId);
  const shown = thread && thread.id === activeId ? { ...thread, status: listItem?.status || thread.status } : null;

  // Send one message with the attachment, if any
  const send = async (body) => {
    try {
      const payload = { body };
      if (attach?.kind === "product") payload.productId = attach.id;
      if (attach?.kind === "order") payload.orderId = attach.id;
      const res = await sendChatMessage(activeId, payload);
      setThread((t) => (t.messages.some((m) => m.id === res.data.id) ? t : { ...t, messages: [...t.messages, res.data] }));
      setAttach(null);
      // Drop the attachment from browser history too, so a refresh
      // doesn't attach the same product again
      if (location.state?.attach) navigate(`${base}/${activeId}`, { replace: true, state: null });
    } catch (err) {
      toast.error(err.response?.data?.message || "Message not sent");
      throw err;
    }
  };

  // Close the support form and drop ?support from the URL
  const closeSupport = () => {
    setSupportOpen(false);
    if (params.get("support")) {
      params.delete("support");
      params.delete("order");
      setParams(params, { replace: true });
    }
  };

  // Where order chips and cards go for this viewer
  const orderLink = (orderId) => (isSeller ? `/seller/orders/${orderId}` : `/orders/${orderId}`);

  // Can this chat take a new message right now?
  const blocked = shown?.type === "DIRECT" && (shown.other?.active === false || user?.accountStatus !== "VERIFIED");

  // ── List pane ──
  const listPane = (
    <div className={`${activeId ? "hidden md:flex" : "flex"} flex-col min-h-0 min-w-0 border-r border-black/10`}>
      {/* Tabs */}
      <div className="flex gap-2 p-3 border-b border-black/10">
        {[
          { key: "DIRECT", label: "Chats", n: unread.direct },
          { key: "SUPPORT", label: "Support", n: unread.support },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key);
              setList(null);
            }}
            className={`flex-1 font-body text-sm font-medium rounded-full px-3 py-2 inline-flex items-center justify-center ${
              tab === t.key ? "bg-primary text-white" : "bg-surface text-black/70 hover:bg-black/10"
            }`}
          >
            {t.label}
            <Count n={t.n} />
          </button>
        ))}
      </div>
      {tab === "SUPPORT" && (
        <button
          onClick={() => setSupportOpen(true)}
          className="mx-3 mt-3 btn-outline rounded-full py-2.5 font-body text-sm font-medium flex items-center justify-center gap-2"
        >
          <Icon name="support_agent" size={18} /> Contact PropeBuy Support
        </button>
      )}
      {/* Rows */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2">
        {!list ? (
          <div className="py-10 flex items-center justify-center gap-2 font-body text-sm text-passive">
            <Spinner /> Loading...
          </div>
        ) : list.length === 0 ? (
          <p className="px-4 py-10 text-center font-body text-sm text-passive">
            {tab === "SUPPORT"
              ? "No support chats yet. Ask us anything about your account, orders or payouts."
              : isSeller
                ? "No chats yet. Buyers' questions about your products appear here."
                : "No chats yet. Tap \"Message seller\" on any product or store to ask a question."}
          </p>
        ) : (
          list.map((c) => (
            <Link
              key={c.id}
              to={`${base}/${c.id}`}
              className={`flex items-center gap-3 rounded-xl p-2.5 ${c.id === activeId ? "bg-surface" : "hover:bg-surface/60"}`}
            >
              <Avatar person={c.other} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`font-body text-sm truncate ${c.unread ? "font-bold text-black" : "font-semibold text-black/85"}`}>
                    {c.type === "SUPPORT" ? c.topicLabel : c.other.name}
                  </span>
                  <span className="ml-auto font-body text-[11px] text-black/45 shrink-0">{ago(c.lastMessageAt)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={`font-body text-xs truncate ${c.unread ? "text-black" : "text-black/55"}`}>
                    {c.lastFromMe ? "You: " : ""}
                    {c.lastMessageText || "No messages yet"}
                  </span>
                  {c.type === "SUPPORT" && c.status === "RESOLVED" && (
                    <span className="ml-auto shrink-0 font-body text-[10px] font-bold rounded-full px-2 py-0.5 bg-success/10 text-success">Resolved</span>
                  )}
                  {c.unread && <span className="ml-auto w-2.5 h-2.5 rounded-full bg-danger shrink-0" aria-label="Unread" />}
                </span>
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  );

  // ── Chat pane ──
  const chatPane = (
    <div className={`${activeId ? "flex" : "hidden md:flex"} flex-col min-h-0 min-w-0`}>
      {!activeId ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
          <span className="w-14 h-14 rounded-full bg-surface flex items-center justify-center text-black/50">
            <Icon name="chat" size={28} />
          </span>
          <p className="heading-body text-base mt-3">Pick a chat</p>
          <p className="font-body text-sm text-passive mt-1 max-w-xs">Your conversations with {isSeller ? "buyers" : "stores"} and PropeBuy Support stay here, on record.</p>
        </div>
      ) : !shown ? (
        <div className="flex-1 flex items-center justify-center gap-2 font-body text-sm text-passive">
          <Spinner /> Opening chat...
        </div>
      ) : (
        <>
          {/* Header: who, and what you can do */}
          <div className="flex items-center gap-3 px-3 md:px-5 py-3 border-b border-black/10">
            <button onClick={() => navigate(base)} className="md:hidden p-1 -ml-1" aria-label="Back to chats">
              <Icon name="arrow_back" />
            </button>
            <Avatar person={shown.other} />
            <div className="min-w-0 flex-1">
              <p className="font-body text-sm font-bold text-black truncate">{shown.other.name}</p>
              <p className="font-body text-xs text-black/55 truncate">
                {shown.type === "SUPPORT"
                  ? `${shown.topicLabel || TOPIC_LABEL.OTHER} · ${shown.status === "RESOLVED" ? "Resolved" : "Open"}`
                  : shown.mySide === "member"
                    ? "Store"
                    : "Buyer"}
                {shown.type === "DIRECT" && shown.mySide === "member" && shown.other.id && (
                  <>
                    {" · "}
                    <Link to={`/store/${shown.other.id}`} className="underline">Visit store</Link>
                  </>
                )}
              </p>
            </div>
            {shown.type === "DIRECT" &&
              (shown.reported ? (
                <span className="font-body text-xs text-black/50 flex items-center gap-1"><Icon name="flag" size={16} /> Reported</span>
              ) : (
                <button onClick={() => setReportOpen(true)} className="font-body text-xs text-black/60 hover:text-danger flex items-center gap-1" title="Report this chat">
                  <Icon name="flag" size={16} /> <span className="hidden sm:inline">Report</span>
                </button>
              ))}
          </div>
          {/* Orders between the two: tap one to ask about it (swipe, no scrollbar) */}
          {shown.type === "DIRECT" && shown.orders?.length > 0 && (
            <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] px-3 md:px-5 py-2 border-b border-black/5">
              <span className="font-body text-[11px] text-black/45 self-center shrink-0">Orders:</span>
              {shown.orders.map((o) => (
                <button
                  key={o.id}
                  onClick={() => setAttach({ kind: "order", id: o.id, label: `Order #${o.id}` })}
                  title="Attach to your next message"
                  className="shrink-0 font-body text-xs rounded-full px-3 py-1 bg-surface hover:bg-black/10"
                >
                  #{o.id} · {ORDER_STATUS[o.status] || o.status}
                </button>
              ))}
            </div>
          )}
          <div className="flex-1 min-h-0">
            <ChatThread
              messages={shown.messages}
              isMine={(m) => m.senderId === user?.id}
              onSend={send}
              canSend={!blocked}
              blockedText={
                user?.accountStatus !== "VERIFIED"
                  ? "Chats with stores open once your account is verified. You can still contact PropeBuy Support."
                  : "This account is no longer active on PropeBuy."
              }
              attachment={attach}
              onClearAttachment={() => setAttach(null)}
              orderLink={orderLink}
              notice={
                shown.type === "DIRECT"
                  ? CHAT_SAFETY
                  : shown.status === "RESOLVED"
                    ? "PropeBuy Support marked this resolved. Writing again reopens it."
                    : "PropeBuy Support usually replies within the day."
              }
            />
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="page-enter">
      <div className="mb-4">
        <h1 className="text-2xl md:text-3xl text-black">Messages</h1>
        <p className="font-body text-sm text-passive mt-1">
          Chat with {isSeller ? "your buyers" : "stores"}, or ask PropeBuy Support. Every chat stays on record inside PropeBuy.
        </p>
      </div>
      {/* grid-cols-1 = one column that can shrink, so a long last message is cut with "..." instead of widening the panel on phones (12-08) */}
      <div className="grid grid-cols-1 md:grid-cols-[20rem_1fr] rounded-xl border border-black/10 overflow-hidden h-[calc(100dvh-13rem)] md:h-[calc(100dvh-15rem)] min-h-112">
        {listPane}
        {chatPane}
      </div>

      <SupportStartModal
        open={supportOpen}
        onClose={closeSupport}
        presetTopic={presetTopic}
        orderId={presetOrder}
        onCreated={(newId) => {
          // Close the form and open the new chat; the new URL has no ?support
          setSupportOpen(false);
          setTab("SUPPORT");
          navigate(`${base}/${newId}`, { replace: true });
        }}
      />
      {shown?.type === "DIRECT" && (
        <ChatReportModal
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          conversationId={shown.id}
          otherName={shown.other.name}
          asSeller={shown.mySide === "seller"}
          onReported={() => setThread((t) => ({ ...t, reported: true }))}
        />
      )}
    </div>
  );
};

export default Messages;
