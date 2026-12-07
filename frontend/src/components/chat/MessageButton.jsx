import { useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import Icon from "../Icon.jsx";
import { useAuthStore } from "../../stores/auth.store.js";
import { startDirectChat } from "../../api/message.api.js";

// ── MESSAGE BUTTON (12-07) ─────────────────────────────
// "Message seller" on product, store and order pages, and "Message
// buyer" on the seller's order page. Opens (or creates) the chat and
// lands on it with the product or order ready to attach.
// target  — { productId } | { sellerId } | { orderId }, sent to the API
// attach  — { kind: "product" | "order", id, label, imageUrl } for the first message
// label   — button text
// className — button look (defaults to the outline pill)
const MessageButton = ({ target, attach = null, label = "Message seller", className }) => {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuthStore();
  const [busy, setBusy] = useState(false);

  // Only buyers and sellers chat; staff use the Support inbox
  if (isAuthenticated && user?.role === "ADMIN") return null;

  const open = async () => {
    // Guests log in first, like Add to Cart
    if (!isAuthenticated) {
      toast("Log in to message the seller");
      navigate("/login/buyer");
      return;
    }
    setBusy(true);
    try {
      const res = await startDirectChat(target);
      const base = user?.role === "SELLER" ? "/seller/messages" : "/messages";
      navigate(`${base}/${res.data.id}`, { state: { attach } });
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not open the chat");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className={className || "btn-outline btn-active rounded-full h-11 px-5 font-body text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"}
    >
      <Icon name="chat" size={20} />
      {busy ? "Opening..." : label}
    </button>
  );
};

export default MessageButton;
