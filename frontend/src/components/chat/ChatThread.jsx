import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../Icon.jsx";
import Thumb from "../Thumb.jsx";
import { formatPeso } from "../../utils/format.js";

// Longest message, same as the backend
export const MESSAGE_MAX = 1000;

// "Today", "Yesterday" or a date, for the line between days
const dayLabel = (iso) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
};

// Time under each bubble
const timeLabel = (iso) => new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });

// Order status in plain words
const ORDER_STATUS = { RESERVED: "Reserved", PROCESSING: "Processing", FULFILLED: "Fulfilled", CANCELLED: "Cancelled" };

// ── CHAT THREAD (12-07) ────────────────────────────────
// Messages plus the message box. Used by the buyer and seller Messages
// page and by the staff Support inbox, so every chat looks the same.
//
// messages     — [{ id, senderId, body, createdAt, senderName, fromStaff, staffName, product, order }]
// isMine(m)    — true when the bubble belongs to the viewer (right side)
// onSend(body) — async; resolves when saved, throws to keep the text
// canSend      — false shows `blockedText` instead of the box
// attachment   — { kind: "product" | "order", label, imageUrl } shown above the box
// onClearAttachment — removes the attachment chip
// orderLink(id) — where an order card goes (null = no link)
// showStaffName — staff screens see which staff member answered
// notice       — small safety line under the messages
const ChatThread = ({
  messages,
  isMine,
  onSend,
  canSend = true,
  blockedText,
  attachment,
  onClearAttachment,
  orderLink,
  showStaffName = false,
  notice,
  placeholder = "Type a message",
}) => {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);
  const boxRef = useRef(null);

  // Keep the newest message in view whenever the list grows
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  // Grow the box with the text, up to about five lines
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight skips the border, so add it back or a scrollbar appears
    const border = el.offsetHeight - el.clientHeight;
    const full = el.scrollHeight + border;
    el.style.height = `${Math.min(full, 140)}px`;
    // Scrollbar only once the text is taller than the box can grow
    el.style.overflowY = full > 140 ? "auto" : "hidden";
  }, [text]);

  // Send, then clear; on failure the text stays so nothing is lost
  const send = async () => {
    const body = text.trim();
    if (!body || sending || body.length > MESSAGE_MAX) return;
    setSending(true);
    try {
      await onSend(body);
      setText("");
    } catch {
      // The caller already showed the error
    } finally {
      setSending(false);
      boxRef.current?.focus();
    }
  };

  // Enter sends, Shift+Enter adds a new line
  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="flex flex-col min-h-0 h-full">
      {/* ── Messages ── */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 md:px-5 py-4 space-y-2" aria-live="polite">
        {messages.length === 0 && (
          <p className="font-body text-sm text-passive text-center py-10">No messages yet. Say hello!</p>
        )}
        {messages.map((m, i) => {
          const mine = isMine(m);
          // Day line whenever the date changes
          const newDay = i === 0 || new Date(messages[i - 1].createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          return (
            <div key={m.id}>
              {newDay && (
                <p className="text-center font-body text-[11px] text-black/40 my-3">{dayLabel(m.createdAt)}</p>
              )}
              <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] md:max-w-[70%] min-w-0 flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  {/* Sender name on the other side's bubbles */}
                  {!mine && (
                    <span className="font-body text-[11px] text-black/50 mb-0.5 px-1">
                      {m.senderName}
                      {showStaffName && m.staffName ? ` · ${m.staffName}` : ""}
                    </span>
                  )}
                  {mine && showStaffName && m.staffName && (
                    <span className="font-body text-[11px] text-black/50 mb-0.5 px-1">{m.staffName}</span>
                  )}
                  {/* Product or order card the message is about */}
                  {m.product && (
                    <Link
                      to={`/product/${m.product.id}`}
                      className="mb-1 flex items-center gap-2 rounded-xl border border-black/10 bg-white p-2 pr-3 max-w-full hover:border-black/30"
                    >
                      <Thumb src={m.product.imageUrl} alt={m.product.name} size="w-10 h-10" />
                      <span className="min-w-0">
                        <span className="block font-body text-xs font-bold text-black truncate">{m.product.name}</span>
                        <span className="block font-body text-xs text-black/60">{formatPeso(m.product.price)}</span>
                      </span>
                    </Link>
                  )}
                  {m.order && (
                    <OrderCard order={m.order} to={orderLink ? orderLink(m.order.id) : null} />
                  )}
                  {/* The bubble: black for the viewer, gray for the other side */}
                  <div
                    className={`rounded-2xl px-4 py-2 font-body text-sm whitespace-pre-wrap wrap-break-word ${
                      mine ? "bg-primary text-white rounded-br-md" : m.fromStaff ? "bg-success/10 text-black rounded-bl-md" : "bg-surface text-black rounded-bl-md"
                    }`}
                  >
                    {m.body}
                  </div>
                  <span className="font-body text-[10px] text-black/40 mt-0.5 px-1">{timeLabel(m.createdAt)}</span>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Safety line, e.g. "keep payments inside PropeBuy" */}
      {notice && (
        <p className="px-4 py-2 font-body text-[11px] text-black/55 bg-surface/60 border-t border-black/5 flex items-center gap-1.5">
          <Icon name="shield" size={14} /> {notice}
        </p>
      )}

      {/* ── Message box ── */}
      <div className="border-t border-black/10 p-3">
        {!canSend ? (
          <p className="font-body text-sm text-passive text-center py-2">{blockedText}</p>
        ) : (
          <>
            {/* Product or order the next message will carry */}
            {attachment && (
              <div className="mb-2 inline-flex items-center gap-2 max-w-full rounded-full bg-surface pl-1.5 pr-2 py-1">
                {attachment.kind === "product" ? (
                  <Thumb src={attachment.imageUrl} alt={attachment.label} size="w-7 h-7" />
                ) : (
                  <Icon name="receipt_long" size={18} />
                )}
                <span className="font-body text-xs text-black truncate">About: {attachment.label}</span>
                <button onClick={onClearAttachment} aria-label="Remove" className="p-0.5 text-black/50 hover:text-black">
                  <Icon name="close" size={16} />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                ref={boxRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={MESSAGE_MAX}
                placeholder={placeholder}
                aria-label="Message"
                className="flex-1 min-w-0 resize-none rounded-2xl px-4 py-2.5 font-body text-sm max-h-36"
              />
              <button
                onClick={send}
                disabled={!text.trim() || sending}
                aria-label="Send message"
                className="btn-primary w-11 h-11 rounded-full flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <Icon name="send" size={20} />
              </button>
            </div>
            {/* Counter only near the limit */}
            {text.length > MESSAGE_MAX - 100 && (
              <p className="font-body text-[11px] text-black/50 text-right mt-1">{text.length}/{MESSAGE_MAX}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
};

// Order card inside a bubble — a link for the people in the order
const OrderCard = ({ order, to }) => {
  const inner = (
    <>
      <Icon name="receipt_long" size={20} />
      <span className="min-w-0">
        <span className="block font-body text-xs font-bold text-black">Order #{order.id}</span>
        <span className="block font-body text-xs text-black/60">
          {ORDER_STATUS[order.status] || order.status} · {formatPeso(order.totalAmount)}
        </span>
      </span>
    </>
  );
  const cls = "mb-1 flex items-center gap-2 rounded-xl border border-black/10 bg-white p-2 pr-3 max-w-full";
  return to ? (
    <Link to={to} className={`${cls} hover:border-black/30`}>{inner}</Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
};

export default ChatThread;
