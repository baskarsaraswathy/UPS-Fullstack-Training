import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getAdminClaims, getApiErrorMessage } from "../../services/api";
import {
  AdminTableSkeleton,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHeader,
  StatusBadge,
  Toolbar,
  formatINR,
} from "../../components/admin/AdminUI";

const OPEN_STATUSES = new Set(["PENDING", "UNDER_REVIEW"]);

function getClaimStatus(row) {
  return String(row?.claim?.status || "PENDING").toUpperCase();
}

function AdminDashboardPage() {
  const navigate = useNavigate();
  const [allClaims, setAllClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterTab, setFilterTab] = useState("OPEN");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState("created");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);

  const loadClaims = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getAdminClaims("ALL");
      setAllClaims(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(getApiErrorMessage(err, "Unable to load damage claims."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  const counts = useMemo(() => {
    let open = 0;
    let underReview = 0;
    let pending = 0;
    let aiDrafted = 0;
    let submitted = 0;
    for (const row of allClaims) {
      const st = getClaimStatus(row);
      if (st === "AI_DRAFTED") {
        aiDrafted++;
        continue;
      }
      submitted++;
      if (OPEN_STATUSES.has(st)) open++;
      if (st === "UNDER_REVIEW") underReview++;
      if (st === "PENDING") pending++;
    }
    return { open, underReview, pending, submitted, aiDrafted };
  }, [allClaims]);

  const tabs = useMemo(
    () => [
      { id: "OPEN", label: "Contested / Open", count: counts.open },
      { id: "UNDER_REVIEW", label: "Under Review", count: counts.underReview },
      { id: "PENDING", label: "Pending", count: counts.pending },
      { id: "ALL", label: "All Claims", count: counts.submitted },
      { id: "AI_DRAFTED", label: "AI Drafted", count: counts.aiDrafted },
    ],
    [counts]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allClaims.filter((row) => {
      const st = getClaimStatus(row);
      if (filterTab === "OPEN" && !OPEN_STATUSES.has(st)) return false;
      if (filterTab === "UNDER_REVIEW" && st !== "UNDER_REVIEW") return false;
      if (filterTab === "PENDING" && st !== "PENDING") return false;
      if (filterTab === "ALL" && st === "AI_DRAFTED") return false;
      if (filterTab === "AI_DRAFTED" && st !== "AI_DRAFTED") return false;

      if (!q) return true;
      const claimId = String(row?.claim?.damageId || "");
      const itemName = String(row?.item?.itemName || "").toLowerCase();
      const owner = String(row?.ownerName || "").toLowerCase();
      const borrower = String(row?.borrowerName || "").toLowerCase();
      return (
        claimId.includes(q) ||
        itemName.includes(q) ||
        owner.includes(q) ||
        borrower.includes(q)
      );
    });
  }, [allClaims, filterTab, search]);

  const sortedRows = useMemo(() => {
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      let va;
      let vb;
      switch (sortKey) {
        case "claimId":
          va = Number(a?.claim?.damageId || 0);
          vb = Number(b?.claim?.damageId || 0);
          break;
        case "claimed":
          va = Number(a?.claim?.claimedAmount ?? a?.claim?.damageCost ?? 0);
          vb = Number(b?.claim?.claimedAmount ?? b?.claim?.damageCost ?? 0);
          break;
        case "deposit":
          va = Number(a?.heldDepositAmount ?? a?.depositAmount ?? 0);
          vb = Number(b?.heldDepositAmount ?? b?.depositAmount ?? 0);
          break;
        case "status":
          va = getClaimStatus(a);
          vb = getClaimStatus(b);
          break;
        default:
          va = new Date(a?.claim?.reportedAt || 0).getTime();
          vb = new Date(b?.claim?.reportedAt || 0).getTime();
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

  const columns = [
    {
      key: "claimId",
      label: "Claim #",
      sortable: true,
      render: (r) => <strong>#{r?.claim?.damageId}</strong>,
    },
    {
      key: "item",
      label: "Item",
      render: (r) => {
        const label = r?.item?.itemName || `Booking #${r?.claim?.bookingId}`;
        return (
          <span className="adm-cell-truncate" title={label}>
            {label}
          </span>
        );
      },
    },
    {
      key: "owner",
      label: "Owner",
      render: (r) => (
        <span className="adm-cell-truncate" style={{ maxWidth: "110px" }} title={r?.ownerName || ""}>
          {r?.ownerName || "—"}
        </span>
      ),
    },
    {
      key: "borrower",
      label: "Borrower",
      render: (r) => (
        <span className="adm-cell-truncate" style={{ maxWidth: "110px" }} title={r?.borrowerName || ""}>
          {r?.borrowerName || "—"}
        </span>
      ),
    },
    {
      key: "claimed",
      label: "Claimed",
      align: "right",
      sortable: true,
      render: (r) => formatINR(r?.claim?.claimedAmount ?? r?.claim?.damageCost ?? 0),
    },
    {
      key: "deposit",
      label: "Deposit held",
      align: "right",
      sortable: true,
      render: (r) => formatINR(r?.heldDepositAmount ?? r?.depositAmount ?? 0),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (r) => <StatusBadge status={getClaimStatus(r)} />,
    },
    {
      key: "created",
      label: "Created",
      sortable: true,
      render: (r) =>
        r?.claim?.reportedAt
          ? new Date(r.claim.reportedAt).toLocaleDateString("en-IN")
          : "—",
    },
    {
      key: "action",
      label: "Action",
      render: (r) => (
        <button
          type="button"
          className="workflow-button secondary sm"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/admin/claims/${r?.claim?.damageId}`);
          }}
        >
          Inspect
        </button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Dispute Overview"
        description="Review condition evidence, borrower responses, and finalize deposit settlements."
      />

      <div className="adm-kpi-grid">
        <KpiCard label="Open Disputes" value={counts.open} hint="Pending & under review" />
        <KpiCard label="Under Review" value={counts.underReview} hint="All time" />
        <KpiCard label="Awaiting Review" value={counts.pending} hint="Pending action" />
        <KpiCard
          label="Submitted Claims"
          value={counts.submitted}
          hint="All time (excludes AI drafts)"
        />
      </div>

      <Toolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search by claim #, item, owner, or borrower..."
        tabs={tabs}
        activeTab={filterTab}
        onTabChange={(tab) => {
          setFilterTab(tab);
          setPage(1);
        }}
      />

      {loading && <AdminTableSkeleton rows={6} />}
      {!loading && error && <ErrorState message={error} onRetry={loadClaims} />}
      {!loading && !error && (
        <DataTable
          columns={columns}
          rows={sortedRows}
          rowKey={(r) => r?.claim?.damageId}
          sortKey={sortKey}
          sortDir={sortDir}
          onSort={handleSort}
          page={page}
          pageSize={20}
          onPageChange={setPage}
          onRowClick={(r) => navigate(`/admin/claims/${r?.claim?.damageId}`)}
          emptyState={
            <EmptyState
              title="No damage claims match this filter"
              description="Try switching status tabs or clearing your search query."
            />
          }
        />
      )}
    </>
  );
}

export default AdminDashboardPage;
