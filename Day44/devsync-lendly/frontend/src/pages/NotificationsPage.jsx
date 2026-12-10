import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import InnovativeToast from "../components/InnovativeNotification";
import { WorkflowListSkeleton } from "../components/SkeletonLoader";
import {
  IconAlertTriangle,
  IconBell,
  IconCheck,
  IconClock,
  IconCreditCard,
  IconPackage,
  IconRepeat,
  IconStar,
  IconX,
} from "../components/Icons";
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  getApiErrorMessage,
} from "../services/api";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import "./NotificationsPage.css";

function NotificationsPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [userId, setUserId] = useState(null);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);

  const fetchNotifications = useCallback(async (showSkeleton = false) => {
    try {
      if (showSkeleton) setLoading(true);
      setError("");

      const { data } = await supabase.auth.getSession();
      const activeUserId = data.session?.user?.id || null;
      setUserId(activeUserId);
      if (!activeUserId) {
        setError("Please log in to see your notifications.");
        return;
      }

      const notificationsData = await getNotifications(activeUserId);
      setNotifications(Array.isArray(notificationsData) ? notificationsData : []);
    } catch (err) {
      console.error("Error fetching notifications:", err);
      setError(getApiErrorMessage(err, "Unable to load notifications."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications(true);
  }, [fetchNotifications]);

  useRealtimeSync({
    channelName: `notifications-page-${userId || "anon"}`,
    enabled: Boolean(userId),
    subscriptions: userId
      ? [{ table: "notifications", filter: `recipient_id=eq.${userId}` }]
      : [],
    onSync: () => fetchNotifications(false),
    pollIntervalMs: 20000,
  });

  const handleMarkAllRead = async () => {
    try {
      if (!userId) return;

      await markAllNotificationsRead(userId);
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      window.dispatchEvent(new Event("lendly:notifications-updated"));
      setToast({
        type: "success",
        title: "All Caught Up",
        message: "All notifications have been marked as read.",
      });
    } catch (err) {
      setToast({
        type: "error",
        title: "Action Failed",
        message: getApiErrorMessage(err, "Unable to mark notifications as read."),
      });
    }
  };

  const handleMarkSingleRead = async (notificationId) => {
    try {
      await markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) =>
          n.notificationId === notificationId ? { ...n, isRead: true } : n
        )
      );
      window.dispatchEvent(new Event("lendly:notifications-updated"));
    } catch (err) {
      console.error("Error marking notification as read:", err);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const visibleNotifications =
    filter === "UNREAD" ? notifications.filter((n) => !n.isRead) : notifications;

  const getNotificationIcon = (type) => {
    switch (String(type || "").toUpperCase()) {
      case "RENTAL_REQUEST":
        return <IconPackage size={18} />;

      case "REQUEST_APPROVED":
        return <IconCheck size={18} />;

      case "REQUEST_REJECTED":
        return <IconX size={18} />;

      case "PAYMENT":
        return <IconCreditCard size={18} />;

      case "RENTAL_REMINDER":
        return <IconClock size={18} />;

      case "RETURN":
      case "RETURN_INITIATED":
        return <IconRepeat size={18} />;

      case "REVIEW":
        return <IconStar size={18} filled={false} />;

      case "AI_DAMAGE_DETECTED":
        return <IconAlertTriangle size={18} />;

      default:
        return <IconBell size={18} />;
    }
  };

  const getNotificationRoute = (type) => {
    switch (String(type || "").toUpperCase()) {
      case "RENTAL_REQUEST":
      case "RETURN":
      case "RETURN_INITIATED":
      case "AI_DAMAGE_DETECTED":
      case "PAYMENT":
        return "/rental-requests";
      case "REQUEST_APPROVED":
      case "REQUEST_REJECTED":
      case "ITEM_HANDED_OVER":
      case "DEPOSIT_RELEASED":
        return "/my-rentals";
      default:
        return "/my-rentals";
    }
  };

  const getDayGroupLabel = (dateValue) => {
    if (!dateValue) return "Earlier";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return "Earlier";

    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const sameDay = (a, b) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    if (sameDay(d, today)) return "Today";
    if (sameDay(d, yesterday)) return "Yesterday";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const groupedNotifications = visibleNotifications.reduce((acc, item) => {
    const label = getDayGroupLabel(item.createdAt);
    if (!acc[label]) acc[label] = [];
    acc[label].push(item);
    return acc;
  }, {});
  const formatDate = (date) => {
    if (!date) {
      return "";
    }

    return new Date(date).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="notifications-page">
      <Navbar />
      <InnovativeToast notification={toast} onClose={() => setToast(null)} />

      <div className="notifications-breadcrumb">
        <Link to="/">Home</Link>
        <span>/</span>
        <span>Notifications</span>
      </div>

      <section className="notifications-header">
        <div>
          <h1>Notifications</h1>
          <p>
            Stay updated with your rentals, requests,
            payments and product activities.
          </p>
        </div>

        {notifications.length > 0 && (
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="mark-all-button"
              style={{
                background: filter === "ALL" ? "#0b67b2" : "#e2e8f0",
                color: filter === "ALL" ? "#fff" : "#334155",
              }}
              onClick={() => setFilter("ALL")}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              className="mark-all-button"
              style={{
                background: filter === "UNREAD" ? "#0b67b2" : "#e2e8f0",
                color: filter === "UNREAD" ? "#fff" : "#334155",
              }}
              onClick={() => setFilter("UNREAD")}
            >
              Unread ({unreadCount})
            </button>
            {unreadCount > 0 && (
              <button className="mark-all-button" onClick={handleMarkAllRead}>
                Mark all as read
              </button>
            )}
          </div>
        )}
      </section>

      <main className="notifications-container">

        {loading && <WorkflowListSkeleton count={4} />}

        {!loading && error && (
          <div className="notifications-message error-message">
            <h2>Something went wrong</h2>
            <p>{error}</p>
          </div>
        )}

        {!loading &&
          !error &&
          notifications.length === 0 && (
            <div className="notifications-empty">
              <div className="empty-icon" aria-hidden="true">
                <IconBell size={20} />
              </div>

              <h2>No Notifications</h2>

              <p>
                You don't have any notifications right now.
                We'll notify you when there is new activity.
              </p>

              <Link
                to="/products"
                className="browse-products-button"
              >
                Browse Products
              </Link>
            </div>
          )}

        {!loading &&
          !error &&
          visibleNotifications.length > 0 && (
            <div className="notifications-groups">
              {Object.entries(groupedNotifications).map(([dayLabel, groupItems]) => (
                <section key={dayLabel} className="notifications-day-group">
                  <h2 className="notifications-day-heading">{dayLabel}</h2>
                  <div className="notifications-list">
                    {groupItems.map((notification) => {
                      const targetRoute = getNotificationRoute(notification.type);

                      return (
                        <div
                          key={notification.notificationId}
                          role="button"
                          tabIndex={0}
                          className={
                            notification.isRead
                              ? "notification-card"
                              : "notification-card unread"
                          }
                          onClick={() => {
                            if (!notification.isRead) {
                              handleMarkSingleRead(notification.notificationId);
                            }
                            navigate(targetRoute);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              if (!notification.isRead) {
                                handleMarkSingleRead(notification.notificationId);
                              }
                              navigate(targetRoute);
                            }
                          }}
                          style={{ cursor: "pointer" }}
                        >
                          <div className="notification-icon icon-tile-40" aria-hidden="true">
                            {getNotificationIcon(notification.type)}
                          </div>

                          <div className="notification-content">
                            <div className="notification-title-row">
                              <h3>{notification.title}</h3>

                              {!notification.isRead && (
                                <span className="unread-dot" aria-label="Unread" />
                              )}
                            </div>

                            <p className="notification-message">
                              {notification.message}
                            </p>

                            <div className="notification-meta-row">
                              <span className="notification-time">
                                {formatDate(notification.createdAt)}
                              </span>
                              {notification.bookingId && (
                                <Link
                                  to={targetRoute}
                                  className="notification-booking-link"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  Booking #{notification.bookingId} &rarr;
                                </Link>
                              )}
                              {!notification.isRead && (
                                <button
                                  type="button"
                                  className="notification-mark-read-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMarkSingleRead(notification.notificationId);
                                  }}
                                >
                                  Mark as read
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

      </main>

      <Footer />
    </div>
  );
}

export default NotificationsPage;