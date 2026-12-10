import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import {
	getBookingsByRenter,
	createReturn,
	createReview,
	submitBorrowerClaimResponse,
	getItemImages,
	getProductById,
	getReviewsByReviewer,
	uploadImageToStorage,
	getApiErrorMessage,
} from "../services/api";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import InnovativeToast from "../components/InnovativeNotification";
import QrHandoverModal from "../components/QrHandoverModal";
import ImageCaptureUploader from "../components/ImageCaptureUploader";
import { WorkflowListSkeleton } from "../components/SkeletonLoader";
import { isUsableImageUrl, resolvePrimaryImageUrl } from "../utils/productImage";
import {
	IconStar,
	IconCheck,
	IconX,
	IconCalendar,
	IconClock,
	IconMapPin,
	IconPackage,
	IconChevronDown,
	IconAlertTriangle,
} from "../components/Icons";
import BookingStepLine from "../components/BookingStepLine";
import {
	OvertimeBadge,
	OvertimeBreakdownCard,
	estimateLiveOvertime,
} from "../components/OvertimeBanner";
import "./WorkflowPage.css";

function MyRentalsPage() {
	const navigate = useNavigate();
	const location = useLocation();
	const [bookings, setBookings] = useState([]);
	const [toast, setToast] = useState(null);
	const [returnModalBooking, setReturnModalBooking] = useState(null);
	const [qrModalBooking, setQrModalBooking] = useState(null);
	const [reviewModalBooking, setReviewModalBooking] = useState(null);
	const [returnCondition, setReturnCondition] = useState("Good Condition");
	const [returnRemarks, setReturnRemarks] = useState("");
	const [returnPhotos, setReturnPhotos] = useState([]);
	const [reviewRating, setReviewRating] = useState(5);
	const [reviewComment, setReviewComment] = useState("");
	const [reviewTags, setReviewTags] = useState([]);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [loading, setLoading] = useState(true);
	const [renterId, setRenterId] = useState(null);
	const [message, setMessage] = useState("");
	const [myReviews, setMyReviews] = useState([]);
	const [expandedCompletedMap, setExpandedCompletedMap] = useState({});
	const [responseBookingId, setResponseBookingId] = useState(null);
	const [responseText, setResponseText] = useState("");
	const [responseFiles, setResponseFiles] = useState([]);

	function parsePhotoList(raw, fallbackUrl = null) {
		const list = [];
		if (Array.isArray(raw)) {
			list.push(...raw);
		} else if (typeof raw === "string" && raw.trim()) {
			const trimmed = raw.trim();
			if (trimmed.startsWith("[")) {
				try {
					const parsed = JSON.parse(trimmed);
					if (Array.isArray(parsed)) list.push(...parsed);
				} catch {
					list.push(...trimmed.split(",").map((s) => s.trim()));
				}
			} else {
				list.push(...trimmed.split(",").map((s) => s.trim()));
			}
		}
		if (fallbackUrl && !list.includes(fallbackUrl)) {
			list.unshift(fallbackUrl);
		}
		return list.filter(Boolean);
	}

	const handleSubmitBorrowerResponse = async (booking) => {
		const damageId = booking?.damageReport?.damageId;
		if (!damageId) return;
		const trimmedResponse = String(responseText || "").trim();
		if (!trimmedResponse) {
			setToast({
				type: "error",
				title: "Response Required",
				message: "Please write your explanation before submitting.",
			});
			return;
		}
		try {
			setIsSubmitting(true);
			const uploadedUrls = [];
			for (const entry of responseFiles) {
				const fileObj = entry instanceof File ? entry : entry?.file;
				if (fileObj) {
					const url = await uploadImageToStorage(`damage/${booking.bookingId}/borrower`, fileObj);
					if (url) uploadedUrls.push(url);
				}
			}
			await submitBorrowerClaimResponse(damageId, {
				response: trimmedResponse,
				photos: uploadedUrls,
			});
			setResponseBookingId(null);
			setResponseText("");
			setResponseFiles([]);
			setToast({
				type: "success",
				title: "Response Submitted",
				message: "Your response and photos have been attached to the claim for admin review.",
			});
			await loadBookings(false);
		} catch (err) {
			console.error("Failed to submit borrower response:", err);
			setToast({
				type: "error",
				title: "Submission Failed",
				message: getApiErrorMessage(err, "Could not submit your response. Please try again."),
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	const toggleCompletedCard = (bookingId) => {
		setExpandedCompletedMap((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
	};

	const optimisticUpdate = (bookingId, patch) => {
		setBookings((prev) =>
			prev.map((b) => (b.bookingId === bookingId ? { ...b, ...patch } : b))
		);
	};

	const loadBookings = useCallback(async (showSkeleton = false) => {
		const { data } = await supabase.auth.getSession();
		const activeRenterId = data.session?.user?.id || null;
		setRenterId(activeRenterId);
		if (!activeRenterId) {
			setLoading(false);
			setMessage("Please log in to see your rental requests.");
			return;
		}
		try {
			if (showSkeleton) setLoading(true);
			const fetched = await getBookingsByRenter(activeRenterId);
			getReviewsByReviewer(activeRenterId)
				.then(setMyReviews)
				.catch(() => setMyReviews([]));

			if (!fetched || fetched.length === 0) {
				setBookings([]);
				setMessage("No rental requests found.");
				return;
			}

			const bookingsWithItems = await Promise.all(
				fetched.map(async (booking) => {
					try {
						const item = await getProductById(booking.itemId);
						let resolvedImage = isUsableImageUrl(item?.imageUrl) ? item.imageUrl : "";
						if (!resolvedImage && Array.isArray(item?.images) && item.images.length > 0) {
							resolvedImage = resolvePrimaryImageUrl(item.images);
						}
						if (!resolvedImage && booking.itemId) {
							try {
								const imgs = await getItemImages(booking.itemId);
								if (Array.isArray(imgs) && imgs.length > 0) {
									resolvedImage = resolvePrimaryImageUrl(imgs);
								}
							} catch {
								// ignore image lookup failures
							}
						}
						return {
							...booking,
							item: item ? { ...item, imageUrl: resolvedImage || item.imageUrl } : null,
						};
					} catch {
						return booking;
					}
				})
			);

			setBookings(bookingsWithItems);
			setMessage("");
		} catch (error) {
			console.error("Failed to load rentals:", error);
			setMessage(getApiErrorMessage(error, "Unable to load your rental requests."));
		} finally {
			setLoading(false);
		}
	}, []);

	const handleReturn = async () => {
		if (!returnModalBooking) return;
		try {
			setIsSubmitting(true);
			const uploadedUrls = [];
			for (const item of returnPhotos) {
				const fileObj = item instanceof File ? item : item.file;
				const publicUrl = await uploadImageToStorage(
					`returns/${returnModalBooking.bookingId}`,
					fileObj
				);
				uploadedUrls.push(publicUrl);
			}

			const fullRemarks = `[Condition: ${returnCondition}] ${returnRemarks || "Returned in good shape"}`;
			await createReturn({
				bookingId: returnModalBooking.bookingId,
				remarks: fullRemarks,
				condition: returnCondition,
				status: "RETURNED",
				returnPhotos: uploadedUrls,
			});
			optimisticUpdate(returnModalBooking.bookingId, {
				status: "RETURNED",
				returnPhotos: uploadedUrls,
			});
			setReturnModalBooking(null);
			setReturnRemarks("");
			setReturnPhotos([]);
			window.dispatchEvent(new Event("lendly:bookings-updated"));
			window.dispatchEvent(new Event("lendly:notifications-updated"));
			setToast({
				type: "success",
				title: "Return Submitted!",
				message: "Your return & photos have been uploaded. The lender will run Gemini AI verification shortly.",
			});
			loadBookings(false);
		} catch (error) {
			console.error("Error returning item:", error);
			setToast({
				type: "error",
				title: "Return Failed",
				message: getApiErrorMessage(error, "Unable to submit return. Please try again."),
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleReview = async () => {
		if (!reviewModalBooking) return;
		try {
			setIsSubmitting(true);
			const { data } = await supabase.auth.getSession();
			const reviewerId = data.session?.user?.id || null;
			if (!reviewerId) {
				throw new Error("Please log in to submit a review.");
			}
			const fullComment = reviewTags.length > 0
				? `[${reviewTags.join(", ")}] ${reviewComment}`
				: reviewComment;

			const savedReview = await createReview({
				bookingId: reviewModalBooking.bookingId,
				reviewerId,
				revieweeId: reviewModalBooking.lenderId,
				rating: Number(reviewRating),
				comment: fullComment,
			});
			setMyReviews((prev) => [
				...prev.filter((r) => r.bookingId !== reviewModalBooking.bookingId),
				savedReview || { bookingId: reviewModalBooking.bookingId, rating: reviewRating, comment: fullComment },
			]);
			setReviewModalBooking(null);
			setReviewRating(5);
			setReviewComment("");
			setReviewTags([]);
			setToast({
				type: "success",
				title: "Review Published!",
				message: "Thank you! Your feedback helps other borrowers in the community.",
			});
			loadBookings();
		} catch (error) {
			console.error("Error submitting review:", error);
			setToast({
				type: "error",
				title: "Review Failed",
				message: "Unable to submit review. Please try again.",
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	const toggleReviewTag = (tag) => {
		setReviewTags((prev) =>
			prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
		);
	};

	useEffect(() => {
		if (location.state?.paymentSuccess) {
			const { bookingId, productName, amountPaid, paymentId } = location.state;
			setToast({
				type: "success",
				title: "Payment Successful!",
				message: `Paid ₹${amountPaid} for ${productName || `Booking #${bookingId}`}${paymentId ? ` (${paymentId})` : ""}. Your Pickup QR is now ready.`,
			});
			navigate(location.pathname, { replace: true, state: {} });
		}
	}, [location.pathname, location.state, navigate]);

	useEffect(() => {
		loadBookings(true);
	}, [loadBookings]);

	useRealtimeSync({
		channelName: `myrentals-live-${renterId || "anon"}`,
		enabled: Boolean(renterId),
		subscriptions: renterId
			? [{ table: "bookings", filter: `renter_id=eq.${renterId}` }]
			: [],
		onSync: () => loadBookings(false),
		pollIntervalMs: 25000,
	});

	return (
		<div className="workflow-page">
			<Navbar />
			<main className="workflow-content">
				<div className="workflow-heading">
					<div>
						<p className="workflow-kicker">Borrower Dashboard</p>
						<h1>My Rental Requests</h1>
						<p>Track live request approvals, complete Razorpay checkout, and submit return evidence.</p>
					</div>
					<Link to="/products" className="workflow-button secondary">
						Browse Items
					</Link>
				</div>

				{loading && <WorkflowListSkeleton count={3} />}
				{!loading && message && <p className="workflow-message">{message}</p>}

				{!loading && bookings.length > 0 && (
				<div className="workflow-list">
					{bookings.map((booking) => {
						const isCompleted = booking.status === "COMPLETED";
						const isCompletedExpanded = Boolean(expandedCompletedMap[booking.bookingId]);
						const isReviewed = Boolean(
							booking.renterReviewed ||
							booking.renterReview ||
							myReviews.some((r) => r.bookingId === booking.bookingId)
						);
						const claim = booking.damageReport || null;
						const claimStatus = String(
							booking.claimStatus || claim?.status || ""
						).toUpperCase();
						const hasOpenClaim =
							booking.status === "DAMAGE_CLAIMED" ||
							["PENDING", "UNDER_REVIEW", "DISPUTED", "OPEN"].includes(claimStatus);
						const hasResolvedClaim = [
							"APPROVED",
							"PARTIALLY_APPROVED",
							"REJECTED",
						].includes(claimStatus);
						const evidencePhotos = parsePhotoList(
							claim?.evidencePhotos,
							claim?.imageUrl
						);
						const borrowerPhotos = parsePhotoList(claim?.borrowerPhotos);
						const depositPayout = (booking.payouts || []).find((p) =>
							["BORROWER_DEPOSIT_REFUND", "DEPOSIT_REFUND"].includes(p.type)
						);

						if (isCompleted && !isCompletedExpanded) {
							return (
								<article
									className="workflow-card"
									key={booking.bookingId}
									onClick={() => toggleCompletedCard(booking.bookingId)}
									style={{ cursor: "pointer" }}
								>
									<div className="completed-compact-row">
										<div className="completed-compact-main">
											<div className="completed-compact-info">
												<strong className="item-title">
													{booking.item?.itemName || `Item #${booking.itemId}`}
												</strong>
												<span className="completed-compact-sub">
													Booking #{booking.bookingId} ·{" "}
													{booking.createdAt
														? new Date(booking.createdAt).toLocaleDateString()
														: ""}
												</span>
											</div>
										</div>
										<div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
											<OvertimeBadge booking={booking} />
											<strong className={`status status-${booking.status.toLowerCase()}`}>
												{booking.status}
											</strong>
											<IconChevronDown size={16} />
										</div>
									</div>
								</article>
							);
						}

						return (
						<article className="workflow-card" key={booking.bookingId}>
							<div className="card-header-row">
								<div className="card-header-left">
									<span className="workflow-label">Booking #{booking.bookingId}</span>
									{booking.createdAt && (
										<span className="booking-timestamp">
											Placed on {new Date(booking.createdAt).toLocaleDateString()}
										</span>
									)}
								</div>
								<div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
									<OvertimeBadge booking={booking} />
									<strong className={`status status-${booking.status.toLowerCase()}`}>
										{booking.status}
									</strong>
									{isCompleted && (
										<button
											type="button"
											className="toggle-reviews-btn"
											onClick={() => toggleCompletedCard(booking.bookingId)}
										>
											Collapse
										</button>
									)}
								</div>
							</div>

							<BookingStepLine
								status={booking.status}
								reviewed={isReviewed}
								hasClaim={hasOpenClaim}
								claimStatus={claimStatus}
							/>

							{booking.status === "REJECTED" && booking.rejectionReason && (
								<p className="booking-rejection-reason">{booking.rejectionReason}</p>
							)}

							<div className="card-main-content">
								<div className="item-title-row">
									<h2 className="item-title">
										{booking.item?.itemName || `Item #${booking.itemId}`}
									</h2>
								</div>

								<div className="item-meta-bar">
									{booking.item?.location && (
										<span className="meta-item">
											<IconMapPin size={14} />
											{booking.item.location}
										</span>
									)}
									<span className="meta-item meta-price">
										Rent: ₹{booking.price ?? booking.item?.rentalPrice ?? "-"}
									</span>
									{(booking.securityDeposit != null || booking.item?.securityDeposit != null) && (
										<span className="meta-item">
											Deposit: ₹{booking.securityDeposit ?? booking.item?.securityDeposit}
										</span>
									)}
								</div>

								<div className="schedule-grid">
									<div className="schedule-block">
										<span className="schedule-label">
											<IconCalendar size={12} />
											Rental Start
										</span>
										<span className="schedule-value">
											{new Date(booking.startTime).toLocaleString([], {
												dateStyle: "medium",
												timeStyle: "short",
											})}
										</span>
									</div>
									<div className="schedule-block">
										<span className="schedule-label">
											<IconClock size={12} />
											Rental End
										</span>
										<span className="schedule-value">
											{new Date(booking.endTime).toLocaleString([], {
												dateStyle: "medium",
												timeStyle: "short",
											})}
										</span>
									</div>
								</div>
								<OvertimeBreakdownCard booking={booking} role="borrower" />
							</div>

							{claim && claimStatus !== "WITHDRAWN" && (
								<div className={`claim-status-card ${hasResolvedClaim ? "resolved" : ""}`} style={{ marginTop: "12px" }}>
									<div className="claim-status-header">
										<h4 className="claim-status-title">
											<IconAlertTriangle size={16} />
											{hasResolvedClaim ? "Damage Claim Resolved" : "Damage Claim Filed by Owner"}
										</h4>
										<span className={`claim-status-pill ${claimStatus.toLowerCase()}`}>
											{claimStatus.replace(/_/g, " ") || "PENDING"}
										</span>
									</div>
									<div className="claim-status-meta">
										<span>
											Claimed:{" "}
											<strong>
												₹{Number(claim.claimedAmount ?? claim.damageCost ?? 0).toFixed(2)}
											</strong>
										</span>
										{hasResolvedClaim && (
											<span>
												Approved:{" "}
												<strong>₹{Number(claim.approvedAmount ?? 0).toFixed(2)}</strong>
											</span>
										)}
									</div>
									{claim.damageDescription && (
										<p className="claim-status-desc">{claim.damageDescription}</p>
									)}
									{evidencePhotos.length > 0 && (
										<div className="claim-photo-strip">
											{evidencePhotos.map((src, idx) => (
												<a key={idx} href={src} target="_blank" rel="noreferrer">
													<img src={src} alt={`Claim evidence ${idx + 1}`} className="claim-photo-thumb" />
												</a>
											))}
										</div>
									)}
									{claim.resolutionNote && (
										<p className="claim-status-desc">
											<strong>Admin Note:</strong> {claim.resolutionNote}
										</p>
									)}

									{claim.borrowerResponse ? (
										<div className="claim-borrower-reply">
											<strong>Your Response:</strong> {claim.borrowerResponse}
											{borrowerPhotos.length > 0 && (
												<div className="claim-photo-strip" style={{ marginTop: "8px" }}>
													{borrowerPhotos.map((src, idx) => (
														<a key={idx} href={src} target="_blank" rel="noreferrer">
															<img src={src} alt={`Your photo ${idx + 1}`} className="claim-photo-thumb" />
														</a>
													))}
												</div>
											)}
										</div>
									) : hasOpenClaim ? (
										responseBookingId === booking.bookingId ? (
											<div className="claim-evidence-form">
												<textarea
													className="workflow-input"
													rows={3}
													placeholder="Explain the condition at return or dispute this claim..."
													value={responseText}
													onChange={(e) => setResponseText(e.target.value)}
												/>
												<ImageCaptureUploader
													maxFiles={4}
													files={responseFiles}
													onChange={setResponseFiles}
													label="Evidence Photos"
													hint="Up to 4 photos (camera or files)"
													disabled={isSubmitting}
												/>
												<div className="return-actions-row">
													<button
														type="button"
														className="workflow-button success sm"
														disabled={isSubmitting}
														onClick={() => handleSubmitBorrowerResponse(booking)}
													>
														{isSubmitting ? "Submitting..." : "Submit Response"}
													</button>
													<button
														type="button"
														className="workflow-button secondary sm"
														disabled={isSubmitting}
														onClick={() => {
															setResponseBookingId(null);
															setResponseText("");
															setResponseFiles([]);
														}}
													>
														Cancel
													</button>
												</div>
											</div>
										) : (
											<div className="return-actions-row">
												<button
													type="button"
													className="workflow-button secondary"
													onClick={() => setResponseBookingId(booking.bookingId)}
												>
													Respond to Claim
												</button>
											</div>
										)
									) : null}
								</div>
							)}

							{(booking.depositStatus || depositPayout) && (
								<div className="claim-status-card resolved" style={{ marginTop: "10px" }}>
									<div className="claim-status-header">
										<h4 className="claim-status-title">Deposit &amp; Refund Status</h4>
										{booking.depositStatus && (
											<span className="claim-status-pill">
												{booking.depositStatus.replace(/_/g, " ")}
											</span>
										)}
									</div>
									<div className="claim-status-meta">
										{(hasOpenClaim || ["ON_HOLD", "HELD_FOR_CLAIM"].includes(String(booking.depositStatus || "").toUpperCase())) && (
											<span>
												Held Deposit:{" "}
												<strong>
													₹{Number(booking.heldDepositAmount ?? booking.securityDeposit ?? 0).toFixed(2)}
												</strong>{" "}
												(Pending admin claim resolution)
											</span>
										)}
										{!hasOpenClaim && (booking.refundedAmount != null || Number(booking.refundedAmount || 0) > 0) && (
											<span>
												Refundable: <strong>₹{Number(booking.refundedAmount || 0).toFixed(2)}</strong>
											</span>
										)}
										{Number(booking.deductedAmount || 0) > 0 && (
											<span>
												Deducted: <strong>₹{Number(booking.deductedAmount).toFixed(2)}</strong>
											</span>
										)}
										{Number(booking.overtimeBalanceDue || 0) > 0 && (
											<span>
												Overtime Balance Due:{" "}
												<strong>₹{Number(booking.overtimeBalanceDue).toFixed(2)}</strong>
											</span>
										)}
										{depositPayout && (
											<span>
												Refund Status:{" "}
												<strong>
													{depositPayout.status === "SENT"
														? `Refund Initiated${
																depositPayout.sentAt || depositPayout.paidAt
																	? ` on ${new Date(depositPayout.sentAt || depositPayout.paidAt).toLocaleDateString()}`
																	: ""
														  }${depositPayout.referenceNo ? ` (Ref: ${depositPayout.referenceNo})` : ""}`
														: `Processing (${depositPayout.status})`}
												</strong>
											</span>
										)}
									</div>
								</div>
							)}

							<div className="card-actions-bar">
								{["RETURNED", "COMPLETED"].includes(booking.status) && (
									myReviews.some((r) => r.bookingId === booking.bookingId) ? (
										<span className="workflow-button star-btn disabled" title="You already reviewed this lender">
											<IconCheck size={14} />
											Reviewed
										</span>
									) : (
										<button
											className="workflow-button star-btn"
											onClick={() => setReviewModalBooking(booking)}
											title="Leave a review for this lender"
										>
											<IconStar size={14} />
											Review Lender
										</button>
									)
								)}

								{booking.status === "APPROVED" && (
									<button
										className="workflow-button success"
										onClick={() => {
											const diffMs = booking.startTime && booking.endTime
												? new Date(booking.endTime).getTime() - new Date(booking.startTime).getTime()
												: 0;
											const hours = Number(booking.rentalHours) || Math.max(1, Math.round(diffMs / (1000 * 60 * 60)));
											const unitPrice = Number(booking.price ?? booking.item?.rentalPrice ?? 0);
											const deposit = Number(booking.securityDeposit ?? booking.item?.securityDeposit ?? 0);
											navigate("/payment", {
												state: {
													bookingId: booking.bookingId,
													productId: booking.itemId,
													productName: booking.item?.itemName || `Item #${booking.itemId}`,
													productImage: booking.item?.imageUrl || "",
													category: booking.item?.category || "Equipment",
													rentAmount: unitPrice,
													rentalHours: hours,
													securityDeposit: deposit,
													lenderName: booking.lenderName || booking.item?.owner?.name || "Lendly Member",
													deliveryMethod: booking.deliveryMethod,
													deliveryPartner: booking.deliveryPartner,
												},
											});
										}}
									>
										<IconCheck size={14} />
										Pay Now (₹{(() => {
											const diffMs = booking.startTime && booking.endTime
												? new Date(booking.endTime).getTime() - new Date(booking.startTime).getTime()
												: 0;
											const hours = Number(booking.rentalHours) || Math.max(1, Math.round(diffMs / (1000 * 60 * 60)));
											return Number(booking.price ?? booking.item?.rentalPrice ?? 0) * hours;
										})()} + fees)
									</button>
								)}

								{["CONFIRMED", "BOOKED", "PAID"].includes(booking.status) && (
									<button
										className="workflow-button"
										onClick={() => setQrModalBooking(booking)}
									>
										<IconPackage size={14} />
										Show Pickup QR
									</button>
								)}

								{["IN_USE", "ACTIVE"].includes(booking.status) && (
									<button
										className="workflow-button"
										onClick={() => setReturnModalBooking(booking)}
									>
										<IconPackage size={14} />
										Return Item
									</button>
								)}

								{booking.status === "RETURNED" && (
									<span className="status status-returned">
										Return Submitted — Awaiting Lender Receipt
									</span>
								)}

								{booking.status === "COMPLETED" && (
									<span className="status status-completed">
										<IconCheck size={12} />
										Rental Completed
									</span>
								)}
							</div>
						</article>
						);
					})}
				</div>
				)}

				{returnModalBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isSubmitting) setReturnModalBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setReturnModalBooking(null)}
								disabled={isSubmitting}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge primary">
									<IconPackage size={22} />
								</div>
								<div className="modal-header-text">
									<h2>Initiate Item Return</h2>
									<p>Booking #{returnModalBooking.bookingId} • Return Confirmation</p>
								</div>
							</div>

							<div className="modal-summary-box">
								<div className="modal-summary-row">
									<span className="modal-summary-label">Returning Item</span>
									<span className="modal-summary-value">
										{returnModalBooking.item?.itemName || `Item #${returnModalBooking.itemId}`}
									</span>
								</div>
								<div className="modal-summary-row">
									<span className="modal-summary-label">Rental Duration</span>
									<span className="modal-summary-value">
										{new Date(returnModalBooking.startTime).toLocaleDateString([], { month: "short", day: "numeric" })} — {new Date(returnModalBooking.endTime).toLocaleDateString([], { month: "short", day: "numeric" })}
									</span>
								</div>
							</div>

							{(() => {
								const liveOvertime = estimateLiveOvertime(returnModalBooking);
								if (!liveOvertime) return null;
								return (
									<div className="overtime-breakdown-box" style={{ marginBottom: "14px" }}>
										<div className="overtime-breakdown-header">
											<span className="overtime-badge-pill">
												<IconClock size={12} />
												Overtime Return Detected
											</span>
											<span className="overtime-breakdown-late">
												{liveOvertime.minutes} min late ({liveOvertime.hours}{" "}
												{liveOvertime.hours === 1 ? "hr" : "hrs"} @ ₹{liveOvertime.hourlyRate}/hr)
											</span>
										</div>
										<div className="overtime-breakdown-row">
											<span>
												<strong>Estimated Overtime Fee:</strong> ₹{liveOvertime.fee.toFixed(2)}
											</span>
											<span>
												<strong>Deducted from Deposit:</strong> ₹{liveOvertime.deducted.toFixed(2)}
											</span>
											{liveOvertime.balanceDue > 0 && (
												<span>
													<strong>Balance Due:</strong> ₹{liveOvertime.balanceDue.toFixed(2)}
												</span>
											)}
										</div>
									</div>
								);
							})()}

							<div className="form-group">
								<label>Item Condition at Return</label>
								<div className="quick-chips-row">
									{["Like New / Pristine", "Good Condition", "Normal Wear & Tear"].map((cond) => (
										<button
											key={cond}
											type="button"
											className={`quick-chip-btn ${returnCondition === cond ? "active" : ""}`}
											onClick={() => setReturnCondition(cond)}
										>
											{cond}
										</button>
									))}
								</div>
							</div>

							<div className="form-group">
								<label>Handover & Return Remarks</label>
								<textarea
									value={returnRemarks}
									onChange={(e) => setReturnRemarks(e.target.value)}
									placeholder="e.g. Handed over directly to lender in original bag with all accessories..."
									rows={3}
								/>
							</div>

							<div className="form-group">
								<ImageCaptureUploader
									maxFiles={4}
									files={returnPhotos}
									onChange={setReturnPhotos}
									label="Return Condition Photos"
									hint="Up to 4 photos for AI Verification"
									disabled={isSubmitting}
								/>
							</div>

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setReturnModalBooking(null)}
									disabled={isSubmitting}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button success"
									onClick={handleReturn}
									disabled={isSubmitting}
								>
									<IconCheck size={14} />
									{isSubmitting ? "Submitting..." : "Confirm Return"}
								</button>
							</div>
						</div>
					</div>
				)}

				<QrHandoverModal
					booking={qrModalBooking}
					onClose={() => setQrModalBooking(null)}
				/>

				{reviewModalBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isSubmitting) setReviewModalBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setReviewModalBooking(null)}
								disabled={isSubmitting}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge warning">
									<IconStar size={22} filled={true} />
								</div>
								<div className="modal-header-text">
									<h2>Review Lender & Experience</h2>
									<p>Booking #{reviewModalBooking.bookingId} • Feedback</p>
								</div>
							</div>

							<div className="form-group">
								<label>Your Rating</label>
								<div className="star-rating-select">
									{[1, 2, 3, 4, 5].map((star) => (
										<button
											key={star}
											type="button"
											className={`star-btn-pick ${star <= reviewRating ? "active" : ""}`}
											onClick={() => setReviewRating(star)}
											title={`${star} star${star > 1 ? "s" : ""}`}
										>
											<IconStar size={28} filled={star <= reviewRating} />
										</button>
									))}
									<span className="star-score-text">
										{reviewRating === 5 && "5 / 5 — Outstanding Lender! 🌟"}
										{reviewRating === 4 && "4 / 5 — Great Experience 👍"}
										{reviewRating === 3 && "3 / 5 — Satisfactory"}
										{reviewRating === 2 && "2 / 5 — Below Expectations"}
										{reviewRating === 1 && "1 / 5 — Disappointing"}
									</span>
								</div>
							</div>

							<div className="form-group">
								<label>Highlights (Click to select)</label>
								<div className="quick-chips-row">
									{[
										"Item in Pristine Condition",
										"Punctual Handover",
										"Helpful & Responsive",
										"Accurate Description",
										"Smooth Experience",
									].map((tag) => (
										<button
											key={tag}
											type="button"
											className={`quick-chip-btn ${reviewTags.includes(tag) ? "active" : ""}`}
											onClick={() => toggleReviewTag(tag)}
										>
											{tag}
										</button>
									))}
								</div>
							</div>

							<div className="form-group">
								<label>Feedback & Comments</label>
								<textarea
									value={reviewComment}
									onChange={(e) => setReviewComment(e.target.value)}
									placeholder="Tell the community how the handover and equipment quality were..."
									rows={3}
								/>
							</div>

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setReviewModalBooking(null)}
									disabled={isSubmitting}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button"
									onClick={handleReview}
									disabled={isSubmitting}
								>
									{isSubmitting ? "Submitting..." : "Submit Review"}
								</button>
							</div>
						</div>
					</div>
				)}

				<InnovativeToast
					notification={toast}
					onClose={() => setToast(null)}
				/>
			</main>
		</div>
	);
}

export default MyRentalsPage;
