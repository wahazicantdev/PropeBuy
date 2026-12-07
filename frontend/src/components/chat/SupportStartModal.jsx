import { useState } from "react";
import toast from "react-hot-toast";
import ConfirmModal from "../ConfirmModal.jsx";
import { startSupportChat } from "../../api/message.api.js";
import { topicsFor } from "../../utils/messages.js";
import { useAuthStore } from "../../stores/auth.store.js";
import { MESSAGE_MAX } from "./ChatThread.jsx";

// ── CONTACT PROPEBUY SUPPORT (12-07) ───────────────────
// A buyer or seller starts a support chat: pick a topic, write the first
// message. Built on the house ConfirmModal like the report dialog.
// presetTopic — opened from a page that already knows the topic
// orderId     — opened from an order page, attached as a card
// onCreated(id) — called with the new chat id
const SupportStartModal = ({ open, onClose, presetTopic = "", orderId = null, onCreated }) => {
  const role = useAuthStore((s) => s.user?.role);
  const topics = topicsFor(role);
  const [topic, setTopic] = useState(presetTopic);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  // A preset topic from the URL wins when the dialog opens again
  const [lastPreset, setLastPreset] = useState(presetTopic);
  if (presetTopic !== lastPreset) {
    setLastPreset(presetTopic);
    setTopic(presetTopic);
  }

  // Close and clear
  const close = () => {
    setBody("");
    setTopic(presetTopic);
    onClose();
  };

  // Send the first message, then open the new chat
  const submit = async () => {
    setBusy(true);
    try {
      const res = await startSupportChat({ topic, body: body.trim(), orderId });
      toast.success(res.message || "Message sent to PropeBuy Support");
      setBody("");
      // onCreated opens the new chat and closes the form itself; calling
      // onClose after it would undo that navigation
      if (onCreated) onCreated(res.data.id);
      else onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not send your message");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmModal
      open={open}
      title="Contact PropeBuy Support"
      message="Our team reads every message and replies here in Messages. You also get a notice."
      confirmLabel="Send"
      tone="primary"
      size="md"
      busy={busy}
      confirmDisabled={!topic || !body.trim()}
      onConfirm={submit}
      onCancel={close}
    >
      {/* Topic list — one radio per topic */}
      <fieldset className="space-y-2">
        <legend className="font-body text-xs text-black/60 mb-2">What do you need help with?</legend>
        {topics.map((t) => (
          <label key={t.key} className="flex items-start gap-3 font-body text-sm cursor-pointer">
            <input
              type="radio"
              name="support-topic"
              value={t.key}
              checked={topic === t.key}
              onChange={() => setTopic(t.key)}
              className="mt-0.5 w-4 h-4 shrink-0 accent-black"
            />
            {t.label}
          </label>
        ))}
      </fieldset>
      {orderId && <p className="mt-3 font-body text-xs text-black/60">Order #{orderId} will be attached.</p>}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={MESSAGE_MAX}
        rows={4}
        placeholder="Tell us what happened"
        aria-label="Your message"
        className="mt-4 w-full px-5 py-3 font-body text-sm rounded-xl resize-y"
      />
      <p className="font-body text-xs text-black/50 text-right mt-1">{body.length}/{MESSAGE_MAX}</p>
    </ConfirmModal>
  );
};

export default SupportStartModal;
