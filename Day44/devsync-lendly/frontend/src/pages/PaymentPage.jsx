import React, { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import {
  createRazorpayOrder,
  getItemImages,
  getPaymentQuote,
  getPaymentsByBooking,
  getProductById,
  getUserById,
  verifyRazorpayPayment,
  getApiErrorMessage,
} from "../services/api";
import { supabase } from "../lib/supabase";
import {
  getSafeImageSrc,
  handleProductImageError,
  isUsableImageUrl,
  resolvePrimaryImageUrl,
} from "../utils/productImage";
import "./PaymentPage.css";

const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

function loadRazorpayCheckoutScript() {
  if (typeof window !== "undefined" && window.Razorpay) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    const existingScript = document.querySelector(
      `script[src="${RAZORPAY_CHECKOUT_SRC}"]`
    );
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
      existingScript.addEventListener("error", () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = RAZORPAY_CHECKOUT_SRC;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const PROMO_CODES = {
  LENDLY10: {
    code: "LENDLY10",
    label: "10% off rental subtotal",
    computeDiscount: (subtotal, serviceFee) =>
      subtotal > 0 ? Math.min(subtotal + serviceFee, Math.max(1, Math.round(subtotal * 0.1))) : 0,
  },
  FIRST50: {
    code: "FIRST50",
    label: "₹50 first-rental discount",
    computeDiscount: (subtotal, serviceFee) =>
      subtotal + serviceFee > 0 ? Math.min(50, subtotal + serviceFee) : 0,
  },
};

function PaymentPage() {

  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [bookingConfirmed, setBookingConfirmed] = useState(false);
  const [existingPayment, setExistingPayment] = useState(null);
  const [devOrder, setDevOrder] = useState(null);
  const [serverQuote, setServerQuote] = useState(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoError, setPromoError] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [customerInfo, setCustomerInfo] = useState({
    name: "",
    email: "",
    contact: "",
  });
  const rental = location.state || {

    productId: "",
    productName: "Rental Product",
    productImage: "",
    category: "Category",
    rentAmount: 0,
    rentalHours: 1,
    securityDeposit: 0,
    lenderName: "",
    deliveryMethod: "SELF_PICKUP",
    deliveryPartner: null

  };
  const [productImage, setProductImage] = useState(() =>
    isUsableImageUrl(rental.productImage) ? rental.productImage : ""
  );
  const [ownerName, setOwnerName] = useState(() => {
    const initial = (rental.lenderName || "").trim();
    return initial && initial !== "Your Lender" && initial !== "Lendly Member" ? initial : "";
  });

  useEffect(() => {
    const hasCustomImage = isUsableImageUrl(rental.productImage);
    if (hasCustomImage) {
      setProductImage(rental.productImage);
    }
    if (!rental.productId) return;

    let active = true;
    (async () => {
      if (!hasCustomImage) {
        try {
          const images = await getItemImages(rental.productId);
          if (active && Array.isArray(images) && images.length > 0) {
            const resolved = resolvePrimaryImageUrl(images);
            if (isUsableImageUrl(resolved)) {
              setProductImage(resolved);
            }
          }
        } catch {
          // try item fallback below
        }
      }

      if (!hasCustomImage || !ownerName) {
        try {
          const item = await getProductById(rental.productId);
          if (!active || !item) return;

          if (!hasCustomImage) {
            const resolved = resolvePrimaryImageUrl(item.images, item.imageUrl);
            if (isUsableImageUrl(resolved)) {
              setProductImage(resolved);
            }
          }

          if (!ownerName) {
            if (item.owner?.name) {
              setOwnerName(item.owner.name);
            } else if (item.ownerId) {
              try {
                const ownerUser = await getUserById(item.ownerId);
                if (active && ownerUser?.name) {
                  setOwnerName(ownerUser.name);
                }
              } catch {
                // ignore owner lookup error
              }
            }
          }
        } catch {
          // leave defaults
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [rental.productId, rental.productImage]);

  useEffect(() => {
    loadRazorpayCheckoutScript();

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        const user = data?.session?.user;
        if (!user) return;
        let profile = null;
        try {
          profile = await getUserById(user.id);
        } catch {
          profile = null;
        }
        setCustomerInfo({
          name: profile?.name || user.user_metadata?.name || "",
          email: user.email || "",
          contact: profile?.mobile || user.user_metadata?.mobile || "",
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!rental.bookingId) return;
    getPaymentQuote(rental.bookingId)
      .then((q) => {
        if (q) setServerQuote(q);
      })
      .catch(() => {});

    getPaymentsByBooking(rental.bookingId)
      .then((payments) => {
        const completed = Array.isArray(payments)
          ? payments.find((p) => ["COMPLETED", "PAID"].includes(String(p.paymentStatus || "").toUpperCase()))
          : null;
        if (completed) {
          setExistingPayment(completed);
          setBookingConfirmed(true);
        }
      })
      .catch(() => {});
  }, [rental.bookingId]);

  const rentAmount =
    Number(rental.rentAmount || 0);

  const rentalHours =
    Number(serverQuote?.rentalHours ?? rental.rentalHours ?? 1);

  const subtotal =
    Number(serverQuote?.subtotal ?? rentAmount * rentalHours);

  const securityDeposit =
    Number(serverQuote?.securityDeposit ?? rental.securityDeposit ?? 0);

  const serviceFee =
    Number(serverQuote?.serviceFee ?? Math.round(subtotal * 0.05));

  const deliveryFee =
    Number(serverQuote?.deliveryFee ?? (rental.deliveryMethod === "DELIVERY_PARTNER" ? 50 : 0));

  const discountAmount = appliedPromo
    ? appliedPromo.computeDiscount(subtotal, serviceFee)
    : 0;

  const preProcessingTotal = subtotal + securityDeposit + serviceFee + deliveryFee;
  const processingFee =
    serverQuote?.processingFee != null
      ? Number(serverQuote.processingFee)
      : Number((preProcessingTotal * 0.025).toFixed(2));

  const totalBeforeDiscount =
    serverQuote?.totalPayable != null
      ? Number(serverQuote.totalPayable)
      : Number((preProcessingTotal + processingFee).toFixed(2));

  const totalAmount = Math.max(
    0,
    Number((totalBeforeDiscount - discountAmount).toFixed(2))
  );

  const handleApplyPromo = (rawCode) => {
    const code = (rawCode ?? promoInput).trim().toUpperCase();
    setPromoError("");
    if (!code) {
      setPromoError("Enter a promo code such as LENDLY10 or FIRST50.");
      return;
    }
    const matched = PROMO_CODES[code];
    if (!matched) {
      setPromoError("Invalid promo code. Try LENDLY10 or FIRST50.");
      return;
    }
    setPromoInput(matched.code);
    setAppliedPromo(matched);
    setPromoOpen(true);
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoInput("");
    setPromoError("");
  };

  const handlePayment = async (event) => {
    event.preventDefault();

    try {
      setLoading(true);
      setError("");

      if (!termsAccepted) {
        throw new Error("Please accept the Rental & Deposit Policy before paying.");
      }

      if (!rental.bookingId) {
        throw new Error("Payment is available after lender approval.");
      }

      const amountInPaise = Math.round(Number(totalAmount || 0) * 100);
      if (amountInPaise <= 0) {
        throw new Error("Total payable amount must be greater than zero.");
      }

      const order = await createRazorpayOrder({
        bookingId: rental.bookingId,
        amount: amountInPaise,
      });

      if (order?.breakdown) {
        setServerQuote(order.breakdown);
      }

      if (order?.devFallback) {
        setDevOrder(order);
        setLoading(false);
        return;
      }

      const scriptLoaded = await loadRazorpayCheckoutScript();
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error("Unable to load Razorpay Checkout. Please check your internet connection.");
      }

      const razorpayKey = order?.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!razorpayKey) {
        throw new Error("Razorpay Key ID is missing.");
      }

      const options = {
        key: razorpayKey,
        amount: order.amount ?? amountInPaise,
        currency: order.currency || "INR",
        name: "Lendly (NeighborKit)",
        description: `Rental payment for ${rental.productName || "Item"} (#${rental.bookingId})`,
        order_id: order.orderId,
        prefill: {
          name: customerInfo.name || undefined,
          email: customerInfo.email || undefined,
          contact: customerInfo.contact || undefined,
        },
        notes: {
          bookingId: String(rental.bookingId),
          promoCode: appliedPromo?.code || "",
        },
        theme: {
          color: "#4338ca",
        },
        handler: async (razorpayResponse) => {
          try {
            setLoading(true);
            setError("");
            await verifyRazorpayPayment({
              bookingId: rental.bookingId,
              razorpay_order_id: razorpayResponse.razorpay_order_id,
              razorpay_payment_id: razorpayResponse.razorpay_payment_id,
              razorpay_signature: razorpayResponse.razorpay_signature,
              amount: totalAmount,
            });

            window.dispatchEvent(new Event("lendly:bookings-updated"));
            window.dispatchEvent(new Event("lendly:notifications-updated"));
            navigate("/my-rentals", {
              replace: true,
              state: {
                paymentSuccess: true,
                bookingId: rental.bookingId,
                productName: rental.productName || "Rental Item",
                amountPaid: totalAmount,
                paymentId: razorpayResponse.razorpay_payment_id,
              },
            });
          } catch (verifyErr) {
            console.error("Payment verification error:", verifyErr);
            const verifyData = verifyErr.response?.data;
            setError(
              verifyData?.detail ||
                verifyData?.message ||
                (typeof verifyData === "string" ? verifyData : null) ||
                verifyErr.message ||
                "Payment verification failed. Please contact support if amount was debited."
            );
            setLoading(false);
          }
        },
        modal: {
          ondismiss: () => {
            setLoading(false);
          },
        },
      };

      const razorpayInstance = new window.Razorpay(options);
      razorpayInstance.on("payment.failed", (failureResponse) => {
        const reason =
          failureResponse?.error?.description ||
          failureResponse?.error?.reason ||
          "Payment failed in Razorpay Checkout.";
        setError(reason);
        setLoading(false);
      });
      razorpayInstance.open();
    } catch (error) {
      console.error("Payment error:", error);
      setError(getApiErrorMessage(error, "Payment failed. Please try again."));
      setLoading(false);
    }
  };

  const handleDevFallbackConfirm = async (event) => {
    event.preventDefault();
    if (!devOrder) return;

    try {
      setLoading(true);
      setError("");
      const paymentId = `pay_dev_${Date.now()}`;
      await verifyRazorpayPayment({
        bookingId: rental.bookingId,
        razorpay_order_id: devOrder.orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: "dev_local_signature",
        amount: totalAmount,
      });

      setDevOrder(null);
      window.dispatchEvent(new Event("lendly:bookings-updated"));
      window.dispatchEvent(new Event("lendly:notifications-updated"));
      navigate("/my-rentals", {
        replace: true,
        state: {
          paymentSuccess: true,
          bookingId: rental.bookingId,
          productName: rental.productName || "Rental Item",
          amountPaid: totalAmount,
          paymentId,
        },
      });
    } catch (devErr) {
      console.error("Dev checkout verification failed:", devErr);
      setError(getApiErrorMessage(devErr, "Payment verification failed."));
      setLoading(false);
    }
  };


  return (

    <div className="payment-page">

      <Navbar />

      <div className="payment-breadcrumb">

        <Link to="/">
          Home
        </Link>

        <span>
          /
        </span>

        <Link to="/products">
          Products
        </Link>

        <span>
          /
        </span>

        <span>
          Payment
        </span>

      </div>

      <section className="payment-header">

        <h1>
          Complete Your Payment
        </h1>

        <p>
          Review your rental details and complete
          the payment securely.
        </p>

      </section>


      <main className="payment-container">

        <div className="payment-layout">

          <section className="rental-summary">

            <h2>
              Rental Summary
            </h2>


            <div className="payment-product">

              <div className="payment-product-image">

                <img
                  src={getSafeImageSrc(productImage)}
                  alt={rental.productName || "Rental Product"}
                  onError={handleProductImageError}
                />

              </div>


              <div className="payment-product-info">

                <span>
                  {rental.category}
                </span>

                <h3>
                  {rental.productName}
                </h3>

                <p>
                  {ownerName ? `Owner: ${ownerName}` : "Verified Owner"}
                </p>

              </div>

            </div>


            <div className="rental-information">

              <div className="information-row">

                <span>
                  Rental Duration
                </span>

                <strong>
                  {rentalHours} hour
                  {rentalHours > 1 ? "s" : ""}
                </strong>

              </div>


              <div className="information-row">

                <span>
                  Rent per Hour
                </span>

                <strong>
                  ₹{rentAmount}
                </strong>

              </div>

            </div>


            <div className="price-breakdown">

              <h3>
                Price Details
              </h3>

              <div className="price-row">

                <span>
                  Rental Subtotal ({rentalHours}h × ₹{rentAmount})
                </span>

                <span>
                  ₹{subtotal}
                </span>

              </div>

              <div className="price-row">

                <span>
                  Security Deposit (Refundable)
                </span>

                <span>
                  ₹{securityDeposit}
                </span>

              </div>

              <div className="price-row">

                <span>
                  Platform Service Fee (5%)
                </span>

                <span>
                  ₹{serviceFee}
                </span>

              </div>

              {rental.deliveryMethod === "DELIVERY_PARTNER" && (
                <>
                  <div className="price-row">
                    <span>Delivery Fee</span>
                    <span>₹{deliveryFee}</span>
                  </div>
                  <div className="price-row" style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: "-10px", borderBottom: "none" }}>
                    <span>Partner: {rental.deliveryPartner || "Assigned Delivery Partner"}</span>
                  </div>
                </>
              )}

              <div className="price-row">
                <span>Payment Processing Fee (2.5%)</span>
                <span>₹{processingFee}</span>
              </div>

              {discountAmount > 0 && appliedPromo && (
                <div className="price-row discount-row">
                  <span>Promo ({appliedPromo.code})</span>
                  <span>- ₹{discountAmount}</span>
                </div>
              )}

              <div className="price-row total-row">

                <strong>
                  Total Amount
                </strong>

                <strong>
                  ₹{totalAmount}
                </strong>

              </div>

            </div>

          </section>

          <section className="payment-section">

            <h2>Pay with Razorpay</h2>

            <p className="payment-description">
              Complete your rental checkout securely via Razorpay Test Mode. UPI, QR, Cards, NetBanking, and Wallets are handled directly inside Razorpay Checkout.
            </p>

            <form
              onSubmit={handlePayment}
              className="payment-form"
            >

              <div className="payment-method-card selected" style={{ cursor: "default" }}>
                <div className="payment-method-text">
                  <div className="payment-method-title-row">
                    <strong>Razorpay Standard Checkout (Test Mode)</strong>
                    <span className="payment-method-badge">UPI • QR • Card • NetBanking</span>
                  </div>
                  <span>Click Pay below to open Razorpay Checkout and select your preferred payment method.</span>
                </div>
              </div>

              <div className="promo-box">
                <button
                  type="button"
                  className="promo-toggle-btn"
                  onClick={() => setPromoOpen((prev) => !prev)}
                >
                  <span>Have a promo code?</span>
                  <span className="promo-toggle-hint">
                    {appliedPromo ? `${appliedPromo.code} applied (-₹${discountAmount})` : promoOpen ? "Hide" : "Apply"}
                  </span>
                </button>

                {(promoOpen || appliedPromo) && (
                  <div className="promo-panel">
                    {appliedPromo ? (
                      <div className="promo-applied-bar">
                        <span>
                          <strong>{appliedPromo.code}</strong> • {appliedPromo.label} (-₹{discountAmount})
                        </span>
                        <button
                          type="button"
                          className="promo-remove-btn"
                          onClick={handleRemovePromo}
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="promo-input-row">
                          <input
                            type="text"
                            value={promoInput}
                            onChange={(e) => setPromoInput(e.target.value)}
                            placeholder="Enter code (e.g. LENDLY10 or FIRST50)"
                            aria-label="Promo code"
                          />
                          <button
                            type="button"
                            className="promo-apply-btn"
                            onClick={() => handleApplyPromo()}
                          >
                            Apply
                          </button>
                        </div>
                        <div className="promo-chips">
                          <button type="button" onClick={() => handleApplyPromo("LENDLY10")}>
                            LENDLY10 (10% off)
                          </button>
                          <button type="button" onClick={() => handleApplyPromo("FIRST50")}>
                            FIRST50 (₹50 off)
                          </button>
                        </div>
                        {promoError && <p className="promo-error">{promoError}</p>}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="escrow-protection-box">
                <div className="escrow-badge-title">Refundable deposit</div>
                <p>
                  Your deposit is refunded after the owner confirms the return, minus any confirmed damage.
                </p>
              </div>

              <label className="terms-agreement-row">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                />
                <span>
                  I agree to return the item on time in the same condition and accept Lendly&apos;s Rental &amp; Deposit Policy.
                </span>
              </label>

              {error && (

                <p className="payment-error">
                  {error}
                </p>

              )}

              <button
                type="submit"
                className="pay-button"
                disabled={loading || !termsAccepted}
              >

                {loading
                  ? "Processing Payment..."
                  : `Pay ₹${totalAmount}`}

              </button>

              <p className="secure-payment">
                Secured by Razorpay Test Mode • Supports UPI, Cards &amp; NetBanking

              </p>

            </form>


            <Link
              to="/products"
              className="back-products"
            >
              Back to Products
            </Link>

          </section>

        </div>

      </main>

      {devOrder && (
        <div className="booking-modal-overlay">
          <div className="booking-modal-card">
            <h2>Razorpay Local Test Checkout</h2>
            <p className="booking-modal-subtitle">
              Local test fallback active for Booking #{rental.bookingId} (₹{totalAmount}). Add live Razorpay Test Mode keys in <code>backend/.env</code> to launch the hosted Razorpay modal.
            </p>

            <form onSubmit={handleDevFallbackConfirm} style={{ display: "grid", gap: "12px", textAlign: "left" }}>
              <div className="booking-modal-details">
                <div className="modal-detail-row">
                  <span>Order ID</span>
                  <strong>{devOrder.orderId}</strong>
                </div>
                <div className="modal-detail-row">
                  <span>Amount</span>
                  <strong>₹{totalAmount} ({devOrder.amount} paise)</strong>
                </div>
              </div>

              {error && <p className="payment-error">{error}</p>}

              <div className="booking-modal-actions">
                <button
                  type="button"
                  className="modal-action-btn secondary"
                  onClick={() => setDevOrder(null)}
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="modal-action-btn primary"
                  disabled={loading}
                >
                  {loading ? "Verifying..." : `Complete Test Payment (₹${totalAmount})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bookingConfirmed && (
        <div className="booking-modal-overlay">
          <div className="booking-modal-card">
            <div className="booking-modal-icon"></div>
            <h2>Booking Confirmed!</h2>
            <p className="booking-modal-subtitle">
              Your payment of <strong>₹{totalAmount}</strong> was successful. The item is now reserved and the available count has been updated!
            </p>

            <div className="booking-modal-details">
              <div className="modal-detail-row">
                <span>Product</span>
                <strong>{rental.productName || "Rental Item"}</strong>
              </div>
              <div className="modal-detail-row">
                <span>Booking ID</span>
                <strong>#{rental.bookingId}</strong>
              </div>
              <div className="modal-detail-row">
                <span>Duration</span>
                <strong>{rentalHours} Hour(s)</strong>
              </div>

              <div className="summary-row">
                <span>Rental Subtotal</span>
                <span>₹{subtotal}</span>
              </div>

              <div className="summary-row">
                <span>Security Deposit (Refundable)</span>
                <span>₹{securityDeposit}</span>
              </div>

              <div className="summary-row">
                <span>Platform Fee (5%)</span>
                <span>₹{serviceFee}</span>
              </div>

              {rental.deliveryMethod === "DELIVERY_PARTNER" && (
                <>
                  <div className="summary-row">
                    <span>Delivery Fee</span>
                    <span>₹{deliveryFee}</span>
                  </div>
                  <div className="summary-row delivery-partner-info">
                    <small>Delivery Partner: {rental.deliveryPartner || "Assigned Delivery Partner"}</small>
                  </div>
                </>
              )}

              <div className="modal-detail-row">
                <span>Total Paid</span>
                <strong>₹{totalAmount}</strong>
              </div>
              <div className="modal-detail-row">
                <span>Status</span>
                <span className="modal-status-badge">CONFIRMED</span>
              </div>
            </div>

            <div className="booking-modal-actions">
              <button
                className="modal-action-btn primary"
                onClick={() => navigate("/my-rentals")}
              >
                View Pickup QR in My Rentals
              </button>
              <button
                className="modal-action-btn secondary"
                onClick={() => navigate("/products")}
              >
                Explore More Products
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />

    </div>

  );
}

export default PaymentPage;