import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import InnovativeToast from "../components/InnovativeNotification";
import TrustScoreBadge from "../components/TrustScoreBadge";
import { WorkflowListSkeleton } from "../components/SkeletonLoader";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { useMode } from "../context/ModeContext";
import {
  getUserById,
  getUserTrustScore,
  getUserDashboardStats,
  updateUserById,
  getReviewsByReviewee,
  getApiErrorMessage,
} from "../services/api";
import {
  IconUser,
  IconMapPin,
  IconPackage,
  IconStar,
  IconCheck,
  IconX,
} from "../components/Icons";
import { getTrustScoreMeta } from "../utils/trustScore";
import {
  sanitizeMobile,
  validateMobile,
  validateName,
  focusFirstInvalidField,
} from "../utils/validators";
import CityAutocomplete from "../components/CityAutocomplete";
import "./WorkflowPage.css";

function ProfilePage() {
  const { mode } = useMode();
  const [userId, setUserId] = useState(null);
  const [profile, setProfile] = useState({
    name: "",
    email: "",
    location: "",
    mobile: "",
    rating: 0,
    trustScore: 85,
    trustBreakdown: null,
  });
  const [dashboardStats, setDashboardStats] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formState, setFormState] = useState({
    name: "",
    location: "",
    mobile: "",
    place: null,
  });
  const [formErrors, setFormErrors] = useState({});
  const [toast, setToast] = useState(null);

  const loadProfile = useCallback(async (showSkeleton = false) => {
    try {
      if (showSkeleton) setLoading(true);
      const { data } = await supabase.auth.getSession();
      const sessionUser = data.session?.user;
      const activeId = sessionUser?.id || null;
      setUserId(activeId);

      if (!activeId) return;

      const [remoteResult, reviewsResult, trustResult, statsResult] = await Promise.allSettled([
        getUserById(activeId),
        getReviewsByReviewee(activeId),
        getUserTrustScore(activeId),
        getUserDashboardStats(activeId),
      ]);

      const loadedReviews =
        reviewsResult.status === "fulfilled" && Array.isArray(reviewsResult.value)
          ? reviewsResult.value
          : [];
      setReviews(loadedReviews);

      const trustData =
        trustResult.status === "fulfilled" && trustResult.value ? trustResult.value : null;

      if (statsResult.status === "fulfilled" && statsResult.value) {
        setDashboardStats(statsResult.value);
      }

      const avgRating =
        loadedReviews.length > 0
          ? loadedReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / loadedReviews.length
          : 0;

      const remote = remoteResult.status === "fulfilled" ? remoteResult.value : null;
      const merged = {
        name:
          remote?.name ||
          sessionUser?.user_metadata?.name ||
          sessionUser?.email?.split("@")[0] ||
          "Member",
        email: sessionUser?.email || "",
        location: remote?.location || sessionUser?.user_metadata?.location || "",
        mobile: remote?.mobile || sessionUser?.user_metadata?.mobile || "",
        rating:
          remote?.rating != null ? Number(remote.rating) : Number(avgRating.toFixed(1)),
        trustScore:
          trustData?.trustScore != null
            ? Number(trustData.trustScore)
            : remote?.trustScore != null
              ? Number(remote.trustScore)
              : 85,
        trustBreakdown: trustData || remote?.trustBreakdown || null,
      };
      setProfile(merged);
      setFormState({
        name: merged.name,
        location: merged.location,
        mobile: merged.mobile,
        place: remote?.placeId
          ? {
              placeId: remote.placeId,
              city: remote.city || merged.location,
              state: remote.state || "",
              country: remote.country || "",
              latitude: remote.latitude,
              longitude: remote.longitude,
              label: merged.location,
            }
          : null,
      });
    } catch (err) {
      console.warn("Could not load profile:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile(true);
  }, [loadProfile]);

  useRealtimeSync({
    channelName: `profile-live-${userId || "anon"}`,
    enabled: Boolean(userId),
    subscriptions: userId
      ? [
          { table: "bookings", filter: `lender_id=eq.${userId}` },
          { table: "bookings", filter: `renter_id=eq.${userId}` },
        ]
      : [],
    onSync: () => loadProfile(false),
    pollIntervalMs: 30000,
  });

  const handleEditStart = () => {
    setFormState({
      name: profile.name,
      location: profile.location,
      mobile: profile.mobile,
      place: null,
    });
    setIsEditing(true);
  };

  const validateProfileField = (field, value) => {
    if (field === "name") return validateName(value, "Full name");
    if (field === "location") {
      if (formState.place?.placeId) return "";
      if (profile.location && value === profile.location) return "";
      return "Please select a city from the suggestions.";
    }
    if (field === "mobile") return value.trim() ? validateMobile(value) : "";
    return "";
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    const nextErrors = {
      name: validateProfileField("name", formState.name),
      location: validateProfileField("location", formState.location),
      mobile: validateProfileField("mobile", formState.mobile),
    };
    setFormErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalidField(nextErrors, [
        ["name", "profile-name-input"],
        ["location", "profile-location-input"],
        ["mobile", "profile-mobile-input"],
      ]);
      return;
    }

    try {
      setIsSaving(true);
      const payload = {
        name: formState.name.trim(),
        mobile: formState.mobile.trim(),
        ...(formState.place?.placeId
          ? {
              location: formState.place.label,
              placeId: formState.place.placeId,
              city: formState.place.city,
              state: formState.place.state,
              country: formState.place.country,
              latitude: formState.place.latitude,
              longitude: formState.place.longitude,
            }
          : { location: profile.location }),
      };

      if (userId) {
        await updateUserById(userId, payload);
      }

      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        await supabase.auth.updateUser({ data: payload });
      }

      if (payload.location) {
        localStorage.setItem("user_city", payload.location);
      }
      setProfile((prev) => ({ ...prev, ...payload }));
      setIsEditing(false);
      setToast({
        type: "success",
        title: "Profile Updated",
        message: "Your profile details have been saved.",
      });
    } catch (error) {
      console.error("Failed to update profile:", error);
      setToast({
        type: "error",
        title: "Update Failed",
        message: getApiErrorMessage(error, "Could not update profile."),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const monthlySeries = dashboardStats?.monthlySeries || [];
  const maxMonthlyAmount = Math.max(
    1,
    ...monthlySeries.map((m) => Math.max(Number(m.earned || 0), Number(m.spent || 0)))
  );
  const recentTimeline = dashboardStats?.recentTimeline || [];

  return (
    <div className="workflow-page" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Navbar />
      <InnovativeToast notification={toast} onClose={() => setToast(null)} />

      <main className="workflow-content" style={{ flex: 1 }}>
        <div className="workflow-heading">
          <div>
            <p className="workflow-kicker">Account &amp; Live Analytics</p>
            <h1>My Profile</h1>
            <p>Live identity, community Trust Score breakdown, earnings analytics, and rental timeline.</p>
          </div>
          <Link to="/products" className="workflow-button secondary">
            Explore Items
          </Link>
        </div>

        {loading ? (
          <WorkflowListSkeleton count={2} />
        ) : (
          <div style={{ display: "grid", gap: "24px" }}>
            <div className="workflow-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px", marginBottom: "24px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "16px", minWidth: 0 }}>
                  <div
                    className="icon-tile-40"
                    style={{
                      borderRadius: "50%",
                      background: "linear-gradient(135deg, #0b67b2, #168bd5)",
                      color: "#fff",
                    }}
                  >
                    <IconUser size={20} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ margin: "0 0 4px", fontSize: "20px" }}>{profile.name}</h2>
                    <p style={{ margin: 0, color: "#64748b", fontSize: "14px" }}>{profile.email}</p>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginTop: "6px", fontSize: "13px", color: "#0b67b2", fontWeight: "600" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <IconStar size={15} filled />
                        <span>
                          {profile.rating > 0 ? profile.rating.toFixed(1) : "New"} / 5.0
                        </span>
                        <span style={{ color: "#64748b", fontWeight: "400" }}>
                          ({reviews.length} {reviews.length === 1 ? "review" : "reviews"})
                        </span>
                      </span>
                      <TrustScoreBadge score={profile.trustScore} compact />
                    </div>
                  </div>
                </div>

                {!isEditing && (
                  <button
                    type="button"
                    className="workflow-button secondary"
                    onClick={handleEditStart}
                  >
                    Edit Profile
                  </button>
                )}
              </div>

              {isEditing ? (
                <form noValidate onSubmit={handleSaveProfile} style={{ borderTop: "1px solid var(--border)", paddingTop: "24px", display: "grid", gap: "16px" }}>
                  <div>
                    <label htmlFor="profile-name-input" style={{ display: "block", fontSize: "12px", color: "var(--muted)", fontWeight: "600", textTransform: "uppercase", marginBottom: "8px" }}>
                      Full Name
                    </label>
                    <input
                      id="profile-name-input"
                      type="text"
                      value={formState.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormState((prev) => ({ ...prev, name: val }));
                        if (formErrors.name) {
                          setFormErrors((prev) => ({ ...prev, name: validateProfileField("name", val) }));
                        }
                      }}
                      onBlur={(e) =>
                        setFormErrors((prev) => ({ ...prev, name: validateProfileField("name", e.target.value) }))
                      }
                      aria-invalid={Boolean(formErrors.name)}
                      aria-describedby={formErrors.name ? "profile-name-error" : undefined}
                      style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--border)", fontSize: "14px", boxSizing: "border-box" }}
                    />
                    {formErrors.name && (
                      <span id="profile-name-error" className="field-error">
                        {formErrors.name}
                      </span>
                    )}
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                    <div>
                      <label htmlFor="profile-location-input" style={{ display: "block", fontSize: "12px", color: "var(--muted)", fontWeight: "600", textTransform: "uppercase", marginBottom: "8px" }}>
                        Location / City
                      </label>
                      <CityAutocomplete
                        id="profile-location-input"
                        name="location"
                        value={formState.place}
                        initialLabel={formState.location}
                        placeholder="Search city..."
                        onChange={(place) => {
                          setFormState((prev) => ({
                            ...prev,
                            place,
                            location: place ? place.label : "",
                          }));
                          setFormErrors((prev) => ({
                            ...prev,
                            location: place ? "" : "Please select a city from the suggestions.",
                          }));
                        }}
                        ariaInvalid={Boolean(formErrors.location)}
                        ariaDescribedBy={formErrors.location ? "profile-location-error" : undefined}
                      />
                      {formErrors.location && (
                        <span id="profile-location-error" className="field-error">
                          {formErrors.location}
                        </span>
                      )}
                    </div>

                    <div>
                      <label htmlFor="profile-mobile-input" style={{ display: "block", fontSize: "12px", color: "var(--muted)", fontWeight: "600", textTransform: "uppercase", marginBottom: "8px" }}>
                        Contact Number
                      </label>
                      <input
                        id="profile-mobile-input"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        autoComplete="tel"
                        value={formState.mobile}
                        onChange={(e) => {
                          const digits = sanitizeMobile(e.target.value);
                          setFormState((prev) => ({ ...prev, mobile: digits }));
                          if (formErrors.mobile) {
                            setFormErrors((prev) => ({ ...prev, mobile: validateProfileField("mobile", digits) }));
                          }
                        }}
                        onPaste={(e) => {
                          e.preventDefault();
                          const pasted = sanitizeMobile(e.clipboardData.getData("text"));
                          setFormState((prev) => ({ ...prev, mobile: pasted }));
                        }}
                        onBlur={(e) =>
                          setFormErrors((prev) => ({ ...prev, mobile: validateProfileField("mobile", e.target.value) }))
                        }
                        aria-invalid={Boolean(formErrors.mobile)}
                        aria-describedby={formErrors.mobile ? "profile-mobile-error" : undefined}
                        placeholder="10-digit mobile"
                        style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--border)", fontSize: "14px", boxSizing: "border-box" }}
                      />
                      {formErrors.mobile && (
                        <span id="profile-mobile-error" className="field-error">
                          {formErrors.mobile}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "4px" }}>
                    <button
                      type="button"
                      className="workflow-button secondary"
                      onClick={() => setIsEditing(false)}
                      disabled={isSaving}
                    >
                      <IconX size={14} />
                      Cancel
                    </button>
                    <button type="submit" className="workflow-button" disabled={isSaving}>
                      <IconCheck size={14} />
                      {isSaving ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </form>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", borderTop: "1px solid #e2e8f0", paddingTop: "20px" }}>
                  <div>
                    <label style={{ fontSize: "12px", color: "#64748b", fontWeight: "600", textTransform: "uppercase" }}>
                      Location / City
                    </label>
                    <p style={{ margin: "4px 0 0", fontSize: "15px", fontWeight: "500", display: "flex", alignItems: "center", gap: "6px" }}>
                      <IconMapPin size={16} />
                      {profile.location || "Not set"}
                    </p>
                  </div>

                  <div>
                    <label style={{ fontSize: "12px", color: "#64748b", fontWeight: "600", textTransform: "uppercase" }}>
                      Contact Number
                    </label>
                    <p style={{ margin: "4px 0 0", fontSize: "15px", fontWeight: "500" }}>
                      {profile.mobile || "Not set"}
                    </p>
                  </div>
                </div>
              )}

              <div style={{ borderTop: "1px solid #e2e8f0", marginTop: "20px", paddingTop: "20px" }}>
                {(() => {
                  const trustMeta = getTrustScoreMeta(profile.trustScore);
                  const bd = profile.trustBreakdown || {};
                  const completedCount = bd.completedRentals ?? 0;
                  const onTimeCount = bd.onTimeReturns ?? 0;
                  const positiveCount = bd.positiveReviews ?? reviews.filter((r) => Number(r.rating) >= 4).length;
                  const lateCount = bd.lateReturns ?? 0;
                  const damageCount = bd.damageFlags ?? 0;

                  return (
                    <div
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: "12px",
                        padding: "16px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                        <div>
                          <h3 style={{ margin: "0 0 4px", fontSize: "16px", color: "#082b4c" }}>
                            Community Trust Score
                          </h3>
                          <p style={{ margin: 0, fontSize: "12.5px", color: "#64748b" }}>
                            Unlocks up to 20% refundable deposit reduction on verified rentals.
                          </p>
                        </div>
                        <TrustScoreBadge score={trustMeta.score} />
                      </div>

                      <div style={{ width: "100%", height: "9px", borderRadius: "999px", background: "#e2e8f0", overflow: "hidden", marginBottom: "14px" }}>
                        <div
                          style={{
                            width: `${trustMeta.score}%`,
                            height: "100%",
                            background: trustMeta.barColor,
                            borderRadius: "999px",
                            transition: "width 0.35s ease",
                          }}
                        />
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "10px" }}>
                        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px" }}>
                          <span style={{ display: "block", fontSize: "11px", color: "#64748b", fontWeight: 600 }}>BASE SCORE</span>
                          <strong style={{ fontSize: "15px", color: "#082b4c" }}>{bd.baseline ?? 85} pts</strong>
                        </div>
                        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px" }}>
                          <span style={{ display: "block", fontSize: "11px", color: "#64748b", fontWeight: 600 }}>COMPLETED RENTALS</span>
                          <strong style={{ fontSize: "15px", color: "#15803d" }}>
                            {completedCount} (+{completedCount * 3} pts)
                          </strong>
                        </div>
                        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px" }}>
                          <span style={{ display: "block", fontSize: "11px", color: "#64748b", fontWeight: 600 }}>PROMPT RETURNS</span>
                          <strong style={{ fontSize: "15px", color: "#0369a1" }}>
                            {onTimeCount} (+{onTimeCount * 2} pts)
                          </strong>
                        </div>
                        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "10px" }}>
                          <span style={{ display: "block", fontSize: "11px", color: "#64748b", fontWeight: 600 }}>POSITIVE REVIEWS</span>
                          <strong style={{ fontSize: "15px", color: "#0b67b2" }}>
                            {positiveCount} (+{positiveCount * 2} pts)
                          </strong>
                        </div>
                        {(lateCount > 0 || damageCount > 0) && (
                          <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: "8px", padding: "10px" }}>
                            <span style={{ display: "block", fontSize: "11px", color: "#991b1b", fontWeight: 600 }}>PENALTIES</span>
                            <strong style={{ fontSize: "14px", color: "#b91c1c" }}>
                              {lateCount} late • {damageCount} damage
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {dashboardStats && (
              <div className="workflow-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h2 style={{ margin: "0 0 4px", fontSize: "18px" }}>
                      {mode === "lending" ? "Lending Analytics" : "Renting Analytics"}
                    </h2>
                  </div>
                </div>

                <div className="dashboard-kpi-grid">
                  {mode === "lending" ? (
                    <>
                      <div className="dashboard-kpi-card">
                        <span>Total earned</span>
                        <strong>
                          {new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: "INR",
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(Number(dashboardStats.totalEarned || 0))}
                        </strong>
                      </div>
                      <div className="dashboard-kpi-card">
                        <span>Active listings</span>
                        <strong>{dashboardStats.listedItemsCount ?? 0}</strong>
                      </div>
                      <div className="dashboard-kpi-card">
                        <span>Deposits held (refundable)</span>
                        <strong>
                          {new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: "INR",
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(Number(dashboardStats.lenderEscrowHeld || 0))}
                        </strong>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="dashboard-kpi-card">
                        <span>Total spent</span>
                        <strong>
                          {new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: "INR",
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(Number(dashboardStats.totalSpent || 0))}
                        </strong>
                      </div>
                      <div className="dashboard-kpi-card">
                        <span>Deposits you&apos;ll get back</span>
                        <strong>
                          {new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: "INR",
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(Number(dashboardStats.borrowerEscrowHeld || 0))}
                        </strong>
                      </div>
                    </>
                  )}
                </div>

                {monthlySeries.length > 0 && (
                  <div className="analytics-chart-panel">
                    <div className="analytics-chart-header">
                      <strong>6-Month Earnings &amp; Spending</strong>
                      <div className="analytics-legend">
                        <span className="legend-dot earned">Earned</span>
                        <span className="legend-dot spent">Spent</span>
                      </div>
                    </div>
                    <div className="analytics-bars-row">
                      {monthlySeries.map((pt) => {
                        const earnedH = Math.round((Number(pt.earned || 0) / maxMonthlyAmount) * 100);
                        const spentH = Math.round((Number(pt.spent || 0) / maxMonthlyAmount) * 100);
                        return (
                          <div key={pt.yearMonth} className="analytics-bar-col">
                            <div className="analytics-bars-pair">
                              <div
                                className="analytics-bar earned"
                                style={{ height: `${Math.max(earnedH, Number(pt.earned) > 0 ? 8 : 3)}%` }}
                                title={`Earned in ${pt.month}: ₹${pt.earned}`}
                              />
                              <div
                                className="analytics-bar spent"
                                style={{ height: `${Math.max(spentH, Number(pt.spent) > 0 ? 8 : 3)}%` }}
                                title={`Spent in ${pt.month}: ₹${pt.spent}`}
                              />
                            </div>
                            <span className="analytics-bar-label">{pt.month}</span>
                            <small className="analytics-bar-sub">{pt.bookings || 0} tx</small>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {recentTimeline.length > 0 && (
                  <div className="analytics-timeline-panel">
                    <h3>Recent Rental Timeline</h3>
                    <div className="analytics-timeline-list">
                      {recentTimeline.map((ev) => (
                        <div key={`${ev.role}-${ev.bookingId}`} className="timeline-row">
                          <div>
                            <div className="timeline-title-line">
                              <span className="workflow-label" style={{ fontSize: "10.5px", padding: "2px 7px" }}>
                                {ev.role}
                              </span>
                              <strong>{ev.itemName}</strong>
                              <span className={`status status-${String(ev.status || "").toLowerCase()}`}>
                                {ev.status}
                              </span>
                            </div>
                            <p className="timeline-sub">
                              Booking #{ev.bookingId}
                              {ev.counterpartyName ? ` • ${ev.role === "LENDER" ? "Borrower" : "Owner"}: ${ev.counterpartyName}` : ""}
                              {ev.createdAt ? ` • ${new Date(ev.createdAt).toLocaleDateString("en-IN")}` : ""}
                            </p>
                          </div>
                          <div className="timeline-amount">
                            <strong>₹{Number(ev.price || 0).toLocaleString("en-IN")}/hr</strong>
                            {ev.securityDeposit > 0 && <small>Deposit ₹{ev.securityDeposit}</small>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {reviews.length > 0 && (
              <div className="workflow-card">
                <h3 style={{ margin: "0 0 12px", fontSize: "16px" }}>Recent Community Reviews</h3>
                <div style={{ display: "grid", gap: "10px" }}>
                  {reviews.slice(0, 4).map((rev, idx) => (
                    <div
                      key={rev.reviewId || idx}
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: "10px",
                        padding: "12px 14px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#eab308", fontWeight: "600", fontSize: "13px" }}>
                          <IconStar size={14} filled /> {rev.rating} / 5
                        </span>
                        {rev.createdAt && (
                          <span style={{ fontSize: "12px", color: "#64748b" }}>
                            {new Date(rev.createdAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: 0, fontSize: "13.5px", color: "#334155" }}>{rev.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
              <Link to="/my-listings" className="workflow-button">
                <IconPackage size={15} />
                Manage My Listings
              </Link>
              <Link to="/my-rentals" className="workflow-button secondary">
                View My Rentals
              </Link>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

export default ProfilePage;
