import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import CameraCaptureModal from "../components/CameraCaptureModal";
import {
	createProduct,
	addItemImage,
	getUserById,
	getCategories,
	getApiErrorMessage,
	uploadImageToStorage,
} from "../services/api";
import { supabase } from "../lib/supabase";
import { IconX, IconCheck, IconAlertTriangle } from "../components/Icons";
import {
	blockInvalidNumberKeys,
	sanitizeDecimalInput,
	sanitizeWholeNumberInput,
	validateDeposit,
	validatePrice,
	validateQuantity,
	validateTextArea,
	focusFirstInvalidField,
} from "../utils/validators";
import CityAutocomplete from "../components/CityAutocomplete";
import "./WorkflowPage.css";

function AddProductPage() {
	const navigate = useNavigate();

	const [categories, setCategories] = useState([]);
	const [form, setForm] = useState({
		itemName: "",
		description: "",
		catID: 1,
		location: "",
		place: null,
		condition: "Good",
		rentalPrice: "",
		securityDeposit: "",
		quantity: 1,
	});

	const [error, setError] = useState("");
	const [fieldErrors, setFieldErrors] = useState({});
	const [imageItems, setImageItems] = useState([]);
	const [primaryIndex, setPrimaryIndex] = useState(0);
	const [isSubmitting, setIsSubmitting] = useState(false);

	const fileInputRef = useRef(null);
	const cameraFallbackInputRef = useRef(null);
	const [cameraModalOpen, setCameraModalOpen] = useState(false);

	useEffect(() => {
		async function loadInitialData() {
			getCategories()
				.then((cats) => {
					if (Array.isArray(cats) && cats.length > 0) {
						setCategories(cats);
					}
				})
				.catch(() => {});

			try {
				const { data } = await supabase.auth.getSession();
				const user = data.session?.user;
				if (!user) return;

				let ownerCity = user.user_metadata?.location || localStorage.getItem("user_city");
				if (!ownerCity && user.id) {
					try {
						const profile = await getUserById(user.id);
						if (profile?.location) ownerCity = profile.location;
					} catch {
						// ignore optional city lookup error
					}
				}
				if (ownerCity && ownerCity.trim()) {
					setForm((prev) => ({
						...prev,
						location: ownerCity.trim(),
					}));
				}
			} catch (err) {
				console.error("Failed to default owner location:", err);
			}
		}

		loadInitialData();
	}, []);

	function validateAddField(name, value) {
		switch (name) {
			case "itemName":
				return validateTextArea(value, { label: "Item name", required: true, maxLength: 80 });
			case "description":
				return validateTextArea(value, { label: "Description", required: true, maxLength: 500 });
			case "location":
				return form.place?.placeId
					? ""
					: "Please select a city from the suggestions.";
			case "quantity":
				return validateQuantity(value);
			case "condition":
				return validateTextArea(value, { label: "Condition", required: true, maxLength: 40 });
			case "rentalPrice":
				return validatePrice(value, { label: "Rent per hour" });
			case "securityDeposit":
				return validateDeposit(value, { label: "Security deposit" });
			default:
				return "";
		}
	}

	function updateField(event) {
		const { name, value } = event.target;
		let nextVal = value;
		if (name === "rentalPrice" || name === "securityDeposit") {
			nextVal = sanitizeDecimalInput(value);
		} else if (name === "quantity") {
			nextVal = sanitizeWholeNumberInput(value);
		}
		setForm((prev) => ({
			...prev,
			[name]: nextVal,
		}));
		if (fieldErrors[name]) {
			setFieldErrors((prev) => ({ ...prev, [name]: validateAddField(name, nextVal) }));
		}
	}

	function handleFieldBlur(event) {
		const { name, value } = event.target;
		setFieldErrors((prev) => ({ ...prev, [name]: validateAddField(name, value) }));
	}

	function appendSelectedFiles(files) {
		if (!files || files.length === 0) return;
		const validItems = [];
		for (const file of files) {
			if (!file.type.startsWith("image/")) {
				setError("Please select valid image files only.");
				return;
			}
			if (file.size > 10 * 1024 * 1024) {
				setError("Each image must be less than 10 MB.");
				return;
			}
			validItems.push({ file, preview: URL.createObjectURL(file) });
		}
		setError("");
		setImageItems((prev) => [...prev, ...validItems].slice(0, 5));
	}

	function handleImageChange(event) {
		const files = Array.from(event.target.files || []);
		appendSelectedFiles(files);
		event.target.value = "";
	}

	function handleOpenCamera() {
		if (imageItems.length >= 5) {
			setError("Maximum 5 images allowed per listing.");
			return;
		}
		setError("");
		if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
			setCameraModalOpen(true);
		} else {
			cameraFallbackInputRef.current?.click();
		}
	}

	function handleRemoveImage(index) {
		setImageItems((prev) => prev.filter((_, idx) => idx !== index));
		if (primaryIndex === index) {
			setPrimaryIndex(0);
		} else if (primaryIndex > index) {
			setPrimaryIndex((prev) => Math.max(0, prev - 1));
		}
	}

	async function handleSubmit(event) {
		event.preventDefault();
		setError("");

		const nextErrors = {
			itemName: validateAddField("itemName", form.itemName),
			description: validateAddField("description", form.description),
			location: validateAddField("location", form.location),
			quantity: validateAddField("quantity", form.quantity),
			condition: validateAddField("condition", form.condition),
			rentalPrice: validateAddField("rentalPrice", form.rentalPrice),
			securityDeposit: validateAddField("securityDeposit", form.securityDeposit),
		};
		setFieldErrors(nextErrors);
		if (Object.values(nextErrors).some(Boolean)) {
			focusFirstInvalidField(nextErrors, [
				["itemName", "add-item-name"],
				["description", "add-item-description"],
				["location", "add-item-location"],
				["quantity", "add-item-quantity"],
				["condition", "add-item-condition"],
				["rentalPrice", "add-item-price"],
				["securityDeposit", "add-item-deposit"],
			]);
			return;
		}

		if (imageItems.length === 0) {
			setError("Please capture or upload at least one item image.");
			return;
		}

		try {
			setIsSubmitting(true);
			const { data } = await supabase.auth.getSession();
			const ownerId = data.session?.user?.id;

			if (!ownerId) {
				throw new Error("Please log in before listing an item.");
			}

			const uploadedUrls = [];
			for (const item of imageItems) {
				const publicUrl = await uploadImageToStorage(ownerId, item.file);
				uploadedUrls.push(publicUrl);
			}

			const createdItem = await createProduct({
				itemName: form.itemName,
				description: form.description,
				catID: Number(form.catID),
				condition: form.condition,
				location: form.place.label,
				placeId: form.place.placeId,
				city: form.place.city,
				state: form.place.state,
				country: form.place.country,
				latitude: form.place.latitude,
				longitude: form.place.longitude,
				ownerId,
				availability: true,
				quantity: Number(form.quantity || 1),
				rentalPrice: Number(form.rentalPrice),
				securityDeposit: Number(form.securityDeposit || 0),
			});

			for (const [index, publicUrl] of uploadedUrls.entries()) {
				const isPrimary = index === primaryIndex;
				await addItemImage(createdItem.itemId, publicUrl, isPrimary);
			}

			window.dispatchEvent(new Event("lendly:items-updated"));
			navigate("/my-listings");
		} catch (submitError) {
			setError(getApiErrorMessage(submitError, "Failed to create listing."));
		} finally {
			setIsSubmitting(false);
		}
	}

	return (
		<div className="workflow-page">
			<Navbar />

			<main className="workflow-content">
				<div className="workflow-heading">
					<div>
						<p className="workflow-kicker">Lender View</p>
						<h1>List an Item</h1>
						<p>Share quality gear with neighbors around you using verified live photos.</p>
					</div>

					<Link to="/my-listings" className="workflow-button secondary">
						Cancel
					</Link>
				</div>

				<form className="workflow-card listing-form" onSubmit={handleSubmit} noValidate>
					<label htmlFor="add-item-name">
						Item Name
						<input
							id="add-item-name"
							name="itemName"
							value={form.itemName}
							onChange={updateField}
							onBlur={handleFieldBlur}
							aria-invalid={Boolean(fieldErrors.itemName)}
							aria-describedby={fieldErrors.itemName ? "add-item-name-error" : undefined}
							placeholder="e.g., Bosch Hammer Drill 650W"
						/>
						{fieldErrors.itemName && (
							<span id="add-item-name-error" className="field-error">
								{fieldErrors.itemName}
							</span>
						)}
					</label>

					<label htmlFor="add-item-description">
						Description
						<textarea
							id="add-item-description"
							name="description"
							maxLength={500}
							value={form.description}
							onChange={updateField}
							onBlur={handleFieldBlur}
							aria-invalid={Boolean(fieldErrors.description)}
							aria-describedby={fieldErrors.description ? "add-item-description-error" : undefined}
							placeholder="Describe condition, included accessories, and pickup instructions..."
						/>
						<span className="field-counter">{form.description.length}/500</span>
						{fieldErrors.description && (
							<span id="add-item-description-error" className="field-error">
								{fieldErrors.description}
							</span>
						)}
					</label>

					<label>
						Category
						<select name="catID" value={form.catID} onChange={updateField}>
							{categories.length > 0 ? (
								categories.map((c) => (
									<option key={c.catID} value={c.catID}>
										{c.catName}
									</option>
								))
							) : (
								<>
									<option value="1">Electronics</option>
									<option value="2">Tools &amp; Equipment</option>
									<option value="3">Furniture &amp; Home</option>
									<option value="4">Outdoor &amp; Events</option>
								</>
							)}
						</select>
					</label>

					<label htmlFor="add-item-location">
						Location / City
						<CityAutocomplete
							id="add-item-location"
							name="location"
							value={form.place}
							initialLabel={form.location}
							placeholder="Type a city (e.g., Salem, Chennai)..."
							onChange={(place) => {
								setForm((prev) => ({
									...prev,
									place,
									location: place ? place.label : "",
								}));
								setFieldErrors((prev) => ({
									...prev,
									location: place?.placeId ? "" : "Please select a city from the suggestions.",
								}));
							}}
							ariaInvalid={Boolean(fieldErrors.location)}
							ariaDescribedBy={fieldErrors.location ? "add-item-location-error" : undefined}
						/>
						{fieldErrors.location && (
							<span id="add-item-location-error" className="field-error">
								{fieldErrors.location}
							</span>
						)}
					</label>

					<label htmlFor="add-item-quantity">
						Quantity Available
						<input
							id="add-item-quantity"
							name="quantity"
							type="text"
							inputMode="numeric"
							value={form.quantity}
							onChange={updateField}
							onBlur={handleFieldBlur}
							onKeyDown={blockInvalidNumberKeys}
							aria-invalid={Boolean(fieldErrors.quantity)}
							aria-describedby={fieldErrors.quantity ? "add-item-quantity-error" : undefined}
						/>
						{fieldErrors.quantity && (
							<span id="add-item-quantity-error" className="field-error">
								{fieldErrors.quantity}
							</span>
						)}
					</label>

					<label htmlFor="add-item-condition">
						Condition
						<input
							id="add-item-condition"
							name="condition"
							value={form.condition}
							onChange={updateField}
							onBlur={handleFieldBlur}
							aria-invalid={Boolean(fieldErrors.condition)}
							aria-describedby={fieldErrors.condition ? "add-item-condition-error" : undefined}
						/>
						{fieldErrors.condition && (
							<span id="add-item-condition-error" className="field-error">
								{fieldErrors.condition}
							</span>
						)}
					</label>

					<label htmlFor="add-item-price">
						Rent per Hour (₹)
						<input
							id="add-item-price"
							name="rentalPrice"
							type="text"
							inputMode="decimal"
							value={form.rentalPrice}
							onChange={updateField}
							onBlur={handleFieldBlur}
							onKeyDown={blockInvalidNumberKeys}
							aria-invalid={Boolean(fieldErrors.rentalPrice)}
							aria-describedby={fieldErrors.rentalPrice ? "add-item-price-error" : undefined}
						/>
						{fieldErrors.rentalPrice && (
							<span id="add-item-price-error" className="field-error">
								{fieldErrors.rentalPrice}
							</span>
						)}
					</label>

					<label htmlFor="add-item-deposit">
						Security Deposit (₹)
						<input
							id="add-item-deposit"
							name="securityDeposit"
							type="text"
							inputMode="decimal"
							value={form.securityDeposit}
							onChange={updateField}
							onBlur={handleFieldBlur}
							onKeyDown={blockInvalidNumberKeys}
							aria-invalid={Boolean(fieldErrors.securityDeposit)}
							aria-describedby={fieldErrors.securityDeposit ? "add-item-deposit-error" : undefined}
						/>
						{fieldErrors.securityDeposit && (
							<span id="add-item-deposit-error" className="field-error">
								{fieldErrors.securityDeposit}
							</span>
						)}
					</label>

					<div className="listing-photo-upload-block" style={{ gridColumn: "1 / -1", display: "grid", gap: "12px" }}>
						<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
							<span style={{ fontWeight: 700, fontSize: "13.5px", color: "#0a2540" }}>
								Item Photos ({imageItems.length}/5 — click a photo to set Primary)
							</span>
							<span style={{ fontSize: "12px", color: "#64748b" }}>
								Uploaded directly to Supabase Storage
							</span>
						</div>

						<input
							ref={fileInputRef}
							type="file"
							accept="image/*"
							multiple
							onChange={handleImageChange}
							style={{ display: "none" }}
						/>
						<input
							ref={cameraFallbackInputRef}
							type="file"
							accept="image/*"
							capture="environment"
							onChange={handleImageChange}
							style={{ display: "none" }}
						/>

						<div className="photo-source-actions">
							<button
								type="button"
								className="workflow-button secondary photo-source-btn"
								onClick={handleOpenCamera}
								disabled={imageItems.length >= 5 || isSubmitting}
							>
								<span>📷</span>
								Take Photo (Camera)
							</button>
							<button
								type="button"
								className="workflow-button secondary photo-source-btn"
								onClick={() => fileInputRef.current?.click()}
								disabled={imageItems.length >= 5 || isSubmitting}
							>
								<span>📁</span>
								Choose from Device
							</button>
						</div>

						{imageItems.length > 0 && (
							<div className="image-preview-grid">
								{imageItems.map((img, idx) => {
									const isPrimary = idx === primaryIndex;
									return (
										<div
											key={img.preview}
											className={`preview-thumb-card${isPrimary ? " is-primary" : ""}`}
											onClick={() => setPrimaryIndex(idx)}
											role="button"
											tabIndex={0}
											onKeyDown={(e) => {
												if (e.key === "Enter" || e.key === " ") {
													e.preventDefault();
													setPrimaryIndex(idx);
												}
											}}
											title="Click to set as primary thumbnail"
										>
											<img
												src={img.preview}
												alt={`Item preview ${idx + 1}`}
											/>
											{isPrimary && (
												<span className="preview-primary-pill">
													<IconCheck size={11} />
													Primary
												</span>
											)}
											<button
												type="button"
												className="preview-remove-btn"
												onClick={(e) => {
													e.stopPropagation();
													handleRemoveImage(idx);
												}}
												aria-label={`Remove image ${idx + 1}`}
												title="Remove photo"
											>
												<IconX size={12} />
											</button>
										</div>
									);
								})}
							</div>
						)}
					</div>

					{error && (
						<p className="workflow-message" style={{ gridColumn: "1 / -1", color: "#b91c1c", background: "#fef2f2", borderColor: "#fecaca" }}>
							<IconAlertTriangle size={15} /> {error}
						</p>
					)}

					<button
						className="workflow-button"
						type="submit"
						disabled={isSubmitting}
						style={{ gridColumn: "1 / -1" }}
					>
						{isSubmitting ? "Uploading Photos & Publishing..." : "Publish listing"}
					</button>
				</form>
			</main>

			<CameraCaptureModal
				isOpen={cameraModalOpen}
				title="Take Live Item Photo"
				subtitle="Frame your item clearly and click Capture Photo."
				onCapture={(file) => {
					appendSelectedFiles([file]);
					setCameraModalOpen(false);
				}}
				onClose={() => setCameraModalOpen(false)}
				onFallbackPicker={() => cameraFallbackInputRef.current?.click()}
			/>
		</div>
	);
}

export default AddProductPage;
