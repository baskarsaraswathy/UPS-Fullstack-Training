import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import {
	approveBooking,
	updateBookingStatus,
	createReview,
	completeReturn,
	addDamageEvidence,
	withdrawDamageClaim,
	uploadImageToStorage,
	getUserDashboardStats,
	getApiErrorMessage,
} from "../services/api";
import {
	fetchRentalRequestsWithDetails,
	getCachedRequests,
	invalidateRequestsCache,
} from "../services/rentalRequestsService";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import InnovativeToast from "../components/InnovativeNotification";
import QrScannerHandoverModal from "../components/QrScannerHandoverModal";
import AiReturnInspectionModal from "../components/AiReturnInspectionModal";
import ReportDamageModal from "../components/ReportDamageModal";
import BookingStepLine from "../components/BookingStepLine";
import { OvertimeBadge, OvertimeBreakdownCard } from "../components/OvertimeBanner";
import { WorkflowListSkeleton } from "../components/SkeletonLoader";
import {
	IconStar,
	IconCheck,
	IconX,
	IconRepeat,
	IconUser,
	IconCalendar,
	IconClock,
	IconMapPin,
	IconAlertTriangle,
	IconPackage,
	IconChevronDown,
	IconChevronUp,
	IconPhone,
	IconCopy,
} from "../components/Icons";
import "./WorkflowPage.css";

function doSlotsOverlap(a, b) {
	if (!a?.startTime || !a?.endTime || !b?.startTime || !b?.endTime) {
		return false;
	}
	const aStart = new Date(a.startTime);
	const aEnd = new Date(a.endTime);
	const bStart = new Date(b.startTime);
	const bEnd = new Date(b.endTime);
	return aStart < bEnd && aEnd > bStart;
}

function RentalRequestsPage() {
	const [requests, setRequests] = useState(() => {
		const cached = getCachedRequests();
		return cached || [];
	});
	const [loading, setLoading] = useState(() => !getCachedRequests());
	const [lenderId, setLenderId] = useState(null);
	const [dashboardStats, setDashboardStats] = useState(null);
	const [message, setMessage] = useState("");
	const [actionError, setActionError] = useState("");
	const [expandedReviews, setExpandedReviews] = useState({});
	const [expandedBorrowerMap, setExpandedBorrowerMap] = useState({});
	const [expandedCompletedMap, setExpandedCompletedMap] = useState({});
	const [toast, setToast] = useState(null);

	const toggleBorrowerDetails = (bookingId) => {
		setExpandedBorrowerMap((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
	};

	const toggleCompletedCard = (bookingId) => {
		setExpandedCompletedMap((prev) => ({ ...prev, [bookingId]: !prev[bookingId] }));
	};

	const [confirmAcceptBooking, setConfirmAcceptBooking] = useState(null);
	const [confirmRejectBooking, setConfirmRejectBooking] = useState(null);
	const [rejectionReason, setRejectionReason] = useState("");
	const [qrScannerBooking, setQrScannerBooking] = useState(null);
	const [aiInspectionBooking, setAiInspectionBooking] = useState(null);
	const [confirmReturnBooking, setConfirmReturnBooking] = useState(null);
	const [returnRelistOption, setReturnRelistOption] = useState(true);

	const [damageModalBooking, setDamageModalBooking] = useState(null);
	const [evidenceBookingId, setEvidenceBookingId] = useState(null);
	const [evidenceFiles, setEvidenceFiles] = useState([]);
	const [evidenceNote, setEvidenceNote] = useState("");

	const [reviewModalBooking, setReviewModalBooking] = useState(null);
	const [reviewRating, setReviewRating] = useState(5);
	const [reviewComment, setReviewComment] = useState("");
	const [reviewTags, setReviewTags] = useState([]);

	const [confirmingBookingId, setConfirmingBookingId] = useState(null);
	const [copiedPhoneBookingId, setCopiedPhoneBookingId] = useState(null);
	const [isProcessingAction, setIsProcessingAction] = useState(false);

	const handleCopyPhone = async (bookingId, phone) => {
		if (!phone) return;
		try {
			await navigator.clipboard.writeText(phone);
			setCopiedPhoneBookingId(bookingId);
			setTimeout(() => {
				setCopiedPhoneBookingId((prev) => (prev === bookingId ? null : prev));
			}, 1800);
		} catch {
			// ignore clipboard permission issues
		}
	};

	const loadRequests = useCallback(async (forceRefresh = false) => {
		const { data } = await supabase.auth.getSession();
		const activeLenderId = data.session?.user?.id || null;
		setLenderId(activeLenderId);

		if (!activeLenderId) {
			setLoading(false);
			setMessage("Please log in to view requests for your items.");
			return;
		}

		const cached = getCachedRequests(activeLenderId);
		if (cached && !forceRefresh) {
			setRequests(cached);
			setLoading(false);
			setMessage("");
		}

		getUserDashboardStats(activeLenderId)
			.then((stats) => setDashboardStats(stats))
			.catch(() => {});

		try {
			const requestsWithDetails = await fetchRentalRequestsWithDetails(activeLenderId, { forceRefresh });
			setRequests(requestsWithDetails);
			setMessage("");
		} catch (error) {
			if (!cached) {
				setMessage(getApiErrorMessage(error, "Unable to load booking requests."));
			}
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		loadRequests();
	}, [loadRequests]);

	useRealtimeSync({
		channelName: `lender-requests-${lenderId || "anon"}`,
		enabled: Boolean(lenderId),
		subscriptions: lenderId
			? [{ table: "bookings", filter: `lender_id=eq.${lenderId}` }]
			: [],
		onSync: () => {
			invalidateRequestsCache();
			loadRequests(true);
		},
		pollIntervalMs: 25000,
	});

	async function reviewRequest(bookingId, status, reason = null) {
		try {
			setIsProcessingAction(true);
			setActionError("");
			if (status === "APPROVED") {
				await approveBooking(bookingId);
			} else {
				await updateBookingStatus(bookingId, status, reason);
			}
			invalidateRequestsCache();

			if (status === "APPROVED") {
				const approvedReq = requests.find((r) => r.bookingId === bookingId);
				const maxQty = Number(approvedReq?.item?.quantity ?? 1);
				const confirmedOverlaps = requests.filter(
					(r) =>
						r.bookingId !== bookingId &&
						r.itemId === approvedReq?.itemId &&
						["APPROVED", "CONFIRMED", "PAID", "BOOKED", "IN_USE", "ACTIVE"].includes(
							String(r.status || "").toUpperCase()
						) &&
						doSlotsOverlap(approvedReq, r)
				).length;
				const slotFull = confirmedOverlaps + 1 >= Math.max(1, maxQty);
				setRequests((prev) =>
					prev.map((r) => {
						if (r.bookingId === bookingId) return { ...r, status: "APPROVED" };
						if (
							slotFull &&
							r.itemId === approvedReq?.itemId &&
							r.status === "REQUESTED" &&
							doSlotsOverlap(approvedReq, r)
						) {
							return {
								...r,
								status: "REJECTED",
								rejectionReason: "Another borrower booked this overlapping time slot first.",
							};
						}
						return r;
					})
				);
				setToast({
					type: "success",
					title: "Borrow Request Accepted!",
					message: slotFull
						? "Request approved. Any overlapping pending requests for that time window were automatically declined."
						: "Borrow request approved.",
				});
			} else if (status === "REJECTED") {
				optimisticUpdate(bookingId, { status: "REJECTED", rejectionReason: reason });
				setRejectionReason("");
				setToast({
					type: "info",
					title: "Request Declined",
					message: "The borrow request was declined.",
				});
			}
			setConfirmAcceptBooking(null);
			setConfirmRejectBooking(null);
			window.dispatchEvent(new Event("lendly:bookings-updated"));
			window.dispatchEvent(new Event("lendly:notifications-updated"));
			loadRequests(true);
		} catch (error) {
			const msg = getApiErrorMessage(error, "Unable to update this request.");
			setActionError(msg);
			setToast({
				type: "error",
				title: "Action Failed",
				message: msg,
			});
		} finally {
			setIsProcessingAction(false);
		}
	}

	async function handleConfirmReturn(bookingId, relist) {
		try {
			setActionError("");
			setConfirmingBookingId(bookingId);
			setIsProcessingAction(true);
			await completeReturn(bookingId, relist);
			invalidateRequestsCache();

			optimisticUpdate(bookingId, { status: "COMPLETED" });
			setConfirmReturnBooking(null);
			setToast({
				type: "success",
				title: "Return Verified!",
				message: relist
					? "Item has been marked as returned and relisted into your active catalog."
					: "Item has been marked as returned and kept unlisted for inspection.",
			});
			window.dispatchEvent(new Event("lendly:bookings-updated"));
			window.dispatchEvent(new Event("lendly:notifications-updated"));
			loadRequests(true);
		} catch (error) {
			console.error("Failed to complete return:", error);
			setActionError(error.response?.data?.message || "Failed to confirm return.");
			setToast({
				type: "error",
				title: "Return Confirmation Failed",
				message: error.response?.data?.message || "Failed to confirm return.",
			});
		} finally {
			setConfirmingBookingId(null);
			setIsProcessingAction(false);
		}
	}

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

	const handleDamageSubmitted = async (savedReport) => {
		if (damageModalBooking?.bookingId) {
			optimisticUpdate(damageModalBooking.bookingId, {
				status: "DAMAGE_CLAIMED",
				hasClaim: true,
				claimStatus: savedReport?.status || "PENDING",
				damageReport: savedReport || null,
			});
		}
		setDamageModalBooking(null);
		invalidateRequestsCache();
		setToast({
			type: "warning",
			title: "Damage Claim Opened",
			message: "Your damage claim has been submitted for admin review. Clean return & relist are paused.",
		});
		await loadRequests(true);
	};

	const handleAddEvidence = async (request) => {
		const damageId = request?.damageReport?.damageId;
		if (!damageId) return;
		if (evidenceFiles.length === 0 && !evidenceNote.trim()) {
			setToast({
				type: "error",
				title: "Add Photos or Note",
				message: "Select at least one photo or write a note to attach as evidence.",
			});
			return;
		}
		try {
			setIsProcessingAction(true);
			const uploadedUrls = [];
			for (const file of evidenceFiles) {
				const url = await uploadImageToStorage(`damage/${request.bookingId}`, file);
				if (url) uploadedUrls.push(url);
			}
			await addDamageEvidence(damageId, {
				photoUrls: uploadedUrls,
				note: evidenceNote.trim() || undefined,
			});
			setEvidenceBookingId(null);
			setEvidenceFiles([]);
			setEvidenceNote("");
			invalidateRequestsCache();
			setToast({
				type: "success",
				title: "Evidence Attached",
				message: "Additional evidence has been added to your damage claim.",
			});
			await loadRequests(true);
		} catch (error) {
			console.error(error);
			setToast({
				type: "error",
				title: "Upload Failed",
				message: getApiErrorMessage(error, "Could not attach evidence. Please try again."),
			});
		} finally {
			setIsProcessingAction(false);
		}
	};

	const handleWithdrawClaim = async (request) => {
		const damageId = request?.damageReport?.damageId;
		if (!damageId) return;
		try {
			setIsProcessingAction(true);
			await withdrawDamageClaim(damageId);
			invalidateRequestsCache();
			setToast({
				type: "success",
				title: "Claim Withdrawn",
				message: "The damage claim was withdrawn and the item is back in Returned state.",
			});
			await loadRequests(true);
		} catch (error) {
			console.error(error);
			setToast({
				type: "error",
				title: "Withdraw Failed",
				message: getApiErrorMessage(error, "Could not withdraw claim. It may already be under review."),
			});
		} finally {
			setIsProcessingAction(false);
		}
	};

	const handleReview = async () => {
		if (!reviewModalBooking) return;
		try {
			setIsProcessingAction(true);
			const { data } = await supabase.auth.getSession();
			const combinedComment = reviewTags.length > 0
				? `[${reviewTags.join(", ")}] ${reviewComment}`
				: reviewComment;

			const newReview = await createReview({
				bookingId: reviewModalBooking.bookingId,
				reviewerId: data.session?.user?.id,
				revieweeId: reviewModalBooking.renterId,
				rating: reviewRating,
				comment: combinedComment,
			});

			const optimisticReview = newReview || {
				reviewId: Date.now(),
				bookingId: reviewModalBooking.bookingId,
				rating: reviewRating,
				comment: combinedComment,
				createdAt: new Date().toISOString(),
			};
			const targetRenterId = reviewModalBooking.renterId;
			const targetBookingId = reviewModalBooking.bookingId;
			setRequests((prev) =>
				prev.map((r) => {
					const isExactBooking = r.bookingId === targetBookingId;
					if (r.renterId !== targetRenterId && !isExactBooking) return r;
					const existingReviews = r.reviews || [];
					const alreadyExists = existingReviews.some(
						(rv) => rv.bookingId === targetBookingId
					);
					return {
						...r,
						...(isExactBooking
							? { lenderReviewed: true, lenderReview: optimisticReview }
							: {}),
						reviews: alreadyExists
							? existingReviews.map((rv) =>
									rv.bookingId === targetBookingId ? optimisticReview : rv
							  )
							: [...existingReviews, optimisticReview],
					};
				})
			);

			setReviewModalBooking(null);
			setReviewRating(5);
			setReviewComment("");
			setReviewTags([]);
			invalidateRequestsCache();
			setToast({
				type: "success",
				title: "Review Published!",
				message: "Thank you! Your feedback helps build trust in the Lendly community.",
			});
			await loadRequests(true);
		} catch (error) {
			console.error(error);
			setToast({
				type: "error",
				title: "Review Error",
				message: getApiErrorMessage(error, "Could not submit review. Please try again."),
			});
		} finally {
			setIsProcessingAction(false);
		}
	};

	const toggleReviewTag = (tag) => {
		setReviewTags((prev) =>
			prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
		);
	};

	function toggleReviews(bookingId) {
		setExpandedReviews((prev) => ({
			...prev,
			[bookingId]: !prev[bookingId],
		}));
	}

	function optimisticUpdate(bookingId, patch) {
		setRequests((prev) =>
			prev.map((r) => (r.bookingId === bookingId ? { ...r, ...patch } : r))
		);
	}

	function getBorrowerRatingDisplay(borrower, reviews) {
		if (reviews && reviews.length > 0) {
			const total = reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0);
			const avg = (total / reviews.length).toFixed(1);
			return {
				avg,
				count: reviews.length,
				label: `${avg} / 5.0 (${reviews.length} ${reviews.length === 1 ? "review" : "reviews"})`,
				badgeClass: avg >= 4 ? "rating-high" : avg >= 3 ? "rating-med" : "rating-low",
				recommendation:
					avg >= 4
						? "Highly rated borrower with verified history"
						: avg >= 3
						? "Moderate rating — check past reviews"
						: "Low rating — review details carefully",
			};
		}

		if (borrower?.rating && Number(borrower.rating) > 0) {
			const score = Number(borrower.rating).toFixed(1);
			return {
				avg: score,
				count: 1,
				label: `${score} / 5.0`,
				badgeClass: score >= 4 ? "rating-high" : "rating-med",
				recommendation: score >= 4 ? "Trusted borrower" : "Check borrower profile",
			};
		}

		return {
			avg: null,
			count: 0,
			label: "New Borrower",
			badgeClass: "rating-new",
			recommendation: "First-time borrower on Lendly platform",
		};
	}

	return (
		<div className="workflow-page">
			<Navbar />
			<main className="workflow-content">
				<div className="workflow-heading">
					<div>
						<p className="workflow-kicker">Lender Dashboard</p>
						<h1>Rental Requests</h1>
						<p>Review borrower reliability and manage your rental lifecycle with zero friction.</p>
					</div>
					<Link to="/my-listings" className="workflow-button secondary">
						My Listings
					</Link>
				</div>

				{dashboardStats && (
					<div className="dashboard-kpi-grid">
						<div className="dashboard-kpi-card">
							<span>Total Earned</span>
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
						<div className="dashboard-kpi-card">
							<span>Pending Requests</span>
							<strong>{dashboardStats.pendingRequests ?? 0}</strong>
						</div>
						<div className="dashboard-kpi-card">
							<span>Completed Rentals</span>
							<strong>{dashboardStats.completedAsLender ?? 0}</strong>
						</div>
					</div>
				)}

				{loading && <WorkflowListSkeleton count={3} />}
				{!loading && message && <p className="workflow-message">{message}</p>}
				{actionError && <p className="workflow-message workflow-error">{actionError}</p>}
				{!loading && !message && requests.length === 0 && (
					<p className="workflow-message">No rental requests found for your listings.</p>
				)}

				{!loading && requests.length > 0 && (() => {
					const isBookingCompleted = (r) => {
						const cStatus = String(r.claimStatus || r.damageReport?.status || "").toUpperCase();
						const openClaim =
							r.status === "DAMAGE_CLAIMED" ||
							["PENDING", "UNDER_REVIEW", "REPORTED"].includes(cStatus);
						const reviewed = Boolean(
							r.lenderReviewed ||
							r.lenderReview ||
							(r.reviews || []).some((rv) => rv.bookingId === r.bookingId)
						);
						return (
							r.status === "COMPLETED" ||
							(r.status === "RETURNED" && !openClaim && reviewed)
						);
					};

					const activeRequests = requests.filter((r) => !isBookingCompleted(r));
					const completedRequests = requests.filter((r) => isBookingCompleted(r));

					const renderRequestCard = (request) => {
						const ratingInfo = getBorrowerRatingDisplay(request.borrower, request.reviews);
						const isReviewsOpen = expandedReviews[request.bookingId];
						const lenderReview =
							request.lenderReview ||
							(request.reviews || []).find((rv) => rv.bookingId === request.bookingId);
						const alreadyReviewedBooking = Boolean(
							request.lenderReviewed || lenderReview
						);
						const borrowerName =
							(request.renterName || request.borrower?.name || "").trim() ||
							`Borrower #${String(request.renterId || "").slice(0, 6)}`;
						const borrowerPhone =
							(request.renterPhone || request.borrower?.mobile || "").trim();
						const borrowerLocation =
							(request.renterLocation || request.borrower?.location || "").trim();
						const borrowerTrustScore =
							request.renterTrustScore ?? request.borrower?.trustScore ?? 85;
						const borrowerInitial = borrowerName[0].toUpperCase();
						const isPendingRequest = ["REQUESTED", "PENDING"].includes(
							String(request.status || "").toUpperCase()
						);
						const overlappingConflicts = isPendingRequest
							? requests.filter(
									(other) =>
										other.bookingId !== request.bookingId &&
										other.itemId === request.itemId &&
										[
											"REQUESTED",
											"PENDING",
											"APPROVED",
											"CONFIRMED",
											"PAID",
											"BOOKED",
											"IN_USE",
											"ACTIVE",
										].includes(String(other.status || "").toUpperCase()) &&
										doSlotsOverlap(request, other)
							  )
							: [];

						const claim = request.damageReport || null;
						const claimStatus = String(
							request.claimStatus || claim?.status || ""
						).toUpperCase();
						const hasOpenClaim =
							request.status === "DAMAGE_CLAIMED" ||
							["PENDING", "UNDER_REVIEW", "REPORTED", "DISPUTED", "OPEN"].includes(claimStatus);
						const hasResolvedClaim = [
							"APPROVED",
							"PARTIALLY_APPROVED",
							"REJECTED",
						].includes(claimStatus);
						const isCompleted = isBookingCompleted(request);
						const isCompletedExpanded = Boolean(expandedCompletedMap[request.bookingId]);
						const isBorrowerExpanded = Boolean(expandedBorrowerMap[request.bookingId]);
						const hasDamageReport = Boolean(
							request.hasClaim ||
							claim ||
							request.damageReported ||
							request.hasDamageReport ||
							request.damageReportId
						);
						const evidencePhotos = parsePhotoList(
							claim?.evidencePhotos,
							claim?.imageUrl
						);
						const borrowerPhotos = parsePhotoList(claim?.borrowerPhotos);

						if (isCompleted && !isCompletedExpanded) {
							return (
								<article
									className="workflow-card"
									key={request.bookingId}
									onClick={() => toggleCompletedCard(request.bookingId)}
									style={{ cursor: "pointer" }}
								>
									<div className="completed-compact-row">
										<div className="completed-compact-main">
											<div className="completed-compact-info">
												<strong className="item-title">
													{request.item?.itemName || `Item #${request.itemId}`}
												</strong>
												<span className="completed-compact-sub">
													Booking #{request.bookingId} · {borrowerName} ·{" "}
													{request.createdAt
														? new Date(request.createdAt).toLocaleDateString()
														: ""}
												</span>
											</div>
										</div>
										<div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
											{alreadyReviewedBooking && (
												<span className="review-submitted-pill">
													<IconStar size={12} filled />
													You rated {borrowerName} ★ {lenderReview?.rating || 5}
												</span>
											)}
											{hasDamageReport && (
												<span className="damage-reported-tag">
													<IconAlertTriangle size={12} />
													Damage reported
												</span>
											)}
											<OvertimeBadge booking={request} />
											<strong className={`status status-${request.status.toLowerCase()}`}>
												{request.status}
											</strong>
											<IconChevronDown size={16} />
										</div>
									</div>
								</article>
							);
						}

						return (
							<article className="workflow-card" key={request.bookingId}>
								<div className="card-header-row">
									<div className="card-header-left">
										<span className="workflow-label">Booking #{request.bookingId}</span>
										{request.createdAt && (
											<span className="booking-timestamp">
												Requested on {new Date(request.createdAt).toLocaleDateString()}
											</span>
										)}
										{overlappingConflicts.length > 0 && (
											<span className="conflict-badge-amber">
												<IconAlertTriangle size={12} />
												Time Slot Conflict ({overlappingConflicts.length})
											</span>
										)}
									</div>
									<div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
										<OvertimeBadge booking={request} />
										{hasOpenClaim && (
											<span className="claim-status-pill">Dispute open</span>
										)}
										<strong className={`status status-${request.status.toLowerCase()}`}>
											{request.status}
										</strong>
										{isCompleted && (
											<button
												type="button"
												className="toggle-reviews-btn"
												onClick={() => toggleCompletedCard(request.bookingId)}
											>
												Collapse
											</button>
										)}
									</div>
								</div>

								<BookingStepLine
									status={request.status}
									reviewed={alreadyReviewedBooking}
									hasClaim={hasOpenClaim}
									claimStatus={claimStatus}
								/>

								<div className="card-main-content">
									<div className="item-title-row">
										<h2 className="item-title">
											{request.item?.itemName || `Item #${request.itemId}`}
										</h2>
									</div>

									<div className="item-meta-bar">
										{request.item?.location && (
											<span className="meta-item">
												<IconMapPin size={14} />
												{request.item.location}
											</span>
										)}
										<span className="meta-item meta-price">
											₹{request.price || request.item?.rentalPrice || "-"} / hr
										</span>
										{request.item?.securityDeposit != null && (
											<span className="meta-item">
												Deposit: ₹{request.item.securityDeposit}
											</span>
										)}
									</div>

									<div className="borrower-section">
										<div className="borrower-header">
											<div className="borrower-identity">
												<div className="borrower-avatar icon-tile-40">{borrowerInitial}</div>
												<div className="borrower-meta">
													<div className="name-row">
														<h3 className="borrower-name">
															{borrowerName}
														</h3>
													</div>
													<div className="borrower-plain-meta">
														<span className="borrower-plain-item">
															<IconCheck size={12} />
															Trust {borrowerTrustScore}
														</span>
														<span className="borrower-plain-dot" aria-hidden="true">·</span>
														<span className="borrower-plain-item">
															<IconStar size={12} filled={ratingInfo.avg !== null} />
															{ratingInfo.label}
														</span>
														<span className="borrower-plain-dot" aria-hidden="true">·</span>
														{request.customerHistory?.timesWithLender > 0 ? (
															<span className="borrower-plain-item">
																<IconRepeat size={12} />
																{request.customerHistory.timesWithLender} previous{" "}
																{request.customerHistory.timesWithLender === 1 ? "rental" : "rentals"} with you
															</span>
														) : (
															<span className="borrower-plain-item">
																<IconUser size={12} />
																First-time borrower
															</span>
														)}
														{request.customerHistory?.totalRentals > 0 && (
															<>
																<span className="borrower-plain-dot" aria-hidden="true">·</span>
																<span className="borrower-plain-item">
																	{request.customerHistory.totalRentals} platform{" "}
																	{request.customerHistory.totalRentals === 1 ? "rental" : "rentals"}
																</span>
															</>
														)}
													</div>
												</div>
											</div>

											<button
												type="button"
												className="toggle-reviews-btn"
												onClick={() => toggleBorrowerDetails(request.bookingId)}
											>
												{isBorrowerExpanded ? "Hide details" : "View details"}
											</button>
										</div>

										{isBorrowerExpanded && (
											<>
												<div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
													{borrowerPhone ? (
														<span className="borrower-phone-row">
															<a
																href={`tel:${borrowerPhone.replace(/\s+/g, "")}`}
																className="borrower-phone-link"
																title="Call renter"
															>
																<IconPhone size={12} />
																{borrowerPhone}
															</a>
															<button
																type="button"
																className="borrower-copy-phone-btn"
																onClick={() => handleCopyPhone(request.bookingId, borrowerPhone)}
																title="Copy phone number"
															>
																<IconCopy size={11} />
																{copiedPhoneBookingId === request.bookingId ? "Copied" : "Copy"}
															</button>
														</span>
													) : (
														<span className="borrower-location">
															<IconPhone size={12} />
															Phone not provided
														</span>
													)}
													{borrowerLocation && (
														<span className="borrower-location">
															<IconMapPin size={12} />
															{borrowerLocation}
														</span>
													)}
												</div>

												<div className="recommendation-note">
													<span>{ratingInfo.recommendation}</span>
												</div>

												{request.reviews && request.reviews.length > 0 && (
													<div className="reviews-toggle-section">
														<button
															type="button"
															className="toggle-reviews-btn"
															onClick={() => toggleReviews(request.bookingId)}
														>
															{isReviewsOpen ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
															{isReviewsOpen
																? "Hide borrower reviews"
																: `View ${request.reviews.length} previous review${
																		request.reviews.length > 1 ? "s" : ""
																  }`}
														</button>

														{isReviewsOpen && (
															<div className="reviews-list">
																{request.reviews.map((rev) => (
																	<div className="review-card" key={rev.reviewId}>
																		<div className="review-card-top">
																			<span className="review-card-stars">
																				<IconStar size={12} filled={true} />
																				{Number(rev.rating).toFixed(1)} / 5.0
																			</span>
																			<small className="review-card-date">
																				{rev.createdAt ? new Date(rev.createdAt).toLocaleDateString() : ""}
																			</small>
																		</div>
																		{rev.comment && (
																			<p className="review-card-comment">"{rev.comment}"</p>
																		)}
																	</div>
																))}
															</div>
														)}
													</div>
												)}
											</>
										)}
									</div>

									<div className="schedule-grid">
										<div className="schedule-block">
											<span className="schedule-label">
												<IconCalendar size={12} />
												Start Time
											</span>
											<span className="schedule-value">
												{new Date(request.startTime).toLocaleString([], {
													dateStyle: "medium",
													timeStyle: "short",
												})}
											</span>
										</div>
										<div className="schedule-block">
											<span className="schedule-label">
												<IconClock size={12} />
												End Time
											</span>
											<span className="schedule-value">
												{new Date(request.endTime).toLocaleString([], {
													dateStyle: "medium",
													timeStyle: "short",
												})}
											</span>
										</div>
									</div>

									<OvertimeBreakdownCard booking={request} role="lender" />

									{["RETURNED", "COMPLETED", "DAMAGE_CLAIMED"].includes(request.status) && request.depositStatus && (
										<div className="claim-status-meta" style={{ marginTop: "8px" }}>
											<span>
												Deposit Status:{" "}
												<strong>{String(request.depositStatus).replace(/_/g, " ")}</strong>
											</span>
											{Number(request.heldDepositAmount || 0) > 0 && (
												<span>
													Held Deposit: <strong>₹{Number(request.heldDepositAmount).toFixed(2)}</strong>
												</span>
											)}
											{!hasOpenClaim && request.refundedAmount != null && (
												<span>
													Refunded: <strong>₹{Number(request.refundedAmount || 0).toFixed(2)}</strong>
												</span>
											)}
											{Number(request.deductedAmount || 0) > 0 && (
												<span>
													Deducted: <strong>₹{Number(request.deductedAmount).toFixed(2)}</strong>
												</span>
											)}
										</div>
									)}

									{request.status === "APPROVED" && (
										<div className="completed-alert-banner" style={{ background: "#eff6ff", borderColor: "#bfdbfe" }}>
											<span className="completed-badge-text" style={{ color: "#1d4ed8" }}>
												<IconClock size={16} />
												Approved — Awaiting Borrower Payment
											</span>
										</div>
									)}

									{["CONFIRMED", "BOOKED", "PAID"].includes(request.status) && (
										<div className="return-streamlined-panel">
											<div className="return-panel-header">
												<h4 className="return-panel-title">
													<IconPackage size={17} />
													Physical Pickup Handover
												</h4>
												<span className="return-panel-badge">Scan Borrower QR</span>
											</div>
											<p className="return-panel-desc">
												Payment confirmed. Scan the borrower&apos;s pickup QR code and snap 2 baseline condition photos at meetup.
											</p>
											<div className="return-actions-row">
												<button
													className="workflow-button success"
													onClick={() => setQrScannerBooking(request)}
												>
													<IconCheck size={14} />
													Scan QR & Verify Pickup
												</button>
											</div>
										</div>
									)}

									{["IN_USE", "ACTIVE"].includes(request.status) && (
										<div className="completed-alert-banner" style={{ background: "#e0f2fe", borderColor: "#7dd3fc" }}>
											<span className="completed-badge-text" style={{ color: "#0369a1" }}>
												<IconPackage size={16} />
												Active Rental — Item Currently In Use by Borrower
											</span>
										</div>
									)}

									{hasOpenClaim && (
										<div className="claim-status-card">
											<div className="claim-status-header">
												<h4 className="claim-status-title">
													<IconAlertTriangle size={16} />
													{claim?.damageId ? `Claim #${claim.damageId}` : "Damage Claim"}
												</h4>
												<span className={`claim-status-pill ${claimStatus.toLowerCase()}`}>
													Under review
												</span>
											</div>
											<div className="claim-status-meta">
												{claim?.reportedAt && (
													<span>
														Filed: {new Date(claim.reportedAt).toLocaleDateString()}
													</span>
												)}
												<span>
													Claimed:{" "}
													<strong>
														₹{Number(claim?.claimedAmount ?? claim?.damageCost ?? 0).toFixed(2)}
													</strong>{" "}
													vs Deposit:{" "}
													<strong>
														₹{Number(request.securityDeposit ?? request.item?.securityDeposit ?? 0).toFixed(2)}
													</strong>
												</span>
											</div>
											<p className="claim-status-desc" style={{ fontWeight: 600 }}>
												Deposit is on hold. We&apos;ll notify you when this is resolved.
											</p>
											{claim?.damageDescription && (
												<p className="claim-status-desc">{claim.damageDescription}</p>
											)}
											{evidencePhotos.length > 0 && (
												<div className="claim-photo-strip">
													{evidencePhotos.map((src, idx) => (
														<a key={idx} href={src} target="_blank" rel="noreferrer">
															<img src={src} alt={`Evidence ${idx + 1}`} className="claim-photo-thumb" />
														</a>
													))}
												</div>
											)}
											{claim?.borrowerResponse && (
												<div className="claim-borrower-reply">
													<strong>Borrower Response:</strong> {claim.borrowerResponse}
													{borrowerPhotos.length > 0 && (
														<div className="claim-photo-strip" style={{ marginTop: "8px" }}>
															{borrowerPhotos.map((src, idx) => (
																<a key={idx} href={src} target="_blank" rel="noreferrer">
																	<img src={src} alt={`Borrower photo ${idx + 1}`} className="claim-photo-thumb" />
																</a>
															))}
														</div>
													)}
												</div>
											)}
											{evidenceBookingId === request.bookingId ? (
												<div className="claim-evidence-form">
													<input
														type="file"
														accept="image/*"
														multiple
														onChange={(e) => setEvidenceFiles(Array.from(e.target.files || []))}
													/>
													<input
														type="text"
														className="workflow-input"
														placeholder="Optional note about this evidence..."
														value={evidenceNote}
														onChange={(e) => setEvidenceNote(e.target.value)}
													/>
													<div className="return-actions-row">
														<button
															type="button"
															className="workflow-button success sm"
															disabled={isProcessingAction}
															onClick={() => handleAddEvidence(request)}
														>
															Upload Evidence
														</button>
														<button
															type="button"
															className="workflow-button secondary sm"
															disabled={isProcessingAction}
															onClick={() => {
																setEvidenceBookingId(null);
																setEvidenceFiles([]);
																setEvidenceNote("");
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
														disabled={isProcessingAction}
														onClick={() => setEvidenceBookingId(request.bookingId)}
													>
														Add Evidence
													</button>
													{claimStatus === "PENDING" && (
														<button
															type="button"
															className="workflow-button danger"
															disabled={isProcessingAction}
															onClick={() => handleWithdrawClaim(request)}
														>
															Withdraw Claim
														</button>
													)}
												</div>
											)}
										</div>
									)}

									{hasResolvedClaim && (
										<div className="claim-status-card resolved">
											<div className="claim-status-header">
												<h4 className="claim-status-title">
													<IconCheck size={16} />
													Damage Claim Resolved
												</h4>
												<span className={`claim-status-pill ${claimStatus.toLowerCase()}`}>
													{claimStatus.replace(/_/g, " ")}
												</span>
											</div>
											<div className="claim-status-meta">
												<span>
													Claimed: ₹{Number(claim?.claimedAmount ?? claim?.damageCost ?? 0).toFixed(2)}
												</span>
												<span>
													Approved: <strong>₹{Number(claim?.approvedAmount ?? 0).toFixed(2)}</strong>
												</span>
												{request.depositStatus && (
													<span>Deposit: {request.depositStatus.replace(/_/g, " ")}</span>
												)}
											</div>
											{claim?.resolutionNote && (
												<p className="claim-status-desc">Admin note: {claim.resolutionNote}</p>
											)}
										</div>
									)}

									{request.status === "RETURNED" && !hasOpenClaim && (
										<div className="return-streamlined-panel">
											<div className="return-panel-header">
												<h4 className="return-panel-title">
													<IconPackage size={17} />
													Return Verification & AI Inspection
												</h4>
												<span className="return-panel-badge">
													{alreadyReviewedBooking ? "Reviewed" : "Action Required"}
												</span>
											</div>
											<p className="return-panel-desc">
												The borrower has returned this item. Run AI Visual Damage Inspection or verify condition:
											</p>
											<div className="return-actions-row">
												{!hasResolvedClaim && (
													<>
														<button
															className="workflow-button"
															onClick={() => setAiInspectionBooking(request)}
														>
															<IconPackage size={14} />
															AI Inspect & Verify Return
														</button>
														<button
															className="workflow-button success"
															disabled={confirmingBookingId === request.bookingId}
															onClick={() => {
																setConfirmReturnBooking(request);
																setReturnRelistOption(true);
															}}
															title="Verify item return and choose relisting option"
														>
															<IconCheck size={14} />
															Quick Verify & Relist
														</button>
														<button
															className="workflow-button danger"
															onClick={() => setDamageModalBooking(request)}
														>
															<IconAlertTriangle size={14} />
															Report Issue / Damage
														</button>
													</>
												)}
												{alreadyReviewedBooking ? (
													<span className="review-submitted-pill">
														<IconStar size={14} filled />
														You rated {borrowerName} ★ {lenderReview?.rating || 5}
													</span>
												) : (
													<button
														className="workflow-button star-btn"
														onClick={() => setReviewModalBooking(request)}
													>
														<IconStar size={14} />
														Review Borrower
													</button>
												)}
											</div>
										</div>
									)}

									{request.status === "COMPLETED" && (
										<div className="card-actions-bar">
											{alreadyReviewedBooking ? (
												<span className="review-submitted-pill">
													<IconStar size={13} filled />
													You rated {borrowerName} ★ {lenderReview?.rating || 5}
												</span>
											) : (
												<button
													className="workflow-button star-btn sm"
													onClick={() => setReviewModalBooking(request)}
												>
													<IconStar size={13} />
													Review Borrower
												</button>
											)}
											{hasDamageReport && (
												<span className="damage-reported-tag">
													<IconAlertTriangle size={13} />
													Damage reported
												</span>
											)}
										</div>
									)}
								</div>

								{request.status === "REQUESTED" && (
									<div className="card-actions-bar">
										<button
											className="workflow-button success"
											onClick={() => setConfirmAcceptBooking(request)}
										>
											<IconCheck size={14} />
											Approve Request
										</button>
										<button
											className="workflow-button danger"
											onClick={() => setConfirmRejectBooking(request)}
										>
											<IconX size={14} />
											Reject Request
										</button>
									</div>
								)}
							</article>
						);
					};

					return (
						<>
							{activeRequests.length > 0 && (
								<div className="workflow-list">
									{activeRequests.map(renderRequestCard)}
								</div>
							)}
							{completedRequests.length > 0 && (
								<>
									<div className="workflow-section-header">
										<h2>Completed</h2>
										<span className="workflow-section-count">{completedRequests.length}</span>
									</div>
									<div className="workflow-list">
										{completedRequests.map(renderRequestCard)}
									</div>
								</>
							)}
						</>
					);
				})()}

				{confirmAcceptBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessingAction) setConfirmAcceptBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setConfirmAcceptBooking(null)}
								disabled={isProcessingAction}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge success">
									<IconCheck size={22} />
								</div>
								<div className="modal-header-text">
									<h2>Approve Borrow Request</h2>
									<p>Booking #{confirmAcceptBooking.bookingId} • Rental Confirmation</p>
								</div>
							</div>

							<div className="modal-summary-box">
								<div className="modal-summary-row">
									<span className="modal-summary-label">Item</span>
									<span className="modal-summary-value">
										{confirmAcceptBooking.item?.itemName || `Item #${confirmAcceptBooking.itemId}`}
									</span>
								</div>
								<div className="modal-summary-row">
									<span className="modal-summary-label">Borrower</span>
									<span className="modal-summary-value">
										{confirmAcceptBooking.borrower?.name || "Verified Borrower"}
									</span>
								</div>
								<div className="modal-summary-row">
									<span className="modal-summary-label">Requested Time Window</span>
									<span className="modal-summary-value">
										{new Date(confirmAcceptBooking.startTime).toLocaleString([], {
											month: "short",
											day: "numeric",
											hour: "2-digit",
											minute: "2-digit",
										})}{" "}
										–{" "}
										{new Date(confirmAcceptBooking.endTime).toLocaleTimeString([], {
											hour: "2-digit",
											minute: "2-digit",
										})}
									</span>
								</div>
								<div className="modal-summary-row">
									<span className="modal-summary-label">Earnings</span>
									<span className="modal-summary-value" style={{ color: "var(--success-text)" }}>
										₹{confirmAcceptBooking.price || 0}
									</span>
								</div>
							</div>

							{(() => {
								const competingOverlaps = requests.filter(
									(r) =>
										r.bookingId !== confirmAcceptBooking.bookingId &&
										r.itemId === confirmAcceptBooking.itemId &&
										["REQUESTED", "PENDING"].includes(String(r.status || "").toUpperCase()) &&
										doSlotsOverlap(confirmAcceptBooking, r)
								);
								const overlapNames = competingOverlaps
									.map((c) => {
										const cname =
											(c.renterName || c.borrower?.name || "").trim() ||
											`Booking #${c.bookingId}`;
										return `Booking #${c.bookingId} (${cname})`;
									})
									.join(", ");

								return (
									<div className={`modal-innovation-callout${competingOverlaps.length > 0 ? " warning" : ""}`}>
										<div className="callout-icon">{competingOverlaps.length > 0 ? "⚠️" : "🛡️"}</div>
										<div className="callout-body">
											<h4 className="callout-title">
												{competingOverlaps.length > 0
													? "Competing Time Slot Conflict"
													: "Exclusive Time Slot Protection"}
											</h4>
											<p className="callout-desc">
												{competingOverlaps.length > 0 ? (
													<>
														Approving this booking will{" "}
														<strong>
															automatically decline {competingOverlaps.length} competing overlapping{" "}
															{competingOverlaps.length === 1 ? "request" : "requests"}
														</strong>{" "}
														({overlapNames}) and notify those borrowers.
													</>
												) : (
													"No other pending requests overlap this exact time slot."
												)}
											</p>
										</div>
									</div>
								);
							})()}

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setConfirmAcceptBooking(null)}
									disabled={isProcessingAction}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button success"
									onClick={() => reviewRequest(confirmAcceptBooking.bookingId, "APPROVED")}
									disabled={isProcessingAction}
								>
									<IconCheck size={14} />
									{isProcessingAction ? "Approving..." : "Confirm & Approve"}
								</button>
							</div>
						</div>
					</div>
				)}

				{confirmRejectBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessingAction) setConfirmRejectBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setConfirmRejectBooking(null)}
								disabled={isProcessingAction}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge danger">
									<IconX size={22} />
								</div>
								<div className="modal-header-text">
									<h2>Decline Request?</h2>
									<p>Booking #{confirmRejectBooking.bookingId}</p>
								</div>
							</div>

							<p style={{ color: "#475569", fontSize: "14px", lineHeight: "1.5" }}>
								Are you sure you want to decline this borrow request from{" "}
								<strong>{confirmRejectBooking.borrower?.name || "the borrower"}</strong> for{" "}
								<strong>{confirmRejectBooking.item?.itemName || `Item #${confirmRejectBooking.itemId}`}</strong>?
							</p>

							<div className="form-group" style={{ marginTop: "10px" }}>
								<label>Reason for Declining (Optional)</label>
								<textarea
									rows={2}
									value={rejectionReason}
									onChange={(e) => setRejectionReason(e.target.value)}
									placeholder="e.g. Item is scheduled for maintenance during these hours..."
								/>
							</div>

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => {
										setConfirmRejectBooking(null);
										setRejectionReason("");
									}}
									disabled={isProcessingAction}
								>
									Keep Request
								</button>
								<button
									type="button"
									className="workflow-button danger-solid"
									onClick={() =>
										reviewRequest(
											confirmRejectBooking.bookingId,
											"REJECTED",
											rejectionReason.trim() || null
										)
									}
									disabled={isProcessingAction}
								>
									{isProcessingAction ? "Declining..." : "Decline Request"}
								</button>
							</div>
						</div>
					</div>
				)}

				<QrScannerHandoverModal
					booking={qrScannerBooking}
					onClose={() => setQrScannerBooking(null)}
					onVerified={(_result, pickupPhotos) => {
						const targetId = qrScannerBooking?.bookingId;
						if (targetId) {
							optimisticUpdate(targetId, { status: "IN_USE", pickupPhotos });
						}
						invalidateRequestsCache();
						setQrScannerBooking(null);
						setToast({
							type: "success",
							title: "Pickup Handover Verified!",
							message: "Baseline photos saved. Rental is now IN_USE.",
						});
						loadRequests(true);
					}}
				/>

				<AiReturnInspectionModal
					booking={aiInspectionBooking}
					onClose={() => setAiInspectionBooking(null)}
					onCompleted={(bookingId, relisted) => {
						optimisticUpdate(bookingId, { status: "COMPLETED" });
						invalidateRequestsCache();
						setAiInspectionBooking(null);
						setToast({
							type: "success",
							title: "Return Verified & Deposit Released!",
							message: relisted
								? "AI inspection passed. Security deposit cleared and item relisted."
								: "AI inspection passed. Security deposit cleared.",
						});
						loadRequests(true);
					}}
					onDamageReported={async (savedReport) => {
						if (aiInspectionBooking?.bookingId) {
							optimisticUpdate(aiInspectionBooking.bookingId, {
								status: "DAMAGE_CLAIMED",
								hasClaim: true,
								claimStatus: savedReport?.status || "PENDING",
								damageReport: savedReport || null,
							});
						}
						invalidateRequestsCache();
						setAiInspectionBooking(null);
						setToast({
							type: "warning",
							title: "Damage Claim Submitted",
							message: "AI-assisted damage claim has been logged for resolution.",
						});
						await loadRequests(true);
					}}
				/>

				{confirmReturnBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessingAction) setConfirmReturnBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setConfirmReturnBooking(null)}
								disabled={isProcessingAction}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge primary">
									<IconPackage size={22} />
								</div>
								<div className="modal-header-text">
									<h2>Verify Return & Catalog Status</h2>
									<p>Booking #{confirmReturnBooking.bookingId} • Item Receipt</p>
								</div>
							</div>

							<p style={{ color: "#475569", fontSize: "13.5px", margin: "4px 0 14px" }}>
								The borrower has returned <strong>{confirmReturnBooking.item?.itemName || `Item #${confirmReturnBooking.itemId}`}</strong>. How would you like to handle this item in your catalog?
							</p>

							<OvertimeBreakdownCard booking={confirmReturnBooking} role="lender" />

							<div className="modal-selection-grid">
								<div
									className={`modal-selection-card ${returnRelistOption ? "selected" : ""}`}
									onClick={() => setReturnRelistOption(true)}
								>
									<div className="selection-card-header">
										<span className="selection-card-title">
											<IconRepeat size={14} /> Relist Item
										</span>
										<div className="selection-check-dot">
											{returnRelistOption && <IconCheck size={11} />}
										</div>
									</div>
									<p className="selection-card-desc">
										Item is in good condition and immediately available for new borrowers.
									</p>
								</div>

								<div
									className={`modal-selection-card ${!returnRelistOption ? "selected" : ""}`}
									onClick={() => setReturnRelistOption(false)}
								>
									<div className="selection-card-header">
										<span className="selection-card-title">
											<IconPackage size={14} /> Keep Unlisted
										</span>
										<div className="selection-check-dot">
											{!returnRelistOption && <IconCheck size={11} />}
										</div>
									</div>
									<p className="selection-card-desc">
										Mark returned, but keep hidden from search for inspection or personal use.
									</p>
								</div>
							</div>

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setConfirmReturnBooking(null)}
									disabled={isProcessingAction}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button success"
									onClick={() => handleConfirmReturn(confirmReturnBooking.bookingId, returnRelistOption)}
									disabled={isProcessingAction}
								>
									<IconCheck size={14} />
									{isProcessingAction ? "Verifying..." : "Confirm Return"}
								</button>
							</div>
						</div>
					</div>
				)}

				<ReportDamageModal
					booking={damageModalBooking}
					onClose={() => setDamageModalBooking(null)}
					onSubmitted={handleDamageSubmitted}
				/>

				{reviewModalBooking && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessingAction) setReviewModalBooking(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								className="modal-close-btn"
								onClick={() => setReviewModalBooking(null)}
								disabled={isProcessingAction}
								title="Close dialog"
							>
								<IconX size={16} />
							</button>

							<div className="modal-header-with-badge">
								<div className="modal-icon-badge warning">
									<IconStar size={22} filled={true} />
								</div>
								<div className="modal-header-text">
									<h2>Review Borrower</h2>
									<p>Rating for {reviewModalBooking.borrower?.name || "Borrower"}</p>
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
										{reviewRating === 5 && "5 / 5 — Exceptional Borrower! 🌟"}
										{reviewRating === 4 && "4 / 5 — Great Experience 👍"}
										{reviewRating === 3 && "3 / 5 — Average Rental"}
										{reviewRating === 2 && "2 / 5 — Had Issues"}
										{reviewRating === 1 && "1 / 5 — Poor Experience"}
									</span>
								</div>
							</div>

							<div className="form-group">
								<label>Quick Tags (Click to select)</label>
								<div className="quick-chips-row">
									{[
										"Punctual Return",
										"Well-Maintained Item",
										"Courteous & Friendly",
										"Quick Communication",
										"Responsible Borrower",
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
								<label>Comments & Experience Notes</label>
								<textarea
									value={reviewComment}
									onChange={(e) => setReviewComment(e.target.value)}
									placeholder="Share details about punctuality, item care, and communication..."
									rows={3}
								/>
							</div>

							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setReviewModalBooking(null)}
									disabled={isProcessingAction}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button"
									onClick={handleReview}
									disabled={isProcessingAction}
								>
									{isProcessingAction ? "Submitting..." : "Submit Review"}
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

export default RentalRequestsPage;

