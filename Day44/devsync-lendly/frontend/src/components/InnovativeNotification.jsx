import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconCheck, IconX, IconAlertTriangle } from "./Icons";
import "./InnovativeNotification.css";

export function InnovativeToast({
  notification,
  onClose,
  duration = 5000,
}) {
  const [progress, setProgress] = useState(100);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!notification) return;

    setProgress(100);
    const startTime = Date.now();
    let closed = false;
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / duration) * 100);
      setProgress(remaining);

      if (elapsed >= duration && !closed) {
        closed = true;
        clearInterval(interval);
        onCloseRef.current?.();
      }
    }, 25);

    return () => clearInterval(interval);
  }, [notification, duration]);

  if (!notification) return null;

  const { type = "success", title, message, actionLabel, onAction } = notification;

  const iconByType = {
    success: <IconCheck size={18} />,
    error: <IconX size={18} />,
    warning: <IconAlertTriangle size={18} />,
    info: <IconCheck size={18} />,
  };

  const handleCardClick = () => {
    if (onAction) {
      onAction();
      onClose?.();
    }
  };

  const toastContent = (
    <div className={`innovative-toast-container ${type}`} role="alert">
      <div
        className={`innovative-toast-card${onAction ? " clickable" : ""}`}
        onClick={onAction ? handleCardClick : undefined}
      >
        <div className={`toast-icon-wrapper ${type}`}>
          {iconByType[type] || <IconCheck size={18} />}
        </div>
        <div className="toast-content">
          {title && <h4 className="toast-title">{title}</h4>}
          <p className="toast-message">{message}</p>
          {onAction && (
            <button
              type="button"
              className="toast-action-link"
              onClick={(e) => {
                e.stopPropagation();
                handleCardClick();
              }}
            >
              {actionLabel || "View details →"}
            </button>
          )}
        </div>
        <button
          type="button"
          className="toast-close-btn"
          onClick={(e) => {
            e.stopPropagation();
            onClose?.();
          }}
          title="Dismiss notification"
        >
          <IconX size={14} />
        </button>
        <div
          className="toast-progress-bar"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(toastContent, document.body)
    : toastContent;
}

export default InnovativeToast;
