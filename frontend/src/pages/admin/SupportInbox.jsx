import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import Icon from "../../components/Icon.jsx";
import Spinner from "../../components/Spinner.jsx";
import FilterChips from "../../components/FilterChips.jsx";
import ConfirmModal from "../../components/ConfirmModal.jsx";
import ChatThread, { MESSAGE_MAX } from "../../components/chat/ChatThread.jsx";
import ReportedChatModal from "../../components/chat/ReportedChatModal.jsx";
import { useAuthStore } from "../../stores/auth.store.js";
import { useChatEvents, useChatTick } from "../../hooks/useSocket.js";
import {
  fetchSupportInbox,
  fetchSupportChat,
  replySupportChat,
  updateSupportChat,
  startSupportAsStaff,
} from "../../api/message.api.js";
import { SUPPORT_TOPICS, ago } from "../../utils/messages.js";

// Account status in plain words
const STATUS_LABEL = { VERIFIED: "Verified", PENDING: "Pending", REJECTED: "Suspended" };

// ── PROPEBUY SUPPORT INBOX (12-07) ─────────────────────
// Super admins and moderators share one inbox. Members see the team as
// "PropeBuy Support"; staff see who answered. Claim a chat so two people
// do not answer the same one, then resolve it when done. Every reply,
// claim and resolve goes to the activity log.
const SupportInbox = () => {
  const { id } = useParams();
  const activeId = id ? Number(id) : null;
  const navigate = useNavigate();
  const me = useAuthStore((s) => s.user);

  const [status, setStatus] = useState("OPEN");
  const [mine, setMine] = useState(false);
  const [inbox, setInbox] = useState(null);
  const [thread, setThread] = useState(null);
  const [busy, setBusy] = useState(false);
  // Read-only view of a reported buyer-seller chat
  const [reportedId, setReportedId] = useState(null);
  // Staff starting a chat with a member
  const [startOpen, setStartOpen] = useState(false);
  const [form, setForm] = useState({ email: "", topic: "", body: "" });
  // Bumped after claim, resolve or reopen to reload the open chat
  const [reload, setReload] = useState(0);
  const chatTick = useChatTick();

  // Inbox list: refresh on filter change and every chat event
  useEffect(() => {
    let active = true;
    fetchSupportInbox(status, mine)
      .then((res) => active && setInbox(res))
      .catch(() => active && toast.error("Could not load the support inbox"));
    return () => {
      active = false;
    };
  }, [status, mine, chatTick]);

  // Open chat (opening marks it read for the team)
  useEffect(() => {
    if (!activeId) return undefined;
    let active = true;
    fetchSupportChat(activeId)
      .then((res) => active && setThread(res.data))
      .catch((err) => {
        if (!active) return;
        toast.error(err.response?.data?.message || "Could not open this chat");
        navigate("/admin/support", { replace: true });
      });
    return () => {
      active = false;
    };
  }, [activeId, reload, navigate]);

  // Live: the member's new messages appear in the open chat
  useChatEvents(({ type, conversationId, message }) => {
    if (type !== "message_new" || conversationId !== activeId || !message) return;
    setThread((t) => (t && !t.messages.some((m) => m.id === message.id) ? { ...t, messages: [...t.messages, message] } : t));
  });

  const shown = thread && thread.id === activeId ? thread : null;

  // Reply as PropeBuy Support
  const reply = async (body) => {
    try {
      const res = await replySupportChat(activeId, body);
      setThread((t) => ({
        ...(t.messages.some((m) => m.id === res.data.id) ? t : { ...t, messages: [...t.messages, res.data] }),
        assignedTo: t.assignedTo || { id: me.id, name: me.name },
      }));
    } catch (err) {
      toast.error(err.response?.data?.message || "Reply not sent");
      throw err;
    }
  };

  // Claim, resolve or reopen
  const act = async (action) => {
    setBusy(true);
    try {
      await updateSupportChat(activeId, action);
      toast.success(action === "CLAIM" ? "You took this chat" : action === "RESOLVE" ? "Marked resolved" : "Reopened");
      setReload((n) => n + 1);
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not update the chat");
    } finally {
      setBusy(false);
    }
  };

  // Start a chat with a member by email
  const start = async () => {
    setBusy(true);
    try {
      const res = await startSupportAsStaff({ ...form, email: form.email.trim(), body: form.body.trim() });
      toast.success("Message sent");
      setStartOpen(false);
      setForm({ email: "", topic: "", body: "" });
      navigate(`/admin/support/${res.data.id}`);
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not send");
    } finally {
      setBusy(false);
    }
  };

  // ── List pane ──
  const listPane = (
    <div className={`${activeId ? "hidden md:flex" : "flex"} flex-col min-h-0 border-r border-black/10`}>
      <div className="p-3 border-b border-black/10 space-y-2">
        <FilterChips
          value={status}
          onChange={(s) => {
            setStatus(s);
            setInbox(null);
          }}
          options={[
            { key: "OPEN", label: "Open", count: inbox?.counts.OPEN },
            { key: "RESOLVED", label: "Resolved", count: inbox?.counts.RESOLVED },
            { key: "ALL", label: "All" },
          ]}
        />
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-2 font-body text-xs text-black/70 cursor-pointer">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="accent-black w-4 h-4" />
            Only mine
          </label>
          <button onClick={() => setStartOpen(true)} className="font-body text-xs font-semibold flex items-center gap-1 hover:underline">
            <Icon name="edit_square" size={16} /> New message
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2">
        {!inbox ? (
          <div className="py-10 flex items-center justify-center gap-2 font-body text-sm text-passive">
            <Spinner /> Loading...
          </div>
        ) : inbox.data.length === 0 ? (
          <p className="px-4 py-10 text-center font-body text-sm text-passive">
            {status === "OPEN" ? "No open support chats. New ones appear here, and you get a notice." : "Nothing here yet."}
          </p>
        ) : (
          inbox.data.map((c) => (
            <Link
              key={c.id}
              to={`/admin/support/${c.id}`}
              className={`block rounded-xl p-2.5 ${c.id === activeId ? "bg-surface" : "hover:bg-surface/60"}`}
            >
              <span className="flex items-center gap-2">
                <span className={`font-body text-sm truncate ${c.unread ? "font-bold text-black" : "font-semibold text-black/85"}`}>{c.member.name}</span>
                <span className="font-body text-[10px] rounded-full px-2 py-0.5 bg-surface text-black/60 shrink-0">{c.member.role === "SELLER" ? "Seller" : "Buyer"}</span>
                <span className="ml-auto font-body text-[11px] text-black/45 shrink-0">{ago(c.lastMessageAt)}</span>
              </span>
              <span className="block font-body text-xs text-black/60 truncate mt-0.5">
                {c.topicLabel}
                {c.assignedTo ? ` · ${c.assignedTo.id === me.id ? "You" : c.assignedTo.name}` : " · Unclaimed"}
              </span>
              <span className="flex items-center gap-2 mt-0.5">
                <span className={`font-body text-xs truncate ${c.unread ? "text-black" : "text-black/50"}`}>
                  {c.lastFromStaff ? "Support: " : ""}
                  {c.lastMessageText}
                </span>
                {c.unread && <span className="ml-auto w-2.5 h-2.5 rounded-full bg-danger shrink-0" aria-label="Waiting for a reply" />}
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  );

  // ── Chat pane ──
  const d = shown?.memberDetails;
  const chatPane = (
    <div className={`${activeId ? "flex" : "hidden md:flex"} flex-col min-h-0 min-w-0`}>
      {!activeId ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
          <span className="w-14 h-14 rounded-full bg-surface flex items-center justify-center text-black/50">
            <Icon name="support_agent" size={28} />
          </span>
          <p className="heading-body text-base mt-3">Pick a support chat</p>
          <p className="font-body text-sm text-passive mt-1 max-w-xs">Members see your replies as PropeBuy Support.</p>
        </div>
      ) : !shown ? (
        <div className="flex-1 flex items-center justify-center gap-2 font-body text-sm text-passive">
          <Spinner /> Opening chat...
        </div>
      ) : (
        <>
          {/* Header: the member, the topic, and the team actions */}
          <div className="px-3 md:px-5 py-3 border-b border-black/10">
            <div className="flex items-start gap-3">
              <button onClick={() => navigate("/admin/support")} className="md:hidden p-1 -ml-1" aria-label="Back to inbox">
                <Icon name="arrow_back" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="font-body text-sm font-bold text-black wrap-break-word">
                  {shown.member.name}
                  {d.role === "SELLER" && d.storeName && <span className="font-normal text-black/55"> · owner {d.name}</span>}
                </p>
                <p className="font-body text-xs text-black/55 wrap-break-word">
                  {d.role === "SELLER" ? "Seller" : "Buyer"} · {d.email} · {STATUS_LABEL[d.accountStatus] || d.accountStatus}
                  {d.barangay ? ` · ${d.barangay}` : ""}
                </p>
                <p className="font-body text-xs mt-1">
                  <b>{shown.topicLabel}</b> · {shown.status === "RESOLVED" ? "Resolved" : "Open"} ·{" "}
                  {shown.assignedTo ? `Handled by ${shown.assignedTo.id === me.id ? "you" : shown.assignedTo.name}` : "Unclaimed"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              {shown.status === "OPEN" && (!shown.assignedTo || shown.assignedTo.id !== me.id) && (
                <button disabled={busy} onClick={() => act("CLAIM")} className="btn-outline rounded-full px-3 py-1.5 font-body text-xs font-semibold">
                  {shown.assignedTo ? "Take over" : "Claim"}
                </button>
              )}
              {shown.status === "OPEN" ? (
                <button disabled={busy} onClick={() => act("RESOLVE")} className="btn-primary rounded-full px-3 py-1.5 font-body text-xs font-semibold flex items-center gap-1">
                  <Icon name="check" size={16} /> Mark resolved
                </button>
              ) : (
                <button disabled={busy} onClick={() => act("REOPEN")} className="btn-outline rounded-full px-3 py-1.5 font-body text-xs font-semibold">
                  Reopen
                </button>
              )}
              {shown.relatedConversationId && (
                <button onClick={() => setReportedId(shown.relatedConversationId)} className="btn-outline rounded-full px-3 py-1.5 font-body text-xs font-semibold flex items-center gap-1">
                  <Icon name="forum" size={16} /> View reported chat
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 min-h-0">
            <ChatThread
              messages={shown.messages}
              isMine={(m) => m.fromStaff}
              onSend={reply}
              canSend={shown.status === "OPEN"}
              blockedText="This chat is resolved. Reopen it to reply."
              orderLink={null}
              showStaffName
              placeholder="Reply as PropeBuy Support"
              notice="Your reply shows as PropeBuy Support. Your name is kept in the activity log."
            />
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="page-enter">
      <div className="mb-4">
        <h1 className="text-2xl md:text-3xl text-black">Support inbox</h1>
        <p className="font-body text-sm text-passive mt-1">Questions from buyers and sellers. Claim a chat, reply, then mark it resolved.</p>
      </div>
      {/* grid-cols-1 = one column that can shrink, so long previews never widen the panel on phones (12-08) */}
      <div className="grid grid-cols-1 md:grid-cols-[22rem_1fr] rounded-xl border border-black/10 overflow-hidden h-[calc(100dvh-13rem)] md:h-[calc(100dvh-12rem)] min-h-112">
        {listPane}
        {chatPane}
      </div>

      <ReportedChatModal conversationId={reportedId} onClose={() => setReportedId(null)} />

      {/* Start a chat with a member */}
      <ConfirmModal
        open={startOpen}
        title="Message a buyer or seller"
        message="They see it from PropeBuy Support and get a notice. Use it for verification problems, payouts or warnings."
        confirmLabel="Send"
        tone="primary"
        size="md"
        busy={busy}
        confirmDisabled={!form.email.trim() || !form.topic || !form.body.trim()}
        onConfirm={start}
        onCancel={() => setStartOpen(false)}
      >
        <input
          type="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          placeholder="Member's email"
          aria-label="Member's email"
          className="w-full px-5 py-3 font-body text-sm rounded-full"
        />
        <select
          value={form.topic}
          onChange={(e) => setForm({ ...form, topic: e.target.value })}
          aria-label="Topic"
          className="mt-3 w-full px-5 py-3 font-body text-sm rounded-full"
        >
          <option value="">What is it about?</option>
          {SUPPORT_TOPICS.map((t) => (
            <option key={t.key} value={t.key}>{t.label}</option>
          ))}
        </select>
        <textarea
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.target.value })}
          maxLength={MESSAGE_MAX}
          rows={4}
          placeholder="Your message"
          aria-label="Message"
          className="mt-3 w-full px-5 py-3 font-body text-sm rounded-xl resize-y"
        />
      </ConfirmModal>
    </div>
  );
};

export default SupportInbox;
