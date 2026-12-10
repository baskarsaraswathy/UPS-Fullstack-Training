import { useEffect, useRef } from "react";
import { supabase } from "../lib/supabase";

/**
 * Subscribes to live Supabase Realtime Postgres changes for the specified tables
 * and triggers `onSync` whenever changes arrive (with visibility-aware fallback polling).
 */
export function useRealtimeSync({
  channelName,
  subscriptions = [],
  onSync,
  enabled = true,
  pollIntervalMs = 25000,
}) {
  const onSyncRef = useRef(onSync);

  useEffect(() => {
    onSyncRef.current = onSync;
  }, [onSync]);

  const subscriptionKey = JSON.stringify(subscriptions);

  useEffect(() => {
    if (!enabled) return undefined;

    let channel = null;
    try {
      channel = supabase.channel(channelName);
      subscriptions.forEach((sub) => {
        const config = {
          event: sub.event || "*",
          schema: sub.schema || "public",
          table: sub.table,
        };
        if (sub.filter) {
          config.filter = sub.filter;
        }
        channel = channel.on("postgres_changes", config, () => {
          onSyncRef.current?.();
        });
      });
      channel.subscribe();
    } catch {
      // Realtime channel setup fallback handled by visibility-aware interval below
    }

    const intervalId = pollIntervalMs > 0
      ? setInterval(() => {
          if (typeof document === "undefined" || document.visibilityState === "visible") {
            onSyncRef.current?.();
          }
        }, pollIntervalMs)
      : null;

    return () => {
      if (intervalId) clearInterval(intervalId);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [channelName, subscriptionKey, enabled, pollIntervalMs]);
}

export default useRealtimeSync;
