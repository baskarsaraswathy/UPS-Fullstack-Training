import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import {
  getBookingsByLender,
  getBookingsByRenter,
  getNotifications,
} from "../services/api";
import { invalidateRequestsCache } from "../services/rentalRequestsService";
import InnovativeToast from "../components/InnovativeNotification";

const NotificationContext = createContext({
  user: null,
  unreadNotificationsCount: 0,
  actionableRequestsCount: 0,
  actionableRentalsCount: 0,
  refreshAll: () => {},
});

const LENDER_ACTIONABLE_STATUSES = new Set([
  "REQUESTED",
  "PENDING",
]);

const LENDER_EXCLUDED_STATUSES = new Set([
  "COMPLETED",
  "RETURNED",
  "CANCELLED",
  "REJECTED",
]);

const BORROWER_ACTIONABLE_STATUSES = new Set([
  "APPROVED",
  "CONFIRMED",
  "PAID",
  "BOOKED",
  "IN_USE",
  "ACTIVE",
  "PICKED_UP",
]);

function resolveNotificationTarget(type) {
  switch (String(type || "").toUpperCase()) {
    case "RENTAL_REQUEST":
    case "RETURN":
    case "AI_DAMAGE_DETECTED":
      return { route: "/rental-requests", actionLabel: "Open Requests →", toastType: "info" };
    case "REQUEST_APPROVED":
    case "REQUEST_REJECTED":
    case "ITEM_HANDED_OVER":
    case "DEPOSIT_RELEASED":
      return { route: "/my-rentals", actionLabel: "Open My Rentals →", toastType: "success" };
    case "PAYMENT":
      return { route: "/rental-requests", actionLabel: "Open Bookings →", toastType: "success" };
    default:
      return { route: "/notifications", actionLabel: "View Notification →", toastType: "info" };
  }
}

export function NotificationProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [actionableRequestsCount, setActionableRequestsCount] = useState(0);
  const [actionableRentalsCount, setActionableRentalsCount] = useState(0);
  const [liveToast, setLiveToast] = useState(null);

  const seenNotificationIdsRef = useRef(new Set());
  const baselineReadyRef = useRef(false);
  const activeUserIdRef = useRef(null);
  const refreshInFlightRef = useRef(false);

  const showLiveAlert = useCallback(
    ({ title, message, type, route, actionLabel }) => {
      setLiveToast({
        type: type || "info",
        title: title || "Lendly Activity Update",
        message: message || "You have a new rental update.",
        actionLabel: actionLabel || "Open →",
        onAction: () => navigate(route || "/notifications"),
      });

      if (
        typeof document !== "undefined" &&
        document.hidden &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        try {
          const browserNotice = new Notification(title || "Lendly Update", {
            body: message || "Check your Lendly dashboard for details.",
          });
          browserNotice.onclick = () => {
            window.focus();
            navigate(route || "/notifications");
            browserNotice.close();
          };
        } catch {
          // Ignore browser desktop notification restriction
        }
      }
    },
    [navigate]
  );

  const refreshAll = useCallback(
    async (overrideUserId = null, { notifyOnNew = false } = {}) => {
      const targetUserId = overrideUserId || activeUserIdRef.current;
      if (!targetUserId) {
        setUnreadNotificationsCount(0);
        setActionableRequestsCount(0);
        setActionableRentalsCount(0);
        return;
      }
      if (refreshInFlightRef.current) {
        return;
      }
      refreshInFlightRef.current = true;
      try {
        const [notifRes, lenderRes, renterRes] = await Promise.allSettled([
          getNotifications(targetUserId),
          getBookingsByLender(targetUserId),
          getBookingsByRenter(targetUserId),
        ]);

        if (notifRes.status === "fulfilled" && Array.isArray(notifRes.value)) {
          const items = notifRes.value;
          const unread = items.filter((n) => !n.isRead);
          setUnreadNotificationsCount(unread.length);

          if (!baselineReadyRef.current) {
            items.forEach((n) => {
              if (n.notificationId != null) seenNotificationIdsRef.current.add(n.notificationId);
            });
            baselineReadyRef.current = true;
          } else {
            const unseenNew = unread.filter(
              (n) => n.notificationId != null && !seenNotificationIdsRef.current.has(n.notificationId)
            );
            unseenNew.forEach((n) => seenNotificationIdsRef.current.add(n.notificationId));

            if (notifyOnNew && unseenNew.length > 0) {
              const newest = unseenNew[0];
              const target = resolveNotificationTarget(newest.type);
              showLiveAlert({
                title: newest.title,
                message: newest.message,
                type: target.toastType,
                route: target.route,
                actionLabel: target.actionLabel,
              });
            }
          }
        }

        if (lenderRes.status === "fulfilled" && Array.isArray(lenderRes.value)) {
          const count = lenderRes.value.filter((b) => {
            const st = String(b.status || "").toUpperCase();
            return !LENDER_EXCLUDED_STATUSES.has(st) && LENDER_ACTIONABLE_STATUSES.has(st);
          }).length;
          setActionableRequestsCount(count);
        }

        if (renterRes.status === "fulfilled" && Array.isArray(renterRes.value)) {
          const count = renterRes.value.filter((b) =>
            BORROWER_ACTIONABLE_STATUSES.has(String(b.status || "").toUpperCase())
          ).length;
          setActionableRentalsCount(count);
        }
      } finally {
        refreshInFlightRef.current = false;
      }
    },
    [showLiveAlert]
  );

  useEffect(() => {
    const syncAuthUser = (sessionUser) => {
      const nextId = sessionUser?.id || null;
      if (activeUserIdRef.current === nextId && nextId) {
        return;
      }
      activeUserIdRef.current = nextId;
      setUser(sessionUser ?? null);
      baselineReadyRef.current = false;
      seenNotificationIdsRef.current.clear();

      if (nextId) {
        refreshAll(nextId, { notifyOnNew: false });
        if (typeof Notification !== "undefined" && Notification.permission === "default") {
          Notification.requestPermission().catch(() => {});
        }
      } else {
        setLiveToast(null);
        setUnreadNotificationsCount(0);
        setActionableRequestsCount(0);
        setActionableRentalsCount(0);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      syncAuthUser(session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      syncAuthUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, [refreshAll]);

  useEffect(() => {
    if (!user?.id) return undefined;

    const channel = supabase
      .channel(`global-live-badges-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${user.id}`,
        },
        (payload) => {
          if (payload?.eventType === "INSERT" && payload?.new) {
            const row = payload.new;
            if (row.notification_id != null && !seenNotificationIdsRef.current.has(row.notification_id)) {
              seenNotificationIdsRef.current.add(row.notification_id);
              const target = resolveNotificationTarget(row.type);
              showLiveAlert({
                title: row.title,
                message: row.message,
                type: target.toastType,
                route: target.route,
                actionLabel: target.actionLabel,
              });
            }
          }
          refreshAll(user.id, { notifyOnNew: false });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bookings",
          filter: `lender_id=eq.${user.id}`,
        },
        (payload) => {
          invalidateRequestsCache();
          refreshAll(user.id, { notifyOnNew: true });
          window.dispatchEvent(new Event("lendly:bookings-synced"));

          if (payload?.eventType === "INSERT") {
            showLiveAlert({
              title: "New Rental Request",
              message: `Incoming request #${payload.new?.booking_id || ""} received for your listing.`,
              type: "info",
              route: "/rental-requests",
              actionLabel: "Review Request →",
            });
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "bookings",
          filter: `renter_id=eq.${user.id}`,
        },
        (payload) => {
          refreshAll(user.id, { notifyOnNew: true });
          window.dispatchEvent(new Event("lendly:bookings-synced"));

          if (payload?.eventType === "UPDATE" && payload?.new?.status && payload?.old?.status !== payload?.new?.status) {
            const st = String(payload.new.status).toUpperCase();
            if (st === "APPROVED") {
              showLiveAlert({
                title: "Request Approved!",
                message: `Booking #${payload.new.booking_id} was approved. Complete checkout in My Rentals.`,
                type: "success",
                route: "/my-rentals",
                actionLabel: "Pay Now →",
              });
            } else if (st === "IN_USE" || st === "ACTIVE") {
              showLiveAlert({
                title: "Pickup Handover Verified",
                message: `Booking #${payload.new.booking_id} is now active.`,
                type: "info",
                route: "/my-rentals",
                actionLabel: "View Rental →",
              });
            } else if (st === "COMPLETED") {
              showLiveAlert({
                title: "Return Completed",
                message: `Booking #${payload.new.booking_id} return inspection completed.`,
                type: "success",
                route: "/my-rentals",
                actionLabel: "View Summary →",
              });
            }
          }
        }
      )
      .subscribe();

    const handleLocalSync = () => {
      refreshAll(user.id, { notifyOnNew: false });
    };
    window.addEventListener("lendly:notifications-updated", handleLocalSync);
    window.addEventListener("lendly:bookings-updated", handleLocalSync);

    const pollTimer = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        refreshAll(user.id, { notifyOnNew: true });
      }
    }, 20000);

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener("lendly:notifications-updated", handleLocalSync);
      window.removeEventListener("lendly:bookings-updated", handleLocalSync);
      supabase.removeChannel(channel);
    };
  }, [user?.id, refreshAll, showLiveAlert]);

  return (
    <NotificationContext.Provider
      value={{
        user,
        unreadNotificationsCount,
        actionableRequestsCount,
        actionableRentalsCount,
        refreshAll,
      }}
    >
      {children}
      <InnovativeToast notification={liveToast} onClose={() => setLiveToast(null)} />
    </NotificationContext.Provider>
  );
}

export function useNotificationsContext() {
  return useContext(NotificationContext);
}
