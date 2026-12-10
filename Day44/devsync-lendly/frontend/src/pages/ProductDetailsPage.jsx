import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import TrustScoreBadge from "../components/TrustScoreBadge";
import { DetailsSkeleton } from "../components/SkeletonLoader";
import {
  createBooking,
  getItemBookedSlots,
  getItemImages,
  getItemQuote,
  getProductById,
  getUserById,
  getReviewsByReviewee,
  getApiErrorMessage,
} from "../services/api";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import {
  getSafeImageSrc,
  handleProductImageError,
  resolveGalleryImages,
  resolvePrimaryImageUrl,
} from "../utils/productImage";
import { validateStartDateTime } from "../utils/validators";
import "./ProductDetailsPage.css";

function StarRating({ value }) {
  const rounded = Math.round(value);
  return (
    <span className="star-rating" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span key={star} className={star <= rounded ? "star filled" : "star"}>
          ★
        </span>
      ))}
    </span>
  );
}

function toLocalDateTimeInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function ProductDetailsPage() {
  const { productId } = useParams();
  const navigate = useNavigate();

  const [product, setProduct] = useState(null);
  const [galleryImages, setGalleryImages] = useState([]);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [lender, setLender] = useState(null);
  const [lenderReviews, setLenderReviews] = useState([]);
  const [currentUserId, setCurrentUserId] = useState(null);

  const [startDateTime, setStartDateTime] = useState(() => {
    const nextHour = new Date(Date.now() + 60 * 60 * 1000);
    nextHour.setMinutes(0, 0, 0);
    return toLocalDateTimeInputValue(nextHour);
  });
  const [rentalHours, setRentalHours] = useState(2);
  const [deliveryMethod, setDeliveryMethod] = useState("SELF_PICKUP");
  const [bookedSlotsData, setBookedSlotsData] = useState({ quantity: 1, bookedSlots: [] });
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [requestLoading, setRequestLoading] = useState(false);
  const [error, setError] = useState("");
  const [requestError, setRequestError] = useState("");
  const [dateError, setDateError] = useState("");

  const refreshBookedSlots = useCallback(() => {
    if (!productId) return;
    getItemBookedSlots(productId)
      .then((res) => {
        if (res) setBookedSlotsData(res);
      })
      .catch(() => {});
  }, [productId]);

  useEffect(() => {
    const fetchProduct = async () => {
      try {
        setLoading(true);
        setError("");

        const { data: sessionData } = await supabase.auth.getSession();
        const activeUserId = sessionData.session?.user?.id || null;
        setCurrentUserId(activeUserId);

        const data = await getProductById(productId);
        let images = Array.isArray(data?.images) && data.images.length > 0
          ? data.images
          : Array.isArray(data?.imageUrls) && data.imageUrls.length > 0
            ? data.imageUrls
            : [];
        if (images.length === 0) {
          try {
            images = await getItemImages(productId);
          } catch {
            // keep fallback empty
          }
        }

        setGalleryImages(resolveGalleryImages(images, data?.imageUrl));
        setCurrentSlideIndex(0);

        setProduct({
          ...data,
          imageUrl: resolvePrimaryImageUrl(images, data?.imageUrl),
        });

        refreshBookedSlots();

        if (data.ownerId) {
          getUserById(data.ownerId)
            .then(setLender)
            .catch(() => setLender(null));

          getReviewsByReviewee(data.ownerId)
            .then((reviews) => setLenderReviews(reviews || []))
            .catch(() => setLenderReviews([]));
        }
      } catch (err) {
        console.error("Error fetching product:", err);
        setError(getApiErrorMessage(err, "Unable to load product details."));
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [productId, refreshBookedSlots]);

  useRealtimeSync({
    channelName: `item-slots-${productId}`,
    enabled: Boolean(productId),
    subscriptions: productId
      ? [{ table: "bookings", filter: `item_id=eq.${productId}` }]
      : [],
    onSync: refreshBookedSlots,
    pollIntervalMs: 30000,
  });

  useEffect(() => {
    if (!product?.itemId) return;
    let active = true;
    setQuoteLoading(true);
    getItemQuote(product.itemId, {
      hours: Number(rentalHours || 1),
      deliveryMethod,
      renterId: currentUserId,
    })
      .then((q) => {
        if (active) setQuote(q);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setQuoteLoading(false);
      });

    return () => {
      active = false;
    };
  }, [product?.itemId, rentalHours, deliveryMethod, currentUserId]);

  useEffect(() => {
    if (galleryImages.length <= 1) return;

    const handleKeyDown = (event) => {
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setCurrentSlideIndex((prev) => (prev <= 0 ? galleryImages.length - 1 : prev - 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setCurrentSlideIndex((prev) => (prev >= galleryImages.length - 1 ? 0 : prev + 1));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [galleryImages.length]);

  const { selectedStart, selectedEnd, overlappingCount, isSlotConflict } = useMemo(() => {
    const start = new Date(startDateTime);
    if (Number.isNaN(start.getTime())) {
      return { selectedStart: null, selectedEnd: null, overlappingCount: 0, isSlotConflict: false };
    }
    const hrs = Math.max(1, Number(rentalHours || 1));
    const end = new Date(start.getTime() + hrs * 60 * 60 * 1000);
    const activeBlocking = (bookedSlotsData?.bookedSlots || []).filter((slot) => {
      const st = String(slot.status || "").toUpperCase();
      if (!["APPROVED", "CONFIRMED", "BOOKED", "IN_USE", "ACTIVE", "PAID"].includes(st)) {
        return false;
      }
      const slotStart = new Date(slot.startTime);
      const slotEnd = new Date(slot.endTime);
      return slotStart < end && slotEnd > start;
    });
    const maxQty = Number(bookedSlotsData?.quantity ?? product?.quantity ?? 1);
    return {
      selectedStart: start,
      selectedEnd: end,
      overlappingCount: activeBlocking.length,
      isSlotConflict: activeBlocking.length >= Math.max(1, maxQty),
    };
  }, [startDateTime, rentalHours, bookedSlotsData, product?.quantity]);

  const handleRentalRequest = async (event) => {
    event.preventDefault();
    setRequestError("");
    const startErr = validateStartDateTime(startDateTime);
    setDateError(startErr);
    if (startErr) {
      document.getElementById("pickup-datetime")?.focus();
      return;
    }

    try {
      setRequestLoading(true);

      const { data: sessionData } = await supabase.auth.getSession();
      const renterId = sessionData.session?.user?.id;
      if (!renterId) {
        throw new Error("Please log in before requesting an item.");
      }

      if (!selectedStart || !selectedEnd || selectedEnd <= selectedStart) {
        throw new Error("Please select a valid pickup date and time.");
      }
      if (isSlotConflict) {
        throw new Error("This time window is already fully booked. Please choose another time slot.");
      }

      const hours = Number(rentalHours || 1);
      await createBooking({
        itemId: product.itemId,
        renterId,
        lenderId: product.ownerId,
        price: Number(product.rentalPrice || 0),
        securityDeposit: Number(quote?.securityDeposit ?? product.securityDeposit ?? 0),
        rentalHours: hours,
        startTime: selectedStart.toISOString(),
        endTime: selectedEnd.toISOString(),
        deliveryMethod,
      });

      window.dispatchEvent(new Event("lendly:bookings-updated"));
      navigate("/my-rentals");
    } catch (err) {
      console.error("Booking request failed:", err);
      setRequestError(getApiErrorMessage(err, "Unable to proceed with request. Please try again."));
      setRequestLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="product-details-page">
        <Navbar />
        <main className="product-details-container">
          <DetailsSkeleton />
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="product-details-page">
        <Navbar />
        <div className="details-message">
          <h2>Product Not Found</h2>
          <p>{error || "The requested product does not exist."}</p>
          <Link to="/products" className="back-button">
            Back to Products
          </Link>
        </div>
        <Footer />
      </div>
    );
  }

  const rentAmount = Number(product.rentalPrice || 0);
  const baseRent = quote?.baseRent != null ? Number(quote.baseRent) : rentAmount * Number(rentalHours);
  const depositAmount = quote?.securityDeposit != null
    ? Number(quote.securityDeposit)
    : Number(product.securityDeposit || 0);
  const platformFee = quote?.platformFee != null
    ? Number(quote.platformFee)
    : Math.round(baseRent * 0.05);
  const deliveryFee = quote?.deliveryFee != null
    ? Number(quote.deliveryFee)
    : (deliveryMethod === "DELIVERY_PARTNER" ? 50 : 0);
  const estimatedTotal = quote?.totalPayable != null
    ? Number(quote.totalPayable)
    : baseRent + depositAmount + platformFee + deliveryFee;

  const lenderAvgRating =
    lenderReviews.length > 0
      ? lenderReviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / lenderReviews.length
      : 0;

  const isOwnListing = Boolean(
    currentUserId && product?.ownerId && String(currentUserId) === String(product.ownerId)
  );

  const imagesToShow =
    galleryImages.length > 0 ? galleryImages : [getSafeImageSrc(product.imageUrl)];
  const safeIndex = Math.min(currentSlideIndex, imagesToShow.length - 1);
  const activeImageSrc = imagesToShow[safeIndex];

  const ownerDisplayName = product?.owner?.name || lender?.name;
  const ownerDisplayLocation = product?.owner?.location || lender?.location;
  const ownerTrustScore = product?.owner?.trustScore ?? lender?.trustScore ?? 85;
  const upcomingSlots = bookedSlotsData?.bookedSlots || [];

  return (
    <div className="product-details-page">
      <Navbar />

      <main className="product-details-container">
        <div className="breadcrumb-container">
          <Link to="/">Home</Link>
          <span>/</span>
          <Link to="/products">Explore</Link>
          <span>/</span>
          <span>{product.itemName}</span>
        </div>

        <div className="product-details-card">
          <div className="details-image-section">
            <div className="details-gallery">
              <div className="details-main-image-wrap">
                <img
                  src={activeImageSrc}
                  alt={`${product.itemName || "Product"} view ${safeIndex + 1}`}
                  className="details-product-image"
                  onError={handleProductImageError}
                />

                {imagesToShow.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="details-nav-btn prev"
                      onClick={() =>
                        setCurrentSlideIndex((prev) =>
                          prev <= 0 ? imagesToShow.length - 1 : prev - 1
                        )
                      }
                      aria-label="Previous image"
                    >
                      &#8249;
                    </button>
                    <button
                      type="button"
                      className="details-nav-btn next"
                      onClick={() =>
                        setCurrentSlideIndex((prev) =>
                          prev >= imagesToShow.length - 1 ? 0 : prev + 1
                        )
                      }
                      aria-label="Next image"
                    >
                      &#8250;
                    </button>
                    <div className="details-slide-dots" role="tablist" aria-label="Slide indicators">
                      {imagesToShow.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`details-slide-dot${idx === safeIndex ? " active" : ""}`}
                          onClick={() => setCurrentSlideIndex(idx)}
                          aria-label={`Go to slide ${idx + 1}`}
                          aria-selected={idx === safeIndex}
                        />
                      ))}
                    </div>
                    <span className="details-image-counter">
                      {safeIndex + 1} / {imagesToShow.length}
                    </span>
                  </>
                )}
              </div>

              {imagesToShow.length > 1 && (
                <div className="details-thumbnails-row" role="list" aria-label="Product image thumbnails">
                  {imagesToShow.map((imgUrl, idx) => (
                    <button
                      key={`${idx}-${imgUrl.slice(0, 32)}`}
                      type="button"
                      className={`details-thumb-btn${idx === safeIndex ? " active" : ""}`}
                      onClick={() => setCurrentSlideIndex(idx)}
                      aria-label={`View image ${idx + 1}`}
                      aria-current={idx === safeIndex ? "true" : undefined}
                    >
                      <img
                        src={imgUrl}
                        alt={`${product.itemName || "Product"} thumbnail ${idx + 1}`}
                        onError={handleProductImageError}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="booked-slots-panel">
              <h3>Live Availability Schedule</h3>
              {upcomingSlots.length === 0 ? (
                <p className="slots-open-note">
                  All upcoming time slots are open ({bookedSlotsData?.quantity ?? product.quantity ?? 1} unit available).
                </p>
              ) : (
                <ul className="booked-slots-list">
                  {upcomingSlots.slice(0, 6).map((slot) => {
                    const slotStart = new Date(slot.startTime);
                    const slotEnd = new Date(slot.endTime);
                    const overlapsSelection =
                      selectedStart && selectedEnd && slotStart < selectedEnd && slotEnd > selectedStart;
                    return (
                      <li
                        key={slot.bookingId}
                        className={`booked-slot-item${overlapsSelection ? " is-conflict" : ""}`}
                      >
                        <span>
                          {slotStart.toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          –{" "}
                          {slotEnd.toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <strong className="slot-status-tag">{slot.status}</strong>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="details-info-section">
            <span className="details-category">
              {product.category || "Rental Gear"}
            </span>

            <h1>{product.itemName}</h1>

            <p className="details-description">
              {product.description || "Verified peer-to-peer rental item."}
            </p>

            <div className="price-section">
              <span>Hourly Rate</span>
              <div>
                <strong>₹{rentAmount}</strong>
                <small>/ hour</small>
              </div>
            </div>

            <div className="availability-section">
              <h3>Availability &amp; Location</h3>
              <p>
                <strong>Stock:</strong> {product.quantity ?? 1} unit(s) available
              </p>
              {product.location && (
                <p>
                  <strong>Pickup City:</strong> {product.location}
                </p>
              )}
              {product.condition && (
                <p>
                  <strong>Condition:</strong> {product.condition}
                </p>
              )}
            </div>

            <div className="lender-section">
              <h3>Product Owner</h3>
              <p className="lender-name-row">
                <span>{ownerDisplayName || "Verified Owner"}</span>
                {lenderReviews.length > 0 && (
                  <span className="lender-rating-inline">
                    <StarRating value={lenderAvgRating} />
                    {lenderAvgRating.toFixed(1)} ({lenderReviews.length}{" "}
                    {lenderReviews.length === 1 ? "review" : "reviews"})
                  </span>
                )}
              </p>

              <div style={{ marginTop: "8px", marginBottom: "6px" }}>
                <TrustScoreBadge score={ownerTrustScore} />
              </div>

              {ownerDisplayLocation && (
                <p className="lender-location">{ownerDisplayLocation}</p>
              )}
            </div>

            {isOwnListing ? (
              <div className="rental-form" style={{ padding: "16px", background: "var(--bg-surface-subtle)", borderRadius: "10px", border: "1px solid var(--border)" }}>
                <p style={{ margin: "0 0 12px", color: "var(--text)", fontWeight: 500 }}>
                  This is your own listing. Manage availability or pricing from My Listings.
                </p>
                <Link to="/my-listings" className="request-button" style={{ display: "inline-block", textAlign: "center", textDecoration: "none" }}>
                  Manage in My Listings
                </Link>
              </div>
            ) : (
              <form className="rental-form" onSubmit={handleRentalRequest} noValidate>
                <div className="form-grid-two">
                  <div className="form-group">
                    <label htmlFor="pickup-datetime">Pickup Date &amp; Time</label>
                    <input
                      id="pickup-datetime"
                      type="datetime-local"
                      value={startDateTime}
                      onChange={(e) => {
                        setStartDateTime(e.target.value);
                        if (dateError) setDateError(validateStartDateTime(e.target.value));
                      }}
                      onBlur={(e) => setDateError(validateStartDateTime(e.target.value))}
                      aria-invalid={Boolean(dateError)}
                      aria-describedby={dateError ? "pickup-datetime-error" : undefined}
                    />
                    {dateError && (
                      <span id="pickup-datetime-error" className="field-error">
                        {dateError}
                      </span>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="rental-hours">Duration</label>
                    <select
                      id="rental-hours"
                      value={rentalHours}
                      onChange={(event) => setRentalHours(Number(event.target.value))}
                    >
                      <option value={1}>1 Hour</option>
                      <option value={2}>2 Hours</option>
                      <option value={3}>3 Hours</option>
                      <option value={4}>4 Hours</option>
                      <option value={6}>6 Hours</option>
                      <option value={12}>Half Day (12 Hours)</option>
                      <option value={24}>Full Day (24 Hours)</option>
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="delivery-method">Handover Method</label>
                  <select
                    id="delivery-method"
                    value={deliveryMethod}
                    onChange={(e) => setDeliveryMethod(e.target.value)}
                  >
                    <option value="SELF_PICKUP">Self Pickup (₹0)</option>
                    <option value="DELIVERY_PARTNER">Delivery Partner (₹50 Fee)</option>
                  </select>
                </div>

                {isSlotConflict && (
                  <p className="request-error">
                    This item is already booked for the selected time slot ({overlappingCount} overlapping reservation{overlappingCount === 1 ? "" : "s"}). Please choose a different time.
                  </p>
                )}

                <div className="server-quote-card">
                  <div className="quote-row">
                    <span>Base Rent ({rentalHours}h × ₹{rentAmount})</span>
                    <span>₹{baseRent}</span>
                  </div>
                  <div className="quote-row">
                    <span>
                      Refundable deposit
                      {quote?.depositDiscountPercent > 0 && (
                        <em className="trust-discount-pill">
                          -{quote.depositDiscountPercent}% Trust Bonus
                        </em>
                      )}
                    </span>
                    <span>₹{depositAmount}</span>
                  </div>
                  <div className="quote-row">
                    <span>Platform Fee (5%)</span>
                    <span>₹{platformFee}</span>
                  </div>
                  {deliveryFee > 0 && (
                    <div className="quote-row">
                      <span>Delivery Fee</span>
                      <span>₹{deliveryFee}</span>
                    </div>
                  )}
                  <div className="quote-row total">
                    <strong>{quoteLoading ? "Calculating..." : "Estimated Total"}</strong>
                    <strong>₹{estimatedTotal}</strong>
                  </div>
                </div>

                {requestError && <p className="request-error">{requestError}</p>}

                <button
                  type="submit"
                  className="request-button"
                  disabled={requestLoading || isSlotConflict}
                >
                  {requestLoading ? "Sending Request..." : "Request to Rent"}
                </button>
              </form>
            )}

            <Link to="/products" className="back-products">
              Back to Products
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default ProductDetailsPage;
