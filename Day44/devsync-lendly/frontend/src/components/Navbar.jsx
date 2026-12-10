import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { preloadRentalRequests, invalidateRequestsCache } from "../services/rentalRequestsService";
import { getNotifications, markNotificationRead } from "../services/api";
import { useNotificationsContext } from "../context/NotificationContext";
import { useAuth } from "../context/AuthContext";
import { useMode } from "../context/ModeContext";
import { IconBell, IconChevronDown, IconPackage, IconSearch, IconX } from "./Icons";
import "./Navbar.css";
import logo from "../assets/images/logo.png";
import ThemeToggle from "./ThemeToggle";

function ModePill({ mode, interactive = false, onToggle, className = "" }) {
  const isLending = mode === "lending";
  const label = isLending ? "Lending" : "Renting";
  const classes = `mode-indicator-pill ${isLending ? "is-lending" : "is-renting"} ${className}`.trim();

  if (!interactive) {
    return (
      <span className={classes} aria-label={`Current mode: ${label}`}>
        {isLending ? <IconPackage size={14} /> : <IconSearch size={14} />}
        <span className="mode-pill-label">{label}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      onClick={onToggle}
      title={`Current mode: ${label}. Tap to switch.`}
      aria-label={`Current mode: ${label}. Tap to switch mode.`}
    >
      {isLending ? <IconPackage size={14} /> : <IconSearch size={14} />}
      <span className="mode-pill-label">{label}</span>
    </button>
  );
}

function NavBadge({ count, label }) {
  if (!count || count <= 0) return null;
  return (
    <span className="navbar-unread-badge" aria-label={label}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

function getNotificationRoute(type) {
  switch (String(type || "").toUpperCase()) {
    case "RENTAL_REQUEST":
    case "RETURN":
    case "AI_DAMAGE_DETECTED":
    case "PAYMENT":
      return "/rental-requests";
    case "REQUEST_APPROVED":
    case "REQUEST_REJECTED":
    case "ITEM_HANDED_OVER":
    case "DEPOSIT_RELEASED":
      return "/my-rentals";
    default:
      return "/notifications";
  }
}

function Navbar({ variant = "default" }) {
  const {
    user,
    unreadNotificationsCount,
    actionableRequestsCount,
    actionableRentalsCount,
    refreshAll,
  } = useNotificationsContext();
  const { mode, setMode, toggleMode } = useMode();
  const { isAdmin, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [recentNotifications, setRecentNotifications] = useState([]);
  const [loadingBell, setLoadingBell] = useState(false);

  const bellRef = useRef(null);
  const mobileBellRef = useRef(null);
  const avatarRef = useRef(null);
  const mobilePanelRef = useRef(null);
  const mobileToggleRef = useRef(null);
  const wasMobileOpenRef = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const handleOutsideClick = (event) => {
      const inDesktopBell = bellRef.current && bellRef.current.contains(event.target);
      const inMobileBell = mobileBellRef.current && mobileBellRef.current.contains(event.target);
      if (!inDesktopBell && !inMobileBell) {
        setBellOpen(false);
      }
      if (avatarRef.current && !avatarRef.current.contains(event.target)) {
        setAvatarOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setBellOpen(false);
        setAvatarOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    if (mobileOpen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const focusable = mobilePanelRef.current?.querySelector(
        'button, a[href], [tabindex]:not([tabindex="-1"])'
      );
      if (focusable && typeof focusable.focus === "function") {
        focusable.focus();
      } else {
        mobilePanelRef.current?.focus();
      }
      wasMobileOpenRef.current = true;
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    } else if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      mobileToggleRef.current?.focus();
    }
  }, [mobileOpen]);

  useEffect(() => {
    setRecentNotifications([]);
    setBellOpen(false);
    setAvatarOpen(false);
  }, [user?.id]);

  const handleLogout = async () => {
    setAvatarOpen(false);
    setMobileOpen(false);
    setBellOpen(false);
    setRecentNotifications([]);
    invalidateRequestsCache();
    setMode("renting");
    try {
      localStorage.removeItem("lendly_mode");
      localStorage.removeItem("user_city");
    } catch {
      // ignore storage errors
    }
    await signOut();
    navigate("/login");
  };

  const handleRequestsHover = () => {
    if (user?.id) {
      preloadRentalRequests(user.id);
    }
  };

  const handleToggleBell = async () => {
    const nextOpen = !bellOpen;
    setBellOpen(nextOpen);
    setAvatarOpen(false);
    if (nextOpen && user?.id) {
      try {
        setLoadingBell(true);
        const list = await getNotifications(user.id);
        setRecentNotifications(Array.isArray(list) ? list.slice(0, 5) : []);
      } catch {
        setRecentNotifications([]);
      } finally {
        setLoadingBell(false);
      }
    }
  };

  const handleNotificationItemClick = async (notification) => {
    setBellOpen(false);
    setMobileOpen(false);
    if (!notification.isRead && notification.notificationId) {
      try {
        await markNotificationRead(notification.notificationId);
        setRecentNotifications((prev) =>
          prev.map((n) =>
            n.notificationId === notification.notificationId ? { ...n, isRead: true } : n
          )
        );
        window.dispatchEvent(new Event("lendly:notifications-updated"));
        refreshAll?.();
      } catch {
        // ignore read mark error on quick navigation
      }
    }
    navigate(getNotificationRoute(notification.type));
  };

  const isActive = (path) => location.pathname === path;

  const displayName =
    user?.user_metadata?.name ||
    user?.email?.split("@")[0] ||
    "Member";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  return (
    <header className={`navbar-wrapper ${variant === "hero" ? "navbar-hero" : ""}`}>
      <nav className="navbar" aria-label="Primary navigation">
        <Link to="/" className="navbar-logo" onClick={() => setMobileOpen(false)}>
          <img src={logo} alt="Lendly" />
          <span className="navbar-brand-name">Lendly</span>
        </Link>

        <div className="navbar-mobile-controls">
          {user && (
            <ModePill
              mode={mode}
              interactive
              className="mobile-topbar-mode-pill"
              onToggle={() => {
                toggleMode();
                setBellOpen(false);
                setMobileOpen(false);
                navigate("/");
              }}
            />
          )}

          {user && (
            <div className="nav-dropdown-anchor" ref={mobileBellRef}>
              <button
                type="button"
                className="nav-icon-circle-btn"
                aria-label="Notifications"
                aria-expanded={bellOpen}
                onClick={handleToggleBell}
              >
                <IconBell size={18} />
                {unreadNotificationsCount > 0 && (
                  <span className="nav-bell-badge">
                    {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="nav-dropdown-panel nav-bell-panel mobile-bell-panel" role="menu">
                  <div className="nav-dropdown-header">
                    <strong>Notifications</strong>
                    <Link
                      to="/notifications"
                      className="nav-dropdown-view-all"
                      onClick={() => {
                        setBellOpen(false);
                        setMobileOpen(false);
                      }}
                    >
                      View all
                    </Link>
                  </div>

                  {loadingBell ? (
                    <div className="nav-dropdown-empty">Loading...</div>
                  ) : recentNotifications.length === 0 ? (
                    <div className="nav-dropdown-empty">No notifications yet.</div>
                  ) : (
                    <div className="nav-bell-list">
                      {recentNotifications.map((item) => (
                        <button
                          key={item.notificationId}
                          type="button"
                          className={`nav-bell-item ${!item.isRead ? "unread" : ""}`}
                          onClick={() => handleNotificationItemClick(item)}
                        >
                          <span className="nav-bell-item-title">{item.title || "Update"}</span>
                          <span className="nav-bell-item-msg">{item.message}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <ThemeToggle />

          <button
            ref={mobileToggleRef}
            type="button"
            className="navbar-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => {
              setBellOpen(false);
              setMobileOpen((prev) => !prev);
            }}
          >
            {mobileOpen ? (
              <IconX size={18} />
            ) : (
              <>
                <span className="hamburger-line" />
                <span className="hamburger-line" />
                <span className="hamburger-line" />
              </>
            )}
          </button>
        </div>

        <div className="navbar-menu">
          <div className="navbar-links">
            <Link
              to="/"
              className={isActive("/") ? "active" : ""}
              aria-current={isActive("/") ? "page" : undefined}
              onClick={() => setMobileOpen(false)}
            >
              Home
            </Link>

            {(!user || mode === "renting") && (
              <Link
                to="/products"
                className={isActive("/products") ? "active" : ""}
                aria-current={isActive("/products") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                Explore
              </Link>
            )}

            {user && mode === "renting" && (
              <Link
                to="/my-rentals"
                className={`navbar-badge-link ${isActive("/my-rentals") ? "active" : ""}`}
                aria-current={isActive("/my-rentals") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                My Rentals
                <NavBadge
                  count={actionableRentalsCount}
                  label={`${actionableRentalsCount} rentals requiring action`}
                />
              </Link>
            )}

            {user && mode === "lending" && (
              <>
                <Link
                  to="/my-listings"
                  className={isActive("/my-listings") ? "active" : ""}
                  aria-current={isActive("/my-listings") ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  My Listings
                </Link>
                <Link
                  to="/rental-requests"
                  className={`navbar-badge-link ${isActive("/rental-requests") ? "active" : ""}`}
                  aria-current={isActive("/rental-requests") ? "page" : undefined}
                  onMouseEnter={handleRequestsHover}
                  onTouchStart={handleRequestsHover}
                  onClick={() => setMobileOpen(false)}
                >
                  Requests
                  <NavBadge
                    count={actionableRequestsCount}
                    label={`${actionableRequestsCount} requests requiring action`}
                  />
                </Link>
              </>
            )}

            {isAdmin && (
              <Link
                to="/admin"
                className={location.pathname.startsWith("/admin") ? "active" : ""}
                aria-current={location.pathname.startsWith("/admin") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                Admin
              </Link>
            )}
          </div>

          <div className="navbar-actions">
            {user && (
              <div className="nav-dropdown-anchor" ref={bellRef}>
                <button
                  type="button"
                  className="nav-icon-circle-btn"
                  aria-label="Notifications"
                  aria-expanded={bellOpen}
                  onClick={handleToggleBell}
                >
                  <IconBell size={18} />
                  {unreadNotificationsCount > 0 && (
                    <span className="nav-bell-badge">
                      {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="nav-dropdown-panel nav-bell-panel" role="menu">
                    <div className="nav-dropdown-header">
                      <strong>Notifications</strong>
                      <Link
                        to="/notifications"
                        className="nav-dropdown-view-all"
                        onClick={() => {
                          setBellOpen(false);
                          setMobileOpen(false);
                        }}
                      >
                        View all
                      </Link>
                    </div>

                    {loadingBell ? (
                      <div className="nav-dropdown-empty">Loading...</div>
                    ) : recentNotifications.length === 0 ? (
                      <div className="nav-dropdown-empty">No notifications yet.</div>
                    ) : (
                      <div className="nav-bell-list">
                        {recentNotifications.map((item) => (
                          <button
                            key={item.notificationId}
                            type="button"
                            className={`nav-bell-item ${!item.isRead ? "unread" : ""}`}
                            onClick={() => handleNotificationItemClick(item)}
                          >
                            <span className="nav-bell-item-title">{item.title || "Update"}</span>
                            <span className="nav-bell-item-msg">{item.message}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <ThemeToggle />

            {user && <ModePill mode={mode} />}

            {user ? (
              <div className="nav-dropdown-anchor" ref={avatarRef}>
                <button
                  type="button"
                  className="nav-avatar-btn"
                  aria-label="Account menu"
                  aria-expanded={avatarOpen}
                  onClick={() => {
                    setAvatarOpen((prev) => !prev);
                    setBellOpen(false);
                  }}
                >
                  <span className="nav-avatar-circle">{avatarInitial}</span>
                  <IconChevronDown size={14} />
                </button>

                {avatarOpen && (
                  <div className="nav-dropdown-panel nav-avatar-panel" role="menu">
                    <div className="nav-avatar-summary">
                      <strong className="nav-avatar-name">{displayName}</strong>
                      <span className="nav-avatar-mode">
                        Mode: {mode === "lending" ? "Lending" : "Renting"}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="nav-menu-item"
                      onClick={() => {
                        toggleMode();
                        setAvatarOpen(false);
                        setMobileOpen(false);
                        navigate("/");
                      }}
                    >
                      Switch to {mode === "renting" ? "Lending" : "Renting"}
                    </button>

                    <Link
                      to="/profile"
                      className="nav-menu-item"
                      onClick={() => {
                        setAvatarOpen(false);
                        setMobileOpen(false);
                      }}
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
            ) : (
              <>
                <Link
                  to="/login"
                  className="navbar-login-link"
                  onClick={() => setMobileOpen(false)}
                >
                  Login
                </Link>
                <Link
                  to="/register"
                  className="navbar-signup"
                  onClick={() => setMobileOpen(false)}
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>

      {mobileOpen && (
        <div
          id="mobile-nav-panel"
          ref={mobilePanelRef}
          tabIndex={-1}
          className="navbar-mobile-panel"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          {user && (
            <div className="mobile-mode-switcher" role="group" aria-label="Activity mode">
              <button
                type="button"
                className={`mode-pill-btn ${mode === "renting" ? "active" : ""}`}
                aria-pressed={mode === "renting"}
                onClick={() => {
                  setMode("renting");
                  setMobileOpen(false);
                  navigate("/");
                }}
              >
                Renting
              </button>
              <button
                type="button"
                className={`mode-pill-btn ${mode === "lending" ? "active" : ""}`}
                aria-pressed={mode === "lending"}
                onClick={() => {
                  setMode("lending");
                  setMobileOpen(false);
                  navigate("/");
                }}
              >
                Lending
              </button>
            </div>
          )}

          <div className="mobile-nav-links">
            <Link
              to="/"
              className={`mobile-nav-link ${isActive("/") ? "active" : ""}`}
              aria-current={isActive("/") ? "page" : undefined}
              onClick={() => setMobileOpen(false)}
            >
              Home
            </Link>

            {(!user || mode === "renting") && (
              <Link
                to="/products"
                className={`mobile-nav-link ${isActive("/products") ? "active" : ""}`}
                aria-current={isActive("/products") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                Explore
              </Link>
            )}

            {user && mode === "renting" && (
              <Link
                to="/my-rentals"
                className={`mobile-nav-link ${isActive("/my-rentals") ? "active" : ""}`}
                aria-current={isActive("/my-rentals") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                <span>My Rentals</span>
                <NavBadge
                  count={actionableRentalsCount}
                  label={`${actionableRentalsCount} rentals requiring action`}
                />
              </Link>
            )}

            {user && mode === "lending" && (
              <>
                <Link
                  to="/my-listings"
                  className={`mobile-nav-link ${isActive("/my-listings") ? "active" : ""}`}
                  aria-current={isActive("/my-listings") ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  My Listings
                </Link>
                <Link
                  to="/rental-requests"
                  className={`mobile-nav-link ${isActive("/rental-requests") ? "active" : ""}`}
                  aria-current={isActive("/rental-requests") ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  <span>Requests</span>
                  <NavBadge
                    count={actionableRequestsCount}
                    label={`${actionableRequestsCount} requests requiring action`}
                  />
                </Link>
              </>
            )}

            {isAdmin && (
              <Link
                to="/admin"
                className={`mobile-nav-link ${
                  location.pathname.startsWith("/admin") ? "active" : ""
                }`}
                aria-current={location.pathname.startsWith("/admin") ? "page" : undefined}
                onClick={() => setMobileOpen(false)}
              >
                Admin
              </Link>
            )}
          </div>

          {user ? (
            <div className="mobile-user-section">
              <div className="mobile-user-row">
                <span className="nav-avatar-circle">{avatarInitial}</span>
                <div className="mobile-user-meta">
                  <strong>{displayName}</strong>
                </div>
              </div>

              <Link
                to="/profile"
                className="mobile-nav-link"
                onClick={() => setMobileOpen(false)}
              >
                Profile
              </Link>
              <button
                type="button"
                className="mobile-nav-link danger"
                onClick={handleLogout}
              >
                Logout
              </button>
            </div>
          ) : (
            <div className="mobile-auth-actions">
              <Link
                to="/login"
                className="mobile-nav-link"
                onClick={() => setMobileOpen(false)}
              >
                Login
              </Link>
              <Link
                to="/register"
                className="navbar-signup mobile-signup-btn"
                onClick={() => setMobileOpen(false)}
              >
                Sign Up
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

export default Navbar;
