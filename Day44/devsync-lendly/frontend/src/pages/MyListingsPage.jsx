import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import InnovativeToast from "../components/InnovativeNotification";
import { WorkflowListSkeleton } from "../components/SkeletonLoader";
import { getMyItems, updateProduct, deleteProduct, getApiErrorMessage } from "../services/api";
import { supabase } from "../lib/supabase";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { getSafeImageSrc, handleProductImageError } from "../utils/productImage";
import { IconMapPin, IconCheck, IconX, IconAlertTriangle } from "../components/Icons";
import {
	blockInvalidNumberKeys,
	sanitizeDecimalInput,
	sanitizeWholeNumberInput,
	validateDeposit,
	validatePrice,
	validateQuantity,
	validateTextArea,
} from "../utils/validators";
import CityAutocomplete from "../components/CityAutocomplete";
import "./WorkflowPage.css";

function MyListingsPage() {
	const [items, setItems] = useState([]);
	const [loading, setLoading] = useState(true);
	const [toast, setToast] = useState(null);
	const [editingItem, setEditingItem] = useState(null);
	const [editForm, setEditForm] = useState({
		itemName: "",
		description: "",
		location: "",
		condition: "",
		rentalPrice: "",
		securityDeposit: "",
		quantity: 1,
		availability: true,
	});
	const [deletingItem, setDeletingItem] = useState(null);
	const [isProcessing, setIsProcessing] = useState(false);
	const [ownerId, setOwnerId] = useState(null);

	const loadItems = useCallback(async (showSkeleton = false) => {
		try {
			if (showSkeleton) setLoading(true);
			const { data } = await supabase.auth.getSession();
			const activeOwnerId = data.session?.user?.id || null;
			setOwnerId(activeOwnerId);
			if (activeOwnerId) {
				const list = await getMyItems(activeOwnerId);
				setItems(list || []);
			}
		} catch (e) {
			console.error("Failed to load listings:", e);
			setToast({
				type: "error",
				title: "Load Failed",
				message: getApiErrorMessage(e, "Unable to load your listings."),
			});
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		loadItems(true);
	}, [loadItems]);

	useRealtimeSync({
		channelName: `mylistings-live-${ownerId || "anon"}`,
		enabled: Boolean(ownerId),
		subscriptions: ownerId
			? [{ table: "bookings", filter: `lender_id=eq.${ownerId}` }]
			: [],
		onSync: () => loadItems(false),
		pollIntervalMs: 30000,
	});

	const openEditModal = (item) => {
		setEditingItem(item);
		setEditForm({
			itemName: item.itemName || "",
			description: item.description || "",
			location: item.location || "",
			condition: item.condition || "Good Condition",
			rentalPrice: item.rentalPrice ?? "",
			securityDeposit: item.securityDeposit ?? 0,
			quantity: item.quantity ?? 1,
			availability: Boolean(item.availability),
		});
	};

	const getErrorMessage = (err, fallback) => {
		const data = err?.response?.data;
		if (typeof data === "string" && data.trim()) return data.trim();
		return data?.message || data?.detail || data?.error || err?.message || fallback;
	};

	const handleSaveEdit = async (e) => {
		e.preventDefault();
		if (!editingItem) return;

		try {
			setIsProcessing(true);
			const payload = {
				...editingItem,
				itemName: editForm.itemName.trim(),
				description: editForm.description.trim(),
				...(editForm.place?.placeId
					? {
							location: editForm.place.label,
							placeId: editForm.place.placeId,
							city: editForm.place.city,
							state: editForm.place.state,
							country: editForm.place.country,
							latitude: editForm.place.latitude,
							longitude: editForm.place.longitude,
					  }
					: { location: editForm.location.trim() }),
				condition: editForm.condition.trim(),
				rentalPrice: Number(editForm.rentalPrice),
				securityDeposit: Number(editForm.securityDeposit || 0),
				quantity: Math.max(1, Number(editForm.quantity || 1)),
				availability: Boolean(editForm.availability),
			};

			const updated = await updateProduct(editingItem.itemId, payload);
			setItems((prev) =>
				prev.map((it) =>
					it.itemId === editingItem.itemId ? { ...it, ...(updated || payload) } : it
				)
			);
			window.dispatchEvent(new Event("lendly:items-updated"));
			setEditingItem(null);
			setToast({
				type: "success",
				title: "Listing Updated",
				message: `"${payload.itemName}" has been updated.`,
			});
		} catch (err) {
			console.error("Failed to update listing:", err);
			setToast({
				type: "error",
				title: "Update Failed",
				message: getErrorMessage(err, "Could not save changes."),
			});
		} finally {
			setIsProcessing(false);
		}
	};

	const handleToggleAvailability = async (item) => {
		const nextAvailability = !item.availability;
		try {
			setIsProcessing(true);
			await updateProduct(item.itemId, { ...item, availability: nextAvailability });
			setItems((prev) =>
				prev.map((it) =>
					it.itemId === item.itemId ? { ...it, availability: nextAvailability } : it
				)
			);
			setToast({
				type: "info",
				title: nextAvailability ? "Listing Activated" : "Listing Paused",
				message: `"${item.itemName}" is now ${nextAvailability ? "available" : "unavailable"} for rent.`,
			});
		} catch (err) {
			console.error("Failed to toggle availability:", err);
			setToast({
				type: "error",
				title: "Action Failed",
				message: getErrorMessage(err, "Unable to update availability."),
			});
		} finally {
			setIsProcessing(false);
		}
	};

	const handleDeleteConfirm = async () => {
		if (!deletingItem) return;
		const target = deletingItem;
		try {
			setIsProcessing(true);
			const result = await deleteProduct(target.itemId);
			setItems((prev) => prev.filter((it) => it.itemId !== target.itemId));
			setDeletingItem(null);
			setToast({
				type: "success",
				title: "Listing Removed",
				message: result?.message || `"${target.itemName}" has been deleted.`,
			});
		} catch (err) {
			console.error("Failed to delete listing:", err);
			setDeletingItem(null);
			setToast({
				type: "error",
				title: "Delete Failed",
				message: getErrorMessage(err, "Unable to delete this listing."),
			});
		} finally {
			setIsProcessing(false);
		}
	};

	return (
		<div className="workflow-page">
			<Navbar />
			<InnovativeToast notification={toast} onClose={() => setToast(null)} />

			<main className="workflow-content">
				<div className="workflow-heading">
					<div>
						<p className="workflow-kicker">Lender View</p>
						<h1>My Listings</h1>
						<p>Keep track of the items you are sharing, their inventory quantity, and active availability.</p>
					</div>
					<Link to="/add-product" className="workflow-button">
						List an Item
					</Link>
				</div>

				{loading && <WorkflowListSkeleton count={3} />}
				{!loading && items.length === 0 && (
					<p className="workflow-message">You haven't listed any items yet. Start sharing today!</p>
				)}

				{!loading && items.length > 0 && (
				<div className="workflow-list">
					{items.map((item) => (
						<article className="workflow-card" key={item.itemId}>
							<div className="card-header-row">
								<div className="card-header-left">
									<span className="workflow-label">Item #{item.itemId}</span>
									{item.condition && (
										<span className="workflow-label" style={{ background: "#f1f5f9", color: "#475569" }}>
											{item.condition}
										</span>
									)}
								</div>
								<strong
									className={`status ${
										item.availability ? "status-confirmed" : "status-rejected"
									}`}
								>
									{item.availability ? "Available" : "Unavailable"}
								</strong>
							</div>

							<div className="card-main-content">
								<div style={{ display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" }}>
									<img
										src={getSafeImageSrc(item.imageUrl)}
										alt={item.itemName || "Item"}
										onError={handleProductImageError}
										style={{
											width: "84px",
											height: "70px",
											objectFit: "cover",
											borderRadius: "10px",
											border: "1px solid #d3e7f9",
											background: "#dceeff",
											flexShrink: 0,
										}}
									/>
									<div style={{ flex: 1, minWidth: "220px", display: "grid", gap: "6px" }}>
										<div className="item-title-row">
											<h2 className="item-title">{item.itemName}</h2>
										</div>

										<div className="item-meta-bar">
											{item.location && (
												<span className="meta-item">
													<IconMapPin size={14} />
													{item.location}
												</span>
											)}
											<span className="meta-item meta-price">₹{item.rentalPrice} / hr</span>
											{item.securityDeposit != null && (
												<span className="meta-item">Deposit: ₹{item.securityDeposit}</span>
											)}
											<span className="meta-item">
												Qty: <strong>{item.quantity ?? 1}</strong>
											</span>
										</div>
									</div>
								</div>

								{item.description && (
									<p style={{ margin: "4px 0 0", color: "#526b84", fontSize: "14px", lineHeight: "1.5" }}>
										{item.description}
									</p>
								)}
							</div>

							<div className="card-actions" style={{ marginTop: "14px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => openEditModal(item)}
									disabled={isProcessing}
								>
									Edit Details
								</button>
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => handleToggleAvailability(item)}
									disabled={isProcessing}
								>
									{item.availability ? "Pause Listing" : "Mark Available"}
								</button>
								<button
									type="button"
									className="workflow-button danger"
									onClick={() => setDeletingItem(item)}
									disabled={isProcessing}
								>
									Delete
								</button>
							</div>
						</article>
					))}
				</div>
				)}

				{editingItem && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessing) setEditingItem(null);
						}}
					>
						<div className="modal-card innovative">
							<button
								type="button"
								className="modal-close-btn"
								onClick={() => setEditingItem(null)}
								disabled={isProcessing}
							>
								<IconX size={16} />
							</button>
							<h2>Edit Listing</h2>
							<p className="modal-subtitle">Update details for Item #{editingItem.itemId}</p>

							<form onSubmit={handleSaveEdit} className="modal-form-grid" style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
								<label>
									Item Name
									<input
										type="text"
										value={editForm.itemName}
										onChange={(e) => setEditForm((p) => ({ ...p, itemName: e.target.value }))}
										aria-invalid={Boolean(validateTextArea(editForm.itemName, { label: "Item name", required: true, maxLength: 80 }))}
										required
									/>
								</label>

								<label>
									Description
									<textarea
										rows="3"
										maxLength={500}
										value={editForm.description}
										onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
										aria-invalid={Boolean(editForm.description && validateTextArea(editForm.description, { label: "Description", required: false, maxLength: 500 }))}
									/>
									<span className="field-counter">{(editForm.description || "").length}/500</span>
								</label>

								<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
									<label>
										Location
										<CityAutocomplete
											value={editForm.place || null}
											initialLabel={editForm.location}
											placeholder="Search city..."
											onChange={(place) =>
												setEditForm((p) => ({
													...p,
													place,
													location: place ? place.label : "",
												}))
											}
										/>
									</label>
									<label>
										Condition
										<input
											type="text"
											value={editForm.condition}
											onChange={(e) => setEditForm((p) => ({ ...p, condition: e.target.value }))}
										/>
									</label>
								</div>

								<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px" }}>
									<label>
										Rent / hr (₹)
										<input
											type="text"
											inputMode="decimal"
											onKeyDown={blockInvalidNumberKeys}
											value={editForm.rentalPrice}
											onChange={(e) => setEditForm((p) => ({ ...p, rentalPrice: sanitizeDecimalInput(e.target.value) }))}
											aria-invalid={Boolean(validatePrice(editForm.rentalPrice, { label: "Rent per hour" }))}
											required
										/>
									</label>
									<label>
										Deposit (₹)
										<input
											type="text"
											inputMode="decimal"
											onKeyDown={blockInvalidNumberKeys}
											value={editForm.securityDeposit}
											onChange={(e) => setEditForm((p) => ({ ...p, securityDeposit: sanitizeDecimalInput(e.target.value) }))}
											aria-invalid={Boolean(validateDeposit(editForm.securityDeposit))}
										/>
									</label>
									<label>
										Quantity
										<input
											type="text"
											inputMode="numeric"
											onKeyDown={blockInvalidNumberKeys}
											value={editForm.quantity}
											onChange={(e) => setEditForm((p) => ({ ...p, quantity: sanitizeWholeNumberInput(e.target.value) }))}
											aria-invalid={Boolean(validateQuantity(editForm.quantity))}
											required
										/>
									</label>
								</div>

								<label style={{ display: "flex", alignItems: "center", gap: "8px", flexDirection: "row" }}>
									<input
										type="checkbox"
										checked={editForm.availability}
										onChange={(e) => setEditForm((p) => ({ ...p, availability: e.target.checked }))}
										style={{ width: "auto" }}
									/>
									Available for new bookings
								</label>

								<div className="modal-actions">
									<button
										type="button"
										className="workflow-button secondary"
										onClick={() => setEditingItem(null)}
										disabled={isProcessing}
									>
										Cancel
									</button>
									<button type="submit" className="workflow-button" disabled={isProcessing}>
										<IconCheck size={14} />
										{isProcessing ? "Saving..." : "Save Changes"}
									</button>
								</div>
							</form>
						</div>
					</div>
				)}

				{deletingItem && (
					<div
						className="modal-overlay"
						onClick={(e) => {
							if (e.target === e.currentTarget && !isProcessing) setDeletingItem(null);
						}}
					>
						<div className="modal-card innovative">
							<div className="modal-header-with-badge">
								<div className="modal-icon-badge danger">
									<IconAlertTriangle size={22} />
								</div>
								<div className="modal-header-text">
									<h2>Delete Listing?</h2>
									<p>This action cannot be undone.</p>
								</div>
							</div>
							<p style={{ margin: "14px 0", color: "#475569", fontSize: "14px" }}>
								Are you sure you want to remove <strong>{deletingItem.itemName}</strong> from your listings?
							</p>
							<div className="modal-actions">
								<button
									type="button"
									className="workflow-button secondary"
									onClick={() => setDeletingItem(null)}
									disabled={isProcessing}
								>
									Cancel
								</button>
								<button
									type="button"
									className="workflow-button danger"
									onClick={handleDeleteConfirm}
									disabled={isProcessing}
								>
									{isProcessing ? "Deleting..." : "Delete Listing"}
								</button>
							</div>
						</div>
					</div>
				)}
			</main>
		</div>
	);
}

export default MyListingsPage;
