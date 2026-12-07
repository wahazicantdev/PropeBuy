import { useState } from "react";
import toast from "react-hot-toast";
import ConfirmModal from "../ConfirmModal.jsx";
import { reportChat } from "../../api/message.api.js";
import { REPORT_REASONS } from "../../utils/reports.js";

// Reasons that fit a chat (the delivery fee and weight ones are about a listing)
const CHAT_REASONS = REPORT_REASONS.filter((r) => !r.product);

// ── REPORT A CHAT (12-07) ──────────────────────────────
// Buyers pick a reason (it joins the normal Reports queue). Sellers
// describe the problem (it opens a PropeBuy Support chat). Either way,
// staff may read this chat only after it is reported.
// asSeller — the viewer is the seller in this chat
// onReported(result) — called with the server's data after success
const ChatReportModal = ({ open, onClose, conversationId, otherName, asSeller = false, onReported }) => {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  // Close and clear
  const close = () => {
    setReason("");
    setDetails("");
    onClose();
  };

  // Send the report
  const submit = async () => {
    setBusy(true);
    try {
      const res = await reportChat(conversationId, { reason: asSeller ? undefined : reason, details: details.trim() });
      toast.success(res.message || "Report sent");
      onReported?.(res.data);
      close();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not send the report");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmModal
      open={open}
      title={`Report this chat with ${otherName}`}
      message="PropeBuy staff will read this chat to decide. They cannot read chats that were never reported."
      confirmLabel="Send report"
      size="md"
      busy={busy}
      confirmDisabled={(!asSeller && !reason) || details.trim().length < 10}
      onConfirm={submit}
      onCancel={close}
    >
      {!asSeller && (
        <fieldset className="space-y-2 mb-4">
          <legend className="font-body text-xs text-black/60 mb-2">What is wrong?</legend>
          {CHAT_REASONS.map((r) => (
            <label key={r.key} className="flex items-start gap-3 font-body text-sm cursor-pointer">
              <input
                type="radio"
                name="chat-report-reason"
                value={r.key}
                checked={reason === r.key}
                onChange={() => setReason(r.key)}
                className="mt-0.5 w-4 h-4 shrink-0 accent-black"
              />
              {r.label}
            </label>
          ))}
        </fieldset>
      )}
      <textarea
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        maxLength={500}
        rows={3}
        placeholder="Tell us what happened (at least 10 characters)"
        aria-label="Report details"
        className="w-full px-5 py-3 font-body text-sm rounded-xl resize-y"
      />
      <p className="font-body text-xs text-black/50 text-right mt-1">{details.length}/500</p>
    </ConfirmModal>
  );
};

export default ChatReportModal;
