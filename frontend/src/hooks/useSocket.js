import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import toast from "react-hot-toast";
import { useAuthStore } from "../stores/auth.store.js";
import { endSession } from "../api/axios.js";

// Window event every socket message re-broadcasts. Pages subscribe
// through useLiveTick() and refetch, so order and stock screens update
// without a manual page refresh — objective 1e, word for word.
export const LIVE_EVENT = "propebuy:live";
// Chat events (12-07) get their own channel, so a new message refreshes
// chat screens and badges without making every order page refetch
export const CHAT_EVENT = "propebuy:chat";

// True when this chat is open on screen right now
const viewingChat = (conversationId) =>
  new RegExp(`/(messages|support)/${conversationId}/?$`).test(window.location.pathname);

// Socket hook — realtime order/payment/low-stock alerts.
// Mounted ONCE in App.jsx so one connection serves every portal.
export const useSocket = () => {
  // Ref holds socket, survives re-renders
  const socketRef = useRef(null);
  // User id decides whether to connect at all, token proves identity
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);

  useEffect(() => {
    // Guests and logged-out users get no connection
    if (!user?.id || !token) return;

    // Connect with the same JWT the REST API uses — the server derives
    // the room from the verified token, the client never picks it
    const socket = io(
      import.meta.env.VITE_SOCKET_URL || "http://localhost:5000",
      { withCredentials: true, auth: { token } },
    );
    socketRef.current = socket;

    // Re-broadcast to pages — detail carries which event fired
    const broadcast = (type, payload) =>
      window.dispatchEvent(
        new CustomEvent(LIVE_EVENT, { detail: { type, ...payload } }),
      );

    // ── BUYER EVENTS ──
    // Names match backend notification.helper.js exactly — these were
    // camelCase before and never fired against the snake_case server
    socket.on("order_status_update", (payload) => {
      toast.success(payload.message || `Order #${payload.orderId} updated`);
      broadcast("order_status_update", payload);
    });
    socket.on("payment_confirmed", (payload) => {
      toast.success(`Payment confirmed for Order #${payload.orderId}`);
      broadcast("payment_confirmed", payload);
    });

    // ── SELLER EVENTS ──
    socket.on("new_order", (payload) => {
      toast.success(payload.message || `New order #${payload.orderId}`);
      broadcast("new_order", payload);
    });
    // Buyer finished an online payment — seller pages refresh (E2E #420)
    socket.on("seller_payment_received", (payload) => {
      toast.success(payload.message || `Order #${payload.orderId} was paid`);
      broadcast("seller_payment_received", payload);
    });
    socket.on("low_stock_alert", (payload) => {
      // Backend field is currentStock — the old listener read .stock
      toast(
        `Low stock: ${payload.productName} (${payload.currentStock} left)`,
        { icon: "⚠️" },
      );
      broadcast("low_stock_alert", payload);
    });

    // ── SAVED NOTIFICATIONS ──
    // No toast here — the event above already showed one. This only
    // makes every open bell refetch its list and count.
    socket.on("notification_new", (payload) => {
      broadcast("notification_new", payload);
    });

    // ── ACCOUNT EVENTS ──
    // Admin decision arrives live: approval unlocks the account,
    // rejection or suspension logs the user out at once
    socket.on("account_status", (payload) => {
      const { user: current, setUser } = useAuthStore.getState();
      if (payload.status === "REJECTED") {
        endSession(payload.message, current?.role);
        return;
      }
      if (current) setUser({ ...current, accountStatus: payload.status });
      toast.success(payload.message);
      broadcast("account_status", payload);
    });

    // ── CHAT EVENTS (12-07) ──
    // New message: open chat screens append it, badges recount. A toast
    // shows only when the message is from someone else and that chat is
    // not already on screen.
    // The payload's own `type` is the chat kind (DIRECT/SUPPORT); keep it as
    // chatType so it never overwrites the event name
    const chatBroadcast = (type, payload) =>
      window.dispatchEvent(new CustomEvent(CHAT_EVENT, { detail: { ...payload, chatType: payload?.type, type } }));
    socket.on("message_new", (payload) => {
      const me = useAuthStore.getState().user?.id;
      const m = payload.message;
      if (m && m.senderId !== me && !viewingChat(payload.conversationId)) {
        const text = m.body.length > 60 ? `${m.body.slice(0, 57)}...` : m.body;
        toast(`${m.senderName}: ${text}`, { icon: "💬" });
      }
      chatBroadcast("message_new", payload);
    });
    // Read, claimed or resolved: lists and badges refresh quietly
    socket.on("conversation_update", (payload) => {
      chatBroadcast("conversation_update", payload);
    });

    // Handshake refused — expired token. Stay quiet in the UI: the
    // axios 401 interceptor already handles logout on the next request.
    socket.on("connect_error", (err) => {
      console.warn("Realtime connection refused:", err.message);
    });

    // Cleanup on logout/unmount — StrictMode double-mount safe
    return () => socket.disconnect();
  }, [user?.id, token]);

  return socketRef;
};

// Chat listener (12-07) — calls onEvent({ type, conversationId, message })
// for every chat event while the component is mounted. The latest
// callback is kept in a ref, so callers never need to memoize it.
export const useChatEvents = (onEvent) => {
  const ref = useRef(onEvent);
  // Keep the newest callback without re-subscribing
  useEffect(() => {
    ref.current = onEvent;
  });
  useEffect(() => {
    const handler = (e) => ref.current?.(e.detail);
    window.addEventListener(CHAT_EVENT, handler);
    return () => window.removeEventListener(CHAT_EVENT, handler);
  }, []);
};

// Chat tick — bumps on every chat event, for lists and badges to refetch
export const useChatTick = () => {
  const [tick, setTick] = useState(0);
  useChatEvents(() => setTick((t) => t + 1));
  return tick;
};

// Live tick — a counter that bumps on every socket message.
// Pages add it to their fetch effect's deps:
//   const live = useLiveTick();
//   useEffect(() => { fetchX().then(setX) }, [live]);
// so a status change, payment, new order or stock drop refetches the
// open screen. Initial value 0 means the first load is unchanged.
export const useLiveTick = () => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    // Functional update — never reads a stale tick
    const onLive = () => setTick((t) => t + 1);
    window.addEventListener(LIVE_EVENT, onLive);
    return () => window.removeEventListener(LIVE_EVENT, onLive);
  }, []);
  return tick;
};
