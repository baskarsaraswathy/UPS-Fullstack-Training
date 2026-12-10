import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  getAdminPayouts,
  getAdminReconciliation,
  markAdminPayoutSent,
  getApiErrorMessage,
} from "../../services/api";
import { IconCheck, IconCopy } from "../../components/Icons";
import InnovativeToast from "../../components/InnovativeNotification";
import {
  AdminTableSkeleton,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHeader,
  StatusBadge,
  Toolbar,
  formatINR,
} from "../../components/admin/AdminUI";

function getPayoutStatus(row) {
  const p = row?.payout || {};
  const st = String(p.status || "PENDING").toUpperCase();
  if (st !== "PENDING" && String(p.referenceNo || "").startsWith("AUTO-RFD-")) {
    return "AUTO_INITIATED";
  }
  return st;
}

function AdminPayoutsPage() {
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [allPayouts, setAllPayouts] = useState([]);
  const [recon, setRecon] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sortKey, setSortKey] = useState("date");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);

  const [copiedId, setCopiedId] = useState(null);
  const [toast, setToast] = useState(null);

  const [markingRow, setMarkingRow] = useState(null);
  const [refInput, setRefInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [payoutRows, reconSummary] = await Promise.all([
        getAdminPayouts("ALL"),
        getAdminReconciliation(),
      ]);
      setAllPayouts(Array.isArray(payoutRows) ? payoutRows : []);
      setRecon(reconSummary);
    } catch (err) {
      setError(getApiErrorMessage(err, "Unable to load payouts & reconciliation."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    let pending = 0;
    let sent = 0;
    for (const row of allPayouts) {
      const st = String(row?.payout?.status || "").toUpperCase();
      if (st === "PENDING") pending++;
      else if (st === "SENT") sent++;
    }
    return { pending, sent, all: allPayouts.length };
  }, [allPayouts]);

  const tabs = useMemo(
    () => [
      { id: "PENDING", label: "Pending", count: counts.pending },
      { id: "SENT", label: "Sent", count: counts.sent },
      { id: "ALL", label: "All", count: counts.all },
    ],
    [counts]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPayouts.filter((row) => {
      const p = row?.payout || {};
      const st = String(p.status || "").toUpperCase();
      if (statusFilter !== "ALL" && st !== statusFilter) return false;
      if (!q) return true;
      return (
        String(p.bookingId || "").includes(q) ||
        String(row?.recipientName || "").toLowerCase().includes(q) ||
        String(row?.itemName || "").toLowerCase().includes(q) ||
        String(p.referenceNo || "").toLowerCase().includes(q)
      );
    });
  }, [allPayouts, statusFilter, search]);

  const sortedRows = useMemo(() => {
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      const pa = a?.payout || {};
      const pb = b?.payout || {};
      let va;
      let vb;
      switch (sortKey) {
        case "booking":
          va = Number(pa.bookingId || 0);
          vb = Number(pb.bookingId || 0);
          break;
        case "amount":
          va = Number(pa.amount || 0);
          vb = Number(pb.amount || 0);
          break;
        case "status":
          va = String(pa.status || "");
          vb = String(pb.status || "");
          break;
        default:
          va = new Date(pa.sentAt || pa.createdAt || 0).getTime();
          vb = new Date(pb.sentAt || pb.createdAt || 0).getTime();
      }
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return copy;
  }, [filteredRows, sortKey, sortDir]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(1);
  };

  const handleCopy = async (e, id, text) => {
    e.stopPropagation();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleConfirmMarkSent = async () => {
    const p = markingRow?.payout;
    if (!p?.payoutId) return;
    try {
      setSubmitting(true);
      await markAdminPayoutSent(p.payoutId, {
        referenceNo: refInput.trim() || undefined,
        note: noteInput.trim() || undefined,
      });
      setMarkingRow(null);
      setRefInput("");
      setNoteInput("");
      setToast({
        type: "success",
        title: "Payout Marked Sent",
        message: `Payout #${p.payoutId} updated.`,
      });
      await loadData();
    } catch (err) {
      setToast({
        type: "error",
        title: "Update Failed",
        message: getApiErrorMessage(err, "Failed to mark payout as sent."),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const columns = [
    {
      key: "booking",
      label: "Booking",
      sortable: true,
      render: (r) => (
        <div>
          <strong>#{r?.payout?.bookingId}</strong>
          <div style={{ fontSize: "12px", color: "var(--muted)" }}>
            {r?.itemName || "—"}
          </div>
        </div>
      ),
    },
    {
      key: "owner",
      label: "Owner / Recipient",
      render: (r) => (
        <div>
          <span>{r?.recipientName || "User"}</span>
          {r?.recipientMobile && (
            <div style={{ fontSize: "12px", color: "var(--muted)" }}>{r.recipientMobile}</div>
          )}
        </div>
      ),
    },
    {
      key: "upi",
      label: "Payout UPI ID",
      render: (r) => {
        const upiOrRef = r?.payoutUpiId || r?.payout?.referenceNo;
        const pid = r?.payout?.payoutId;
        if (!upiOrRef) return <span style={{ color: "var(--muted)" }}>Not on file</span>;
        return (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <span className="adm-num" style={{ fontSize: "12px" }}>{upiOrRef}</span>
            <button
              type="button"
              className="adm-copy-btn"
              onClick={(e) => handleCopy(e, pid, upiOrRef)}
              aria-label={`Copy ${upiOrRef}`}
            >
              {copiedId === pid ? <IconCheck size={12} /> : <IconCopy size={12} />}
              {copiedId === pid ? "Copied" : "Copy"}
            </button>
          </div>
        );
      },
    },
    {
      key: "rent",
      label: "Rent",
      align: "right",
      render: (r) => formatINR(r?.rentAmount ?? 0),
    },
    {
      key: "fee",
      label: "Platform fee",
      align: "right",
      render: (r) => formatINR(r?.platformFee ?? 0),
    },
    {
      key: "amount",
      label: "Net payout",
      align: "right",
      sortable: true,
      render: (r) => <strong>{formatINR(r?.payout?.amount || 0)}</strong>,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (r) => <StatusBadge status={getPayoutStatus(r)} />,
    },
    {
      key: "date",
      label: "Date",
      sortable: true,
      render: (r) => {
        const d = r?.payout?.sentAt || r?.payout?.createdAt;
        return d ? new Date(d).toLocaleDateString("en-IN") : "—";
      },
    },
    {
      key: "action",
      label: "Action",
      render: (r) => {
        const isPending = String(r?.payout?.status || "").toUpperCase() === "PENDING";
        if (!isPending) return <span style={{ color: "var(--muted)", fontSize: "12px" }}>Completed</span>;
        return (
          <button
            type="button"
            className="workflow-button success sm"
            onClick={(e) => {
              e.stopPropagation();
              setMarkingRow(r);
              setRefInput("");
              setNoteInput("");
            }}
          >
            Mark sent
          </button>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Payouts & Reconciliation"
        description="Track pending settlements, completed payouts, and platform fee totals."
      />

      {recon && (
        <div className="adm-kpi-grid">
          <KpiCard label="Rent Collected" value={formatINR(recon.rentCollected)} hint="All time" />
          <KpiCard
            label="Platform Fees (5%)"
            value={formatINR(recon.platformFeeCollected)}
            hint="All time"
          />
          <KpiCard
            label="Deposits Collected"
            value={formatINR(recon.depositsCollected)}
            hint="All time"
          />
          <KpiCard
            label={`Pending Payouts (${recon.pendingPayoutCount ?? 0})`}
            value={formatINR(recon.pendingPayoutTotal)}
            hint="Awaiting transfer"
          />
          <KpiCard
            label={`Sent Payouts (${recon.sentPayoutCount ?? 0})`}
            value={formatINR(recon.sentPayoutTotal)}
            hint="All time"
          />
          <KpiCard label="Open Claims" value={recon.openClaimsCount ?? 0} hint="Active disputes" />
        </div>
      )}

      <Toolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search by booking #, item, recipient, or reference..."
        tabs={tabs}
        activeTab={statusFilter}
        onTabChange={(st) => {
          setStatusFilter(st);
          setPage(1);
        }}
      />

      {loading && <AdminTableSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={loadData} />}
      {!loading && !error && (
        <DataTable
          columns={columns}
          rows={sortedRows}
          rowKey={(r) => r?.payout?.payoutId}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={handleSort}
          page={page}
          pageSize={20}
          onPageChange={setPage}
          emptyState={
            <EmptyState
              title="No payouts match this filter"
              description="Try switching tabs or clearing your search query."
            />
          }
        />
      )}

      <ConfirmDialog
        open={Boolean(markingRow)}
        title="Confirm Payout Transfer"
        message={
          markingRow
            ? `Mark ${formatINR(markingRow.payout?.amount)} payout to ${
                markingRow.recipientName || "recipient"
              } as sent.`
            : ""
        }
        details={
          markingRow && (
            <div style={{ display: "grid", gap: "10px", fontWeight: 400 }}>
              <label className="adm-field">
                Bank / UPI Reference No. (required)
                <input
                  type="text"
                  placeholder="e.g. UTR123456789"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value)}
                  disabled={submitting}
                />
              </label>
              <label className="adm-field">
                Transfer Note
                <input
                  type="text"
                  placeholder="Optional note"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  disabled={submitting}
                />
              </label>
            </div>
          )
        }
        confirmLabel="Mark as Sent"
        confirmVariant="success"
        loading={submitting}
        onConfirm={handleConfirmMarkSent}
        onCancel={() => setMarkingRow(null)}
      />

      <InnovativeToast notification={toast} onClose={() => setToast(null)} />
    </>
  );
}

export default AdminPayoutsPage;
