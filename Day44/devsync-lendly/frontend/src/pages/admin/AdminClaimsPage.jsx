import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getAdminClaims, getApiErrorMessage } from "../../services/api";
import {
  AdminTableSkeleton,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  Toolbar,
  formatINR,
} from "../../components/admin/AdminUI";

const STATUS_TABS = [
  { id: "ALL", label: "All" },
  { id: "PENDING", label: "Pending" },
  { id: "UNDER_REVIEW", label: "Under Review" },
  { id: "APPROVED", label: "Approved" },
  { id: "PARTIALLY_APPROVED", label: "Partially Approved" },
  { id: "REJECTED", label: "Rejected" },
  { id: "WITHDRAWN", label: "Withdrawn" },
  { id: "AI_DRAFTED", label: "AI Drafted" },
  { id: "DISMISSED", label: "Dismissed" },
];

function getClaimStatus(row) {
  return String(row?.claim?.status || "PENDING").toUpperCase();
}

function AdminClaimsPage() {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [allClaims, setAllClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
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
      setError(getApiErrorMessage(err, "Unable to load claims."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  const tabsWithCounts = useMemo(() => {
    const map = {};
    for (const row of allClaims) {
      const st = getClaimStatus(row);
      map[st] = (map[st] || 0) + 1;
    }
    return STATUS_TABS.map((t) => ({
      ...t,
      count: t.id === "ALL" ? allClaims.length : map[t.id] || 0,
    }));
  }, [allClaims]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allClaims.filter((row) => {
      const st = getClaimStatus(row);
      if (statusFilter !== "ALL" && st !== statusFilter) return false;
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
  }, [allClaims, statusFilter, search]);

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
        case "item":
          va = String(a?.item?.itemName || "").toLowerCase();
          vb = String(b?.item?.itemName || "").toLowerCase();
          break;
        case "owner":
          va = String(a?.ownerName || "").toLowerCase();
          vb = String(b?.ownerName || "").toLowerCase();
          break;
        case "borrower":
          va = String(a?.borrowerName || "").toLowerCase();
          vb = String(b?.borrowerName || "").toLowerCase();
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
      sortable: true,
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
      sortable: true,
      render: (r) => (
        <span className="adm-cell-truncate" style={{ maxWidth: "110px" }} title={r?.ownerName || ""}>
          {r?.ownerName || "—"}
        </span>
      ),
    },
    {
      key: "borrower",
      label: "Borrower",
      sortable: true,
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
          Open
        </button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Damage Claims"
        description="Search, sort, and inspect all damage claims and deposit disputes."
      />

      <Toolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search by claim #, item, owner, or borrower..."
        tabs={tabsWithCounts}
        activeTab={statusFilter}
        onTabChange={(st) => {
          setStatusFilter(st);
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
              title="No claims match this filter"
              description="Try selecting a different status tab or clearing your search."
            />
          }
        />
      )}
    </>
  );
}

export default AdminClaimsPage;
