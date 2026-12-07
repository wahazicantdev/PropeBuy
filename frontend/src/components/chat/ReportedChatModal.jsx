import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../Icon.jsx";
import Spinner from "../Spinner.jsx";
import ChatThread from "./ChatThread.jsx";
import { fetchReportedChat } from "../../api/message.api.js";

// ── READ A REPORTED CHAT (12-07) ───────────────────────
// Staff only, read-only. The backend refuses chats that were never
// reported and writes every opening to the activity log (RA 10173).
// Same portal, overlay and card as the house ConfirmModal.
const ReportedChatModal = ({ conversationId, onClose }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  // Load when opened
  useEffect(() => {
    if (!conversationId) return;
    fetchReportedChat(conversationId)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || "Could not open this chat"));
  }, [conversationId]);

  // Escape closes
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!conversationId) return null;

  return createPortal(
    <div className="fade-enter fixed inset-0 z-100 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose} role="presentation">
      <div
        className="pop-enter bg-white rounded-xl shadow-lg max-w-2xl w-full h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Reported chat"
      >
        {/* Header: who is in the chat */}
        <div className="flex items-start gap-3 p-4 md:p-5 border-b border-black/10">
          <div className="min-w-0 flex-1">
            <h3 className="font-header font-bold text-lg text-black">Reported chat</h3>
            {data && (
              <p className="font-body text-xs text-black/60 mt-1 wrap-break-word">
                Buyer: <b>{data.buyer.name}</b> ({data.buyer.email}) · Store: <b>{data.seller.name}</b> (owner {data.seller.realName}, {data.seller.email})
              </p>
            )}
            <p className="font-body text-[11px] text-black/45 mt-1">Read-only. This opening is recorded in the activity log.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-black/60 hover:text-black">
            <Icon name="close" />
          </button>
        </div>
        {/* Messages: buyer on the left, store on the right */}
        <div className="flex-1 min-h-0">
          {error ? (
            <p className="p-6 font-body text-sm text-danger">{error}</p>
          ) : !data ? (
            <div className="py-16 flex items-center justify-center gap-3 font-body text-sm text-passive">
              <Spinner /> Loading chat...
            </div>
          ) : (
            <ChatThread
              messages={data.messages}
              isMine={(m) => m.senderId === data.seller.id}
              canSend={false}
              blockedText="Staff cannot write in a buyer-seller chat. Use the Support inbox to contact either side."
              orderLink={null}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ReportedChatModal;
