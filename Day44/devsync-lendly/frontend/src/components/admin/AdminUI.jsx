import React, { useEffect } from "react";
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconSearch,
  IconX,
} from "../Icons";

export function formatINR(value) {
  const num = Number(value || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

export function PageHeader({ title, description, actions }) {
  return (
    <header className="adm-page-header">
      <div className="adm-page-header-text">
        <h1>{title}</h1>
        {description && <p className="adm-page-desc">{description}</p>}
      </div>
      {actions && <div className="adm-page-actions">{actions}</div>}
    </header>
  );
}

export function KpiCard({ label, value, hint }) {
  return (
    <div className="adm-kpi-card">
      <span className="adm-kpi-label">{label}</span>
      <strong className="adm-kpi-value">{value}</strong>
      {hint && <span className="adm-kpi-hint">{hint}</span>}
    </div>
  );
}

const STATUS_META = {
  PENDING: { label: "Pending", tone: "amber" },
  UNDER_REVIEW: { label: "Under review", tone: "blue" },
  APPROVED: { label: "Approved", tone: "green" },
  PARTIALLY_APPROVED: { label: "Partially approved", tone: "teal" },
  REJECTED: { label: "Rejected", tone: "red" },
  WITHDRAWN: { label: "Withdrawn", tone: "grey" },
  AI_DRAFTED: { label: "AI drafted", tone: "purple" },
  DISMISSED: { label: "Dismissed", tone: "grey" },
  SENT: { label: "Sent", tone: "green" },
  AUTO_INITIATED: { label: "Auto initiated", tone: "teal" },
  FAILED: { label: "Failed", tone: "red" },
};

export function StatusBadge({ status, labelOverride }) {
  const key = String(status || "PENDING").toUpperCase();
  const meta = STATUS_META[key] || {
    label: key.replace(/_/g, " "),
    tone: "grey",
  };
  return (
    <span className={`adm-status-badge tone-${meta.tone}`}>
      <span className="adm-status-dot" aria-hidden="true" />
      <span>{labelOverride || meta.label}</span>
    </span>
  );
}

export function Toolbar({
  search = "",
  onSearchChange,
  searchPlaceholder = "Search...",
  tabs = [],
  activeTab,
  onTabChange,
}) {
  return (
    <div className="adm-toolbar">
      {typeof onSearchChange === "function" && (
        <div className="adm-search-wrap">
          <IconSearch size={16} className="adm-search-icon" />
          <input
            type="search"
            className="adm-search-input"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          {search && (
            <button
              type="button"
              className="adm-search-clear"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
            >
              <IconX size={14} />
            </button>
          )}
        </div>
      )}

      {tabs.length > 0 && (
        <div className="adm-tabs" role="tablist" aria-label="Status filters">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`adm-tab ${isActive ? "active" : ""}`}
                onClick={() => onTabChange?.(tab.id)}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" && (
                  <span className="adm-tab-count">({tab.count})</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EmptyState({ title = "Nothing to show", description, action }) {
  return (
    <div className="adm-state-box">
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action && <div className="adm-state-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = "Something went wrong.", onRetry }) {
  return (
    <div className="adm-state-box adm-state-error" role="alert">
      <IconAlertTriangle size={22} />
      <h3>Unable to load data</h3>
      <p>{message}</p>
      {typeof onRetry === "function" && (
        <button type="button" className="workflow-button secondary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function AdminTableSkeleton({ rows = 6 }) {
  return (
    <div className="adm-skeleton-wrap" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="adm-skeleton-row ui-skeleton" />
      ))}
    </div>
  );
}

export function DataTable({
  columns,
  rows,
  rowKey,
  sortKey,
  sortDir = "desc",
  onSort,
  onRowClick,
  page = 1,
  pageSize = 20,
  onPageChange,
  emptyState,
}) {
  if (!rows || rows.length === 0) {
    return emptyState || <EmptyState title="No matching records" />;
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pagedRows = rows.slice(startIdx, startIdx + pageSize);

  return (
    <div className="adm-table-card">
      <div className="adm-table-scroll">
        <table className="adm-table">
          <thead>
            <tr>
              {columns.map((col) => {
                const isSorted = sortKey && sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    className={`${col.align === "right" ? "is-right" : ""} ${
                      col.sortable ? "is-sortable" : ""
                    }`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        className="adm-sort-btn"
                        onClick={() => onSort?.(col.key)}
                      >
                        <span>{col.label}</span>
                        {isSorted &&
                          (sortDir === "asc" ? (
                            <IconChevronUp size={13} />
                          ) : (
                            <IconChevronDown size={13} />
                          ))}
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pagedRows.map((row, idx) => {
              const key = typeof rowKey === "function" ? rowKey(row) : row?.[rowKey] ?? idx;
              const clickable = typeof onRowClick === "function";
              return (
                <tr
                  key={key}
                  className={clickable ? "is-clickable" : ""}
                  tabIndex={clickable ? 0 : undefined}
                  onClick={clickable ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    clickable
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${col.align === "right" ? "is-right adm-num" : ""}`}
                    >
                      {col.render ? col.render(row) : row?.[col.key] ?? "—"}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="adm-pagination">
          <span className="adm-pagination-info">
            Showing {startIdx + 1}–{Math.min(startIdx + pageSize, rows.length)} of {rows.length}
          </span>
          <div className="adm-pagination-btns">
            <button
              type="button"
              className="workflow-button secondary sm"
              disabled={safePage <= 1}
              onClick={() => onPageChange?.(safePage - 1)}
            >
              Previous
            </button>
            <span className="adm-pagination-page">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              className="workflow-button secondary sm"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange?.(safePage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  details,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  loading = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !loading) onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const btnClass =
    confirmVariant === "danger"
      ? "workflow-button danger-solid"
      : confirmVariant === "success"
      ? "workflow-button success"
      : "workflow-button";

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel?.();
      }}
    >
      <div className="modal-card innovative" style={{ maxWidth: "460px" }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={onCancel}
          disabled={loading}
          aria-label="Close confirmation"
        >
          <IconX size={16} />
        </button>

        <h2 id="adm-confirm-title" style={{ margin: "0 0 8px", fontSize: "18px" }}>
          {title}
        </h2>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: "14px", lineHeight: 1.5 }}>
          {message}
        </p>

        {details && <div className="adm-confirm-details">{details}</div>}

        <div className="modal-actions" style={{ marginTop: "24px" }}>
          <button
            type="button"
            className="workflow-button secondary"
            onClick={onCancel}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className={btnClass}
            onClick={onConfirm}
            disabled={loading}
          >
            <IconCheck size={14} />
            {loading ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
