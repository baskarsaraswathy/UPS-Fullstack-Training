import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { getAdminClaims } from "../../services/api";
import ThemeToggle from "../../components/ThemeToggle";
import {
  IconAlertTriangle,
  IconCreditCard,
  IconShield,
  IconX,
} from "../../components/Icons";
import "./AdminPages.css";

function getBreadcrumbLabel(pathname) {
  if (pathname.startsWith("/admin/claims/")) {
    const id = pathname.split("/")[3] || "";
    return { section: "Damage claims", detail: `Claim #${id}` };
  }
  if (pathname.startsWith("/admin/claims")) {
    return { section: "Damage claims", detail: null };
  }
  if (pathname.startsWith("/admin/payouts")) {
    return { section: "Payouts", detail: null };
  }
  return { section: "Overview", detail: null };
}

function AdminLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [openClaimsCount, setOpenClaimsCount] = useState(0);
  const avatarRef = useRef(null);

  useEffect(() => {
    setSidebarOpen(false);
    setAvatarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onOutside = (e) => {
      if (avatarRef.current && !avatarRef.current.contains(e.target)) {
        setAvatarOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    let active = true;
    getAdminClaims("ALL")
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        const count = rows.filter((r) => {
          const st = String(r?.claim?.status || "").toUpperCase();
          return st === "PENDING" || st === "UNDER_REVIEW";
        }).length;
        setOpenClaimsCount(count);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  const crumb = useMemo(() => getBreadcrumbLabel(location.pathname), [location.pathname]);
  const displayName =
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Admin";
  const initial = String(displayName)[0]?.toUpperCase() || "A";

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/login");
  };

  return (
    <div className="adm-shell">
      <header className="adm-topbar">
        <div className="adm-topbar-left">
          <button
            type="button"
            className="adm-menu-toggle"
            aria-label={sidebarOpen ? "Close admin menu" : "Open admin menu"}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((prev) => !prev)}
          >
            {sidebarOpen ? <IconX size={18} /> : "☰"}
          </button>

          <nav className="adm-breadcrumb" aria-label="Breadcrumb">
            <Link to="/admin">Admin</Link>
            <span aria-hidden="true">/</span>
            {crumb.detail ? (
              <>
                <Link to="/admin/claims">{crumb.section}</Link>
                <span aria-hidden="true">/</span>
                <strong>{crumb.detail}</strong>
              </>
            ) : (
              <strong>{crumb.section}</strong>
            )}
          </nav>
        </div>

        <div className="adm-topbar-right">
          <Link to="/" className="adm-back-link">
            Back to Lendly
          </Link>
          <ThemeToggle />
          <div className="nav-dropdown-anchor" ref={avatarRef}>
            <button
              type="button"
              className="nav-avatar-btn"
              aria-label="Admin account menu"
              aria-expanded={avatarOpen}
              onClick={() => setAvatarOpen((prev) => !prev)}
            >
              <span className="nav-avatar-circle">{initial}</span>
            </button>
            {avatarOpen && (
              <div className="nav-dropdown-panel nav-avatar-panel" role="menu">
                <div className="nav-avatar-summary">
                  <strong className="nav-avatar-name">{displayName}</strong>
                  <span className="nav-avatar-mode">Administrator</span>
                </div>
                <Link
                  to="/profile"
                  className="nav-menu-item"
                  onClick={() => setAvatarOpen(false)}
                >
                  Profile
                </Link>
                <button
                  type="button"
                  className="nav-menu-item danger"
                  onClick={handleLogout}
                >
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="adm-body">
        <aside
          className={`adm-sidebar ${sidebarOpen ? "is-open" : ""}`}
          aria-label="Admin navigation"
        >
          <div className="adm-sidebar-heading">Admin Console</div>
          <NavLink
            to="/admin"
            end
            className={({ isActive }) => `adm-nav-item ${isActive ? "active" : ""}`}
          >
            <span className="adm-nav-item-label">
              <IconShield size={16} />
              <span>Overview</span>
            </span>
          </NavLink>
          <NavLink
            to="/admin/claims"
            className={({ isActive }) => `adm-nav-item ${isActive ? "active" : ""}`}
          >
            <span className="adm-nav-item-label">
              <IconAlertTriangle size={16} />
              <span>Damage claims</span>
            </span>
            {openClaimsCount > 0 && (
              <span className="adm-nav-badge" aria-label={`${openClaimsCount} open claims`}>
                {openClaimsCount}
              </span>
            )}
          </NavLink>
          <NavLink
            to="/admin/payouts"
            className={({ isActive }) => `adm-nav-item ${isActive ? "active" : ""}`}
          >
            <span className="adm-nav-item-label">
              <IconCreditCard size={16} />
              <span>Payouts</span>
            </span>
          </NavLink>
        </aside>

        <main className="adm-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;
