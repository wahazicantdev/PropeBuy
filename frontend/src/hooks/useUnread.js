import { useEffect, useState } from "react";
import { useChatTick } from "./useSocket.js";
import { fetchUnreadMessages, fetchSupportUnread } from "../api/message.api.js";

// ── UNREAD CHAT BADGES (12-07) ─────────────────────────
// Recount on mount and on every chat event (new message, chat read,
// claimed or resolved), so menu badges stay right without a refresh.

// Buyers and sellers: { direct, support, total }
export const useMessageUnread = (enabled = true) => {
  const [counts, setCounts] = useState({ direct: 0, support: 0, total: 0 });
  const tick = useChatTick();
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    fetchUnreadMessages()
      .then((res) => active && res.data && setCounts(res.data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled, tick]);
  return counts;
};

// Staff: open support chats waiting for an answer
export const useSupportUnread = (enabled = true) => {
  const [total, setTotal] = useState(0);
  const tick = useChatTick();
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    fetchSupportUnread()
      .then((res) => active && setTotal(res.data?.total || 0))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled, tick]);
  return total;
};
