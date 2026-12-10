# Lendly — Module-by-Module Project Analysis & Presentation Guide

> [!NOTE]
> Every file path, class name, endpoint, database table, and limitation below is verified directly against the actual `frontend/` and `backend/` source code.
> **Important Honest Clarifications (Verified in Code):**
> - **RabbitMQ is NOT used:** There is no RabbitMQ/AMQP dependency in `backend/pom.xml` or Java code. Real-time updates are implemented using **Supabase Realtime (`postgres_changes` WebSocket subscriptions)** backed by the PostgreSQL `notifications` and `bookings` tables plus a 20-second polling fallback.
> - **Escrow / Payouts are Manual (No Automated Split Escrow):** Razorpay collects the total (Rent + 5% Platform Fee + Security Deposit) into the platform account in **Test Mode**. Payouts to lenders and deposit refunds to borrowers are tracked in `payouts` and marked `SENT` manually by the Admin.
> - **No Razorpay Webhook Endpoint:** Payment confirmation happens synchronously via `POST /api/payments/verify` using Razorpay HMAC-SHA256 signature verification (plus a local dev fallback when test keys are placeholders).

---

## Complete Module List

1. **Authentication, User Profile & Mode Switching** *(Fully implemented)*
2. **Equipment Catalog, Discovery & City Autocomplete** *(Fully implemented)*
3. **Listing Management & Cloud Image Storage** *(Fully implemented)*
4. **Booking Lifecycle & Time-Slot Conflict Prevention** *(Fully implemented)*
5. **Payments, Pricing Quotes & Security Deposit Tracking** *(Fully implemented in Razorpay Test Mode; manual payout settlement)*
6. **QR-Based Pickup Handover & Baseline Condition Photos** *(Fully implemented)*
7. **Return Submission & AI-Assisted Visual Damage Inspection** *(Fully implemented with Gemini Vision API + local heuristic fallback)*
8. **Damage Claims, Borrower Disputes & Payout Settlement** *(Fully implemented)*
9. **Reviews & Dynamic Trust Score Engine** *(Fully implemented)*
10. **Real-Time Notifications & Admin Console** *(Fully implemented; `payoutUpiId` field currently `null` in backend `listPayouts`)*

---

## Module 1: Authentication, User Profile & Mode Switching

### 1. Module Name and Purpose
- **What it is:** Handles user signup, login, password reset, JWT session verification, profile updates, and switching between **Renting** (borrower) and **Lending** (owner) modes.
- **Why it is needed:** A peer-to-peer rental platform needs verified user identities (`UUID`s), role-based access (`USER` vs `ADMIN`), and a clean way for one person to act as either a borrower or a lender without maintaining two accounts.

### 2. Features & User Workflow
- Register with email/password/name/phone/city (`RegisterPage`), log in (`LoginPage`), reset forgotten password (`ForgotPasswordPage`, `ResetPasswordPage`), edit profile (`ProfilePage`), and switch between **Renting** and **Lending** modes (`Navbar` / `LandingPage`).
- On **Logout**, mode resets to `renting`, user/request caches clear, and on **Login**, users always start in `renting` mode on `/` (Home).
- `ModeRoute` prevents accessing renter-only pages (`/products`, `/my-rentals`, `/payment`) in Lending mode and lender-only pages (`/my-listings`, `/rental-requests`, `/add-product`) in Renting mode.

### 3. Frontend Implementation
- `frontend/src/lib/supabase.js` — initializes `@supabase/supabase-js` client.
- `frontend/src/context/AuthContext.jsx` — resolves Supabase session, fetches `public.users` profile via `getUserById(userId)`, exposes `{ user, session, role, isAdmin, signOut }`.
- `frontend/src/context/ModeContext.jsx` — stores `lendly_mode` (`"renting"` | `"lending"`) in `localStorage` with `try/catch`.
- `frontend/src/components/ProtectedRoute.jsx`, `ModeRoute.jsx`, `AdminRoute.jsx` — route guards.
- `frontend/src/pages/LoginPage.jsx`, `RegisterPage.jsx`, `ProfilePage.jsx`, `ForgotPasswordPage.jsx`, `ResetPasswordPage.jsx`.

### 4. Backend Implementation
- `backend/src/main/java/com/rentalplatform/backend/security/SecurityConfig.java` — configures Spring Security OAuth2 Resource Server JWT decoder using Supabase JWKS (`ES256`), reads `public.users.role` to grant `ROLE_ADMIN` or `ROLE_USER`, enforces `/api/admin/**` for `ADMIN`.
- `UserController.java` (`/api/users`) & `UserService.java` — `GET /api/users/{id}`, `GET /api/users/{id}/trust-score`, `GET /api/users/{id}/dashboard-stats`, `PUT /api/users/{id}`.

### 5. Database
- **`public.users`**: `user_id (UUID PK)`, `name`, `email`, `mobile`, `location`, `place_id`, `city`, `state`, `country`, `latitude`, `longitude`, `rating`, `trust_score` (default `85`), `role` (`USER` | `ADMIN`), `created_at`.

### 6. Technologies Used
- **Supabase Auth** (email/password + JWT ES256 tokens), **Spring Security OAuth2 Resource Server** (stateless JWT validation), **React Context API** (`AuthContext`, `ModeContext`), **React Router DOM v7**.

### 7. Module Workflow
User submits login form → Supabase Auth issues JWT → `api.js` Axios interceptor attaches `Authorization: Bearer <jwt>` → `AuthContext` calls `GET /api/users/{id}` → `SecurityConfig` validates JWT via Supabase JWKS → `UserController` returns profile & `role` → `LoginPage` sets mode to `renting` and navigates to `/`.

### 8. Presentation Preparation
- **What to say:** *"We use Supabase Auth for secure JWT-based authentication, and Spring Security validates every token using Supabase's public JWKS endpoint. A single user account can switch between Renting and Lending modes, enforced by React route guards so renter and lender workflows never mix."*
- **Demo:** Log in as User A → switch to Lending → try typing `/products` (auto-redirects to `/`) → log out → log in as User B (starts fresh in Renting mode on `/`).
- **Faculty Q&A:**
  - *Q: Where are passwords stored?* **A:** In Supabase's managed `auth.users` schema (hashed by Supabase); our `public.users` table only stores profile and trust metadata linked by `user_id` UUID.
  - *Q: How do you prevent a normal user from accessing Admin APIs?* **A:** `SecurityConfig.java` checks `public.users.role` on every JWT and enforces `.requestMatchers("/api/admin/**").hasRole("ADMIN")`, returning `403 Forbidden` to non-admins.

---

## Module 2: Equipment Catalog, Discovery & City Autocomplete

### 1. Module Name and Purpose
- **What it is:** Allows borrowers to search, filter, sort, and inspect rental equipment in their city or across all cities.
- **Why it is needed:** Borrowers need accurate location matching (not broken raw text matching like `"Salem"` vs `"Salem, Tamil Nadu"`) and real-time availability checks for specific date/hour windows.

### 2. Features & User Workflow
- Debounced keyword search, category chips, structured **City Autocomplete** (`place_id` + `"All cities"`), Sort (`Newest`, `Highest Trust Score`, `Lowest Price`, `Highest Price`, `Nearest / City A–Z`), and a **Filters Modal** (`Min/Max ₹/hr`, `Min Trust Score`, `Needed From` date/time, `Duration (hrs)`).
- Product cards display primary image, category badge, city, available unit count (`1 unit` / `N units`), and owner trust score with colored tier dot (green `85+`, amber `60-84`, red `<60`) + tooltip.
- Clicking a card opens `ProductDetailsPage` with live quote calculation and booked time slots.

### 3. Frontend Implementation
- `frontend/src/pages/ProductsPage.jsx` & `ProductsPage.css` — catalog toolbar, filter modal/bottom sheet, category horizontal scroll, and `EntranceCard.jsx` staggered animations.
- `frontend/src/components/CityAutocomplete.jsx` — 2+ char trigger, 300ms debounce, `AbortController` cancellation, keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), requires selecting a valid suggestion.
- `frontend/src/components/ProductCard.jsx` & `frontend/src/pages/ProductDetailsPage.jsx`.

### 4. Backend Implementation
- `ItemController.java` (`@RequestMapping({"/api/items", "/api/products"})`) & `ItemService.java` — `GET /api/items/available` (keyword, `catId`, `city`, `placeId`, `minPrice`, `maxPrice`, `minTrustScore`, `startTime`, `endTime`, `sort`), `GET /api/items/{id}`, `GET /api/items/{id}/quote`, `GET /api/items/{id}/booked-slots`.
- `LocationController.java` & `GeocodingService.java` — `GET /api/locations/search?q=...` proxies OpenStreetMap Nominatim with 24-hour in-memory cache, 1 req/sec upstream throttle, and 30 req/min per-client rate limit.
- `CategoryController.java` & `CategoryService.java` — `GET /api/categories`.

### 5. Database
- **`public.items`**: `item_id (PK)`, `owner_id (FK -> users)`, `cat_id (FK -> categories)`, `item_name`, `description`, `rental_price`, `security_deposit`, `quantity`, `availability`, `location`, `place_id`, `city`, `state`, `country`, `latitude`, `longitude`, `image_url`, `created_at`.
- **`public.categories`**: `cat_id (PK)`, `category_name`.

### 6. Technologies Used
- **OpenStreetMap Nominatim API** (backend geocoding proxy), **Spring Boot JPA**, **Axios**, **IntersectionObserver + CSS transitions** (`EntranceCard`).

### 7. Module Workflow
User types `"sal"` in CityAutocomplete → 300ms debounce → `GET /api/locations/search?q=sal` → `GeocodingService` checks cache or calls Nominatim → user selects suggestion (`place_id`, `city`, `state`, `country`) → `ProductsPage` calls `GET /api/items/available?...` → `ItemService` filters available items & overlapping bookings → returns enriched items with owner trust score.

### 8. Presentation Preparation
- **What to say:** *"Instead of hardcoded city dropdowns, we built a backend geocoding proxy to OpenStreetMap Nominatim with 24-hour caching and rate limiting, so every city is stored with structured coordinates and `place_id`. Users can also filter by exact date/duration and open our responsive Filters modal."*
- **Demo:** On `/products`, type in City Autocomplete, pick a city, open the Filters modal, set price/trust filters, and click a product to view its live quote.
- **Faculty Q&A:**
  - *Q: Why call Nominatim from the backend instead of directly from React?* **A:** Calling from the backend lets us enforce Nominatim's 1 request/second rate limit, cache results for 24 hours across all users, and validate `place_id` server-side before saving.

---

## Module 3: Listing Management & Cloud Image Storage

### 1. Module Name and Purpose
- **What it is:** Enables item owners (Lending mode) to create, edit, relist/unlist, and delete equipment listings with multiple photos.
- **Why it is needed:** Owners need a fast, validated way to publish items with pricing, refundable deposits, and real photos stored reliably in cloud object storage.

### 2. Features & User Workflow
- `AddProductPage`: Item name, category, description, hourly rate, security deposit, quantity, City Autocomplete location, and multi-image uploader (`ImageCaptureUploader` supports file upload + live device camera capture).
- `MyListingsPage`: View all owned items, toggle availability (`List` / `Unlist`), edit price/deposit/details, or delete.
- **Server-side protection:** `ItemService.update` blocks relisting (`availability = true`) with `409 Conflict` if the item currently has an open `DAMAGE_CLAIMED` booking.

### 3. Frontend Implementation
- `frontend/src/pages/AddProductPage.jsx`, `frontend/src/pages/MyListingsPage.jsx`.
- `frontend/src/components/ImageCaptureUploader.jsx` — camera/gallery photo selector.
- `frontend/src/services/api.js` — `uploadImageToStorage()` uploads directly to Supabase Storage bucket `item-images` and returns public URLs.

### 4. Backend Implementation
- `ItemController.java` & `ItemService.java` — `POST /api/items`, `GET /api/items/owner/{ownerId}`, `PUT /api/items/{id}`, `DELETE /api/items/{id}`.
- `ItemImageController.java` & `ItemImageService.java` — `POST /api/items/{itemId}/images`, `GET /api/items/{itemId}/images`, `DELETE /api/items/images/{imageId}`.

### 5. Database
- **`public.items`** and **`public.item_images`** (`image_id (PK)`, `item_id (FK -> items)`, `image_url`, `is_primary`).

### 6. Technologies Used
- **Supabase Storage** (`item-images` public bucket), **HTML5 MediaDevices / File API**, **Spring Data JPA**.

### 7. Module Workflow
Owner fills `AddProductPage` → photos upload to Supabase Storage → `POST /api/items` validates fields & `place_id` → saves `Item` in PostgreSQL → `POST /api/items/{itemId}/images` saves image URLs → item appears in `MyListingsPage` and `Explore`.

### 8. Presentation Preparation
- **What to say:** *"Owners can upload photos from disk or snap them directly with their camera. Images are stored in Supabase Storage and linked in `item_images`, while our backend prevents relisting any item that has an active damage dispute."*
- **Demo:** Switch to Lending mode → open `/add-product` → show form validation + City Autocomplete + `MyListingsPage` toggle.
- **Faculty Q&A:**
  - *Q: Why store images in Supabase Storage instead of PostgreSQL BLOBs?* **A:** Storing binary images in object storage keeps PostgreSQL fast and small, and serves images directly over HTTPS CDN URLs.

---

## Module 4: Booking Lifecycle & Time-Slot Conflict Prevention

### 1. Module Name and Purpose
- **What it is:** Manages the end-to-end rental state machine from borrow request to approval, handover, return, and completion.
- **Why it is needed:** Multiple borrowers may request the same item for overlapping hours. Lendly must prevent double-bookings and automatically handle competing requests.

### 2. Features & User Workflow
- **Booking States:** `REQUESTED` → `APPROVED` → `CONFIRMED` (after payment) → `IN_USE` (after QR pickup) → `RETURNED` (or `DAMAGE_CLAIMED`) → `COMPLETED` (or `REJECTED` / `CANCELLED`).
- **Conflict Prevention:**
  - Rejects new booking requests (`409 Conflict`) if an active/approved booking already overlaps that `[startTime, endTime]` window.
  - Rejects duplicate `REQUESTED` bookings by the same renter for overlapping slots (`400 Bad Request`).
  - When an owner approves one request, all other overlapping `REQUESTED` requests for that item are **automatically rejected** with the conflicting time slot in `rejectionReason` and notified!
- **Owner View (`/rental-requests`):** Shows active vs **Completed** sections, conflict badges, 6-step `BookingStepLine`, borrower trust history, and return verification actions.
- **Borrower View (`/my-rentals`):** Shows 6-step progress, `Pay Now` button on `APPROVED`, `Show Pickup QR` on `CONFIRMED`, `Return Item` on `IN_USE`, and deposit/claim cards.

### 3. Frontend Implementation
- `frontend/src/pages/ProductDetailsPage.jsx` (request submission + booked slots display).
- `frontend/src/pages/RentalRequestsPage.jsx` & `frontend/src/services/rentalRequestsService.js` (owner dashboard with caching).
- `frontend/src/pages/MyRentalsPage.jsx` & `frontend/src/components/BookingStepLine.jsx`.

### 4. Backend Implementation
- `BookingController.java` (`/api/bookings`) & `BookingService.java`:
  - `POST /api/bookings`, `GET /api/bookings/lender/{lenderId}`, `GET /api/bookings/renter/{renterId}`, `PUT /api/bookings/{id}/approve`, `PUT /api/bookings/{id}/status`, `PUT /api/bookings/{id}/complete-return`, `GET /api/bookings/customer-history`, `GET /api/bookings/analytics/{userId}`.
  - `enrichClaimReviewPayout()` attaches `claimStatus`, `damageReport`, `lenderReviewed`, `renterReviewed`, and `payouts` to every booking response.

### 5. Database
- **`public.bookings`**: `booking_id (PK)`, `item_id (FK -> items)`, `renter_id (FK -> users)`, `lender_id (FK -> users)`, `start_time`, `end_time`, `price`, `security_deposit`, `held_deposit_amount`, `overtime_fee`, `status`, `delivery_method`, `pickup_qr_token`, `pickup_photos`, `pickup_time`, `has_claim`, `deposit_status`, `deducted_amount`, `refunded_amount`, `rejection_reason`, `created_at`.

### 6. Technologies Used
- **JPQL Overlap Queries** (`BookingRepository.countOverlappingBookings`), **Spring `@Transactional`**, **React Hooks & Optimistic UI**.

### 7. Module Workflow
Borrower selects start time & hours on `ProductDetailsPage` → `POST /api/bookings` checks slot overlap → saves `REQUESTED` booking & notifies owner → owner clicks `Approve` on `/rental-requests` → `PUT /api/bookings/{id}/approve` auto-rejects overlapping `REQUESTED` bookings → notifies borrower to pay.

### 8. Presentation Preparation
- **What to say:** *"Our booking engine enforces exclusive time-slot locking at the database query level. When an owner approves one request, any competing overlapping requests are automatically rejected with the exact conflicting time slot."*
- **Demo:** Show `BookingStepLine` on `/rental-requests` and `/my-rentals`, and show the Active vs Completed sections.
- **Faculty Q&A:**
  - *Q: How do you check if two time intervals overlap?* **A:** Using standard interval overlap logic in JPQL: `existing.startTime < newEndTime AND existing.endTime > newStartTime`.

---

## Module 5: Payments, Pricing Quotes & Security Deposit Tracking

### 1. Module Name and Purpose
- **What it is:** Calculates transparent rental pricing (including trust-based deposit discounts), collects payment via Razorpay Checkout, verifies signatures server-side, and tracks refundable security deposits.
- **Why it is needed:** Both sides need clear cost breakdowns (Rent + 5% Platform Fee + Security Deposit) and cryptographic proof that payment actually succeeded before unlocking pickup.

### 2. Features & User Workflow
- **Dynamic Pricing Quote:** `baseRent = hourlyRate * hours`, `platformFee = 5% of baseRent`, `securityDeposit` gets a **20% discount for Trust Score ≥ 90** (or 10% for ≥ 85).
- **Razorpay Test Checkout:** Creates an order (`POST /api/payments/create-order`), opens Razorpay modal on `PaymentPage`, and verifies `razorpay_signature` (`POST /api/payments/verify`) using `Utils.verifyPaymentSignature(...)`. Includes a safe local dev fallback when test keys are placeholders.
- **Deposit Tracking:** Payment sets `booking.status = CONFIRMED`, `depositStatus = HELD`, `heldDepositAmount = deposit`, generates `pickupQrToken`, and creates 3 `payments` rows (`RENT`, `PLATFORM_FEE`, `DEPOSIT`).

### 3. Frontend Implementation
- `frontend/src/pages/PaymentPage.jsx` — loads Razorpay `checkout.js`, renders breakdown, handles Checkout modal + dev fallback, navigates to `/my-rentals`.

### 4. Backend Implementation
- `PaymentController.java` (`/api/payments`) & `PaymentService.java`:
  - `GET /api/items/{id}/quote`, `GET /api/payments/quote/{bookingId}`, `POST /api/payments/create-order`, `POST /api/payments/verify`, `GET /api/payments/booking/{bookingId}`.

### 5. Database
- **`public.payments`**: `payment_id (PK)`, `booking_id (FK -> bookings)`, `amount`, `payment_type` (`RENT` | `PLATFORM_FEE` | `DEPOSIT` | `DAMAGE` | `REFUND` | `ADVANCE`), `payment_method`, `transaction_id`, `payment_status` (`COMPLETED`), `created_at`.

### 6. Technologies Used
- **Razorpay Java SDK (`com.razorpay:razorpay-java:1.4.8`)**, **Razorpay Checkout JS**, **HMAC-SHA256 Signature Verification**.

### 7. Module Workflow
Borrower clicks `Pay Now` → `PaymentPage` calls `POST /api/payments/create-order` → Razorpay returns `orderId` → user completes test payment → `POST /api/payments/verify` verifies HMAC signature → sets booking `CONFIRMED`, `depositStatus = HELD`, generates `pickupQrToken`, and saves `RENT`, `PLATFORM_FEE`, `DEPOSIT` rows.

### 8. Presentation Preparation
- **What to say:** *"We use Razorpay in test mode with server-side HMAC-SHA256 signature verification so a payment cannot be spoofed from the browser. High-trust borrowers (90+) automatically get a 20% deposit discount, and every payment is split into Rent, 5% Platform Fee, and Held Deposit records."*
- **Demo:** Walk through the quote breakdown on `ProductDetailsPage` / `PaymentPage`.
- **Faculty Q&A:**
  - *Q: Is Razorpay Secret Key exposed in React?* **A:** No. Only `VITE_RAZORPAY_KEY_ID` is in the frontend; `RAZORPAY_KEY_SECRET` stays strictly on the Spring Boot backend for order creation and signature verification.

---

## Module 6: QR-Based Pickup Handover & Baseline Condition Photos

### 1. Module Name and Purpose
- **What it is:** Verifies physical handover at meetup using a QR code and captures baseline condition photos before the rental starts.
- **Why it is needed:** Prevents disputes about pre-existing scratches or missing parts by proving the item's exact condition at pickup time.

### 2. Features & User Workflow
- After payment (`CONFIRMED`), the borrower opens **Show Pickup QR** (`QrHandoverModal.jsx`), displaying a unique QR token (`LENDLY-QR-{bookingId}-{random}`).
- At meetup, the owner opens **Scan QR & Verify Pickup** (`QrScannerHandoverModal.jsx`), scans the borrower's QR code using the device camera (or enters token), and captures **2 baseline condition photos** (uploaded to `handover/{bookingId}`).
- Backend verifies the token, saves `pickupPhotos` & `pickupTime`, and transitions booking to `IN_USE`.

### 3. Frontend Implementation
- `frontend/src/components/QrHandoverModal.jsx` — renders QR code using `qrcode.react` (`QRCodeCanvas` / `QRCodeSVG`).
- `frontend/src/components/QrScannerHandoverModal.jsx` — scans QR frames using `html5-qrcode` + camera capture for baseline photos.

### 4. Backend Implementation
- `HandoverController.java` (`/api/bookings`) & `BookingService.java`:
  - `GET /api/bookings/{id}/qr-token` — generates/returns `pickupQrToken`.
  - `POST /api/bookings/{id}/verify-pickup` — validates `qrToken` + requires baseline `pickupPhotos`, sets `status = "IN_USE"`.

### 5. Database
- **`public.bookings`**: `pickup_qr_token`, `pickup_photos` (text/JSON array of URLs), `pickup_time`.

### 6. Technologies Used
- **`qrcode.react` (`^4.2.0`)**, **`html5-qrcode` (`^2.3.8`)**, **Supabase Storage**.

### 7. Module Workflow
Borrower opens `QrHandoverModal` (`GET /api/bookings/{id}/qr-token`) → Owner scans QR & snaps 2 photos in `QrScannerHandoverModal` → uploads photos to Supabase Storage → `POST /api/bookings/{id}/verify-pickup` validates token → saves `pickup_photos` & sets `IN_USE`.

### 8. Presentation Preparation
- **What to say:** *"Before the rental starts, the owner must scan the borrower's unique pickup QR code and capture baseline condition photos. This locks in visual proof of the item's pre-rental state."*
- **Demo:** Show `Show Pickup QR` on `/my-rentals` and `Scan QR & Verify Pickup` modal on `/rental-requests`.
- **Faculty Q&A:**
  - *Q: Why require baseline photos at pickup?* **A:** Because our AI visual inspection compares **post-rental return photos** directly against these **pre-rental baseline photos** to detect new damage or swapped items.

---

## Module 7: Return Submission & AI-Assisted Visual Damage Inspection

### 1. Module Name and Purpose
- **What it is:** Handles item return submission with return photos, late/overtime fee calculation, and AI-powered visual comparison against pickup baseline photos.
- **Why it is needed:** Manual inspection of disputes is slow; AI vision quickly highlights visible differences (missing parts, cracks, swapped items) with a confidence score and drafts a damage report if needed.

### 2. Features & User Workflow
- Borrower clicks **Return Item** on `/my-rentals`, selects condition, adds remarks, and uploads return photos → `POST /api/returns` sets booking `RETURNED` (and calculates overtime fee if returned past `endTime` + 15-min grace).
- Owner clicks **AI Inspect & Verify Return** (`AiReturnInspectionModal.jsx`) → `POST /api/returns/{returnId}/ai-inspect`.
- Backend compresses up to 3 baseline + 3 return photos, sends them to **Google Gemini Vision API** (`gemini-2.5-flash` / `2.5-flash-lite` / `2.0-flash`), and returns structured findings (`damageDetected`, `confidence`, `summary`, `issues`, `estimatedCost`). If Gemini times out or API key is missing, a **safe local heuristic fallback** runs so the workflow never crashes.
- If damage is detected, an `AI_DRAFTED` row is saved so the owner can review and submit a formal damage claim (or if clean, verify return & relist).

### 3. Frontend Implementation
- `frontend/src/pages/MyRentalsPage.jsx` (Return modal with `ImageCaptureUploader`).
- `frontend/src/components/AiReturnInspectionModal.jsx` (displays AI findings, confidence %, side-by-side photos, and option to Verify Clean Return or Submit Damage Claim).

### 4. Backend Implementation
- `ReturnController.java` (`/api/returns`), `ReturnService.java`, `AiInspectionService.java`:
  - `POST /api/returns`, `GET /api/returns/booking/{bookingId}`, `POST /api/returns/{id}/ai-inspect`.

### 5. Database
- **`public.returns`**: `return_id (PK)`, `booking_id (FK -> bookings)`, `return_time`, `condition_notes`, `return_photos`.
- **`public.damage_reports`**: stores `AI_DRAFTED` inspection results (`ai_detected`, `ai_confidence`, `ai_analysis_summary`).

### 6. Technologies Used
- **Google Gemini Vision REST API**, **Java `HttpClient` + `ImageIO`** (image resizing/JPEG compression), **Supabase Storage**.

### 7. Module Workflow
Borrower submits return photos (`POST /api/returns`) → Owner runs `AI Inspect` (`POST /api/returns/{id}/ai-inspect`) → `AiInspectionService` fetches & compresses pickup + return images → calls Gemini Vision → parses JSON verdict → saves `AI_DRAFTED` record → returns findings to `AiReturnInspectionModal`.

### 8. Presentation Preparation
- **What to say:** *"When the borrower returns the item with photos, the owner can run AI Visual Inspection. Our backend sends both the pickup baseline photos and return photos to Google Gemini Vision, compares them, and returns a confidence-scored summary—with a local heuristic fallback if the external API is unreachable."*
- **Demo:** Show an AI-inspected claim in `/admin/claims/:id` showing pre-rental photos, return photos, and the AI Condition Summary + confidence badge.
- **Faculty Q&A:**
  - *Q: Does the AI automatically deduct money from the borrower?* **A:** No. The AI only provides evidence and a draft assessment (`AI_DRAFTED`). Only a formal owner claim reviewed by the human Admin can deduct from the deposit.

---

## Module 8: Damage Claims, Borrower Disputes & Payout Settlement

### 1. Module Name and Purpose
- **What it is:** Manages damage claim submission, evidence uploads, claim withdrawal, borrower counter-responses, deposit holds, and manual payout generation.
- **Why it is needed:** Protects both owners (against real damage) and borrowers (against unfair claims) with strict server-side rules and clear financial accounting.

### 2. Features & User Workflow
- **Owner (`/rental-requests`):**
  - Can file one claim (`PENDING`) from `ReportDamageModal` or `AiReturnInspectionModal` → booking becomes `DAMAGE_CLAIMED`, `hasClaim = true`, `depositStatus = HELD`, and item is marked unavailable (`availability = false`).
  - While open: clean verify-return, relist, and duplicate claims are **blocked server-side (`409 Conflict`)**, and clean-return buttons + `Review Borrower` are hidden in UI.
  - Owner can **Add Evidence** or **Withdraw Claim** (only while `PENDING`).
- **Borrower (`/my-rentals`):**
  - Sees claim details, owner photos, deposit status, and refund payout status; can submit a **Borrower Response** with counter-photos (moves claim `PENDING` → `UNDER_REVIEW`).
- **Payout Rules (`PayoutService`):**
  - Clean return verified: queues `PENDING` payouts (`LENDER_RENT` + `BORROWER_DEPOSIT_REFUND`).
  - Claim resolved: `deduction = min(approvedAmount, depositHeld)`. Queues `LENDER_RENT`, `LENDER_DAMAGE` (if `deduction > 0`), and `BORROWER_DEPOSIT_REFUND` (`deposit - deduction`). Unique constraint `(booking_id, type)` prevents duplicate payouts.

### 3. Frontend Implementation
- `frontend/src/components/ReportDamageModal.jsx`, `frontend/src/pages/RentalRequestsPage.jsx`, `frontend/src/pages/MyRentalsPage.jsx`.

### 4. Backend Implementation
- `DamageReportController.java` (`/api/damage-reports`) & `DamageReportService.java` (`create`, `addEvidence`, `withdrawClaim`, `submitBorrowerResponse`).
- `PayoutService.java` (`createPendingPayout`, `createCleanReturnPayouts`, `createClaimResolvedPayouts`, `markPayoutSent`).

### 5. Database
- **`public.damage_reports`**: `damage_id (PK)`, `booking_id (FK -> bookings)`, `damage_description`, `damage_cost`, `claimed_amount`, `approved_amount`, `status` (`AI_DRAFTED`, `PENDING`, `UNDER_REVIEW`, `APPROVED`, `PARTIALLY_APPROVED`, `REJECTED`, `WITHDRAWN`, `DISMISSED`), `evidence_photos`, `borrower_response`, `borrower_photos`, `resolution_note`, `resolved_by`, `resolved_at`.
- **`public.payouts`**: `payout_id (PK)`, `booking_id (FK -> bookings)`, `recipient_id (FK -> users)`, `type` (`LENDER_RENT`, `LENDER_DAMAGE`, `BORROWER_DEPOSIT_REFUND`), `amount`, `status` (`PENDING`, `SENT`, `FAILED`), `reference_no`, `due_date`, `sent_at`, `sent_by`, `note`.

### 6. Technologies Used
- **Spring `@Transactional`**, **PostgreSQL Unique Constraints (`uq_payout_booking_type`)**, **Multipart + JSON REST Endpoints**.

### 7. Module Workflow
Owner submits claim → `POST /api/damage-reports` validates lender identity & no duplicate active claim → sets `PENDING`, booking `DAMAGE_CLAIMED`, item unavailable, notifies borrower → borrower responds on `/my-rentals` (`POST /api/damage-reports/{id}/borrower-response`) → moves to `UNDER_REVIEW` & notifies owner → awaits Admin resolution.

### 8. Presentation Preparation
- **What to say:** *"Once a damage claim is filed, our backend locks the booking in `DAMAGE_CLAIMED`, hides the item from Explore, blocks clean-return/relist actions, and holds the deposit until the borrower responds and the admin resolves it. Every payout is deduplicated by `(booking_id, type)`."*
- **Demo:** Show an open/resolved claim card on `/rental-requests` and the borrower response view on `/my-rentals`.
- **Faculty Q&A:**
  - *Q: What stops an owner from filing two claims or relisting a damaged item?* **A:** Server-side checks in `DamageReportService.create()` and `ItemService.update()` return `409 Conflict` if an active claim or `DAMAGE_CLAIMED` booking exists.

---

## Module 9: Reviews & Dynamic Trust Score Engine

### 1. Module Name and Purpose
- **What it is:** Two-way ratings after rental completion and an explainable Trust Score (`0–100`, baseline `85`) for every user.
- **Why it is needed:** Peer-to-peer marketplaces rely on reputation. High trust scores reward reliable borrowers with lower deposits.

### 2. Features & User Workflow
- Both owner and borrower can submit a 1–5 star review with quick tags and comments (`POST /api/reviews`).
- Once reviewed, the owner card shows `"You rated <name> ★ N"`, marks step 6 (`Reviewed`) done on `BookingStepLine`, and moves the booking to the **Completed** section.
- **Trust Score Formula (`TrustScoreService`):**
  - Baseline: `85`
  - `+3` per completed rental, `+2` per on-time clean return, `+2` per positive review (≥ 4★)
  - `-5` per late return, `-10` per damage flag, `-4` per low review (≤ 2★), clamped to `[0, 100]`.

### 3. Frontend Implementation
- `frontend/src/pages/RentalRequestsPage.jsx`, `MyRentalsPage.jsx`, `ProductCard.jsx` (shield + score + colored tier dot + tooltip), `ProfilePage.jsx`.

### 4. Backend Implementation
- `ReviewController.java` (`/api/reviews`) & `ReviewService.java` (enforces `uq_review_booking_reviewer` so a user can review each booking once).
- `TrustScoreService.java` (`computeBreakdown`, `recalculateAndSave`).

### 5. Database
- **`public.reviews`**: `review_id (PK)`, `booking_id (FK -> bookings)`, `reviewer_id (FK -> users)`, `reviewee_id (FK -> users)`, `rating`, `comment`, `created_at`.

### 6. Technologies Used
- **Spring Data JPA**, **PostgreSQL Unique Constraint (`uq_review_booking_reviewer`)**.

### 7. Module Workflow
Owner submits rating → `POST /api/reviews` saves review → `TrustScoreService` recalculates borrower's `trust_score` → response updates `RentalRequestsPage` → `"Review Borrower"` becomes `"You rated ... ★ N"` and card moves to **Completed**.

### 8. Presentation Preparation
- **What to say:** *"Lendly computes an explainable Trust Score starting at 85, rewarding completed and on-time returns and penalizing late returns or confirmed damage. Borrowers with 90+ trust receive a 20% security deposit discount."*
- **Demo:** Show Trust Score badge on `ProductCard` and `"You rated ... ★ N"` in the Completed list on `/rental-requests`.
- **Faculty Q&A:**
  - *Q: Can a user spam reviews on the same booking?* **A:** No, `reviews` has a unique constraint on `(booking_id, reviewer_id)` enforced by both `ReviewService` and PostgreSQL.

---

## Module 10: Real-Time Notifications & Admin Console

### 1. Module Name and Purpose
- **What it is:** Delivers live activity alerts & unread badges to users, and gives the Admin a dedicated console for dispute settlement, payout tracking, reconciliation, and audit logging.
- **Why it is needed:** Renters and lenders need instant updates on approvals, claims, and payouts; the Admin needs a secure, auditable workspace to resolve disputes and track platform money.

### 2. Features & User Workflow
- **Notifications:** Bell dropdown in `Navbar` + `/notifications` page (grouped by day, unread count badge, mark single/all read) + `InnovativeToast` popups driven by Supabase Realtime (`postgres_changes` on `notifications` and `bookings`) + 20s polling fallback.
- **Admin Console (`/admin`, `/admin/claims`, `/admin/claims/:id`, `/admin/payouts`):**
  - Protected by `AdminRoute` (frontend) and `ROLE_ADMIN` in `SecurityConfig` (backend).
  - **Overview & Damage Claims:** KPI cards, search, status tabs with live counts, sortable/paginated `DataTable`.
  - **Claim Detail (2-column):** Side-by-side pickup & return photos, AI summary + confidence, owner description, borrower response, validated decision panel (`<= depositHeld`), live split preview, `ConfirmDialog` (`"Refund ₹X to the renter, pay ₹Y to the owner"`), and `AdminAuditLog` timeline.
  - **Payouts & Reconciliation:** All-time KPIs (`Rent Collected`, `Platform Fees`, `Deposits Collected`, `Pending/Sent Payouts`, `Open Claims`), payouts `DataTable` (`Booking`, `Owner/Recipient`, `Payout UPI ID` *(note: currently `null` from backend; shows `Reference No` with copy)*, `Rent`, `Platform fee`, `Net payout`, `Status`, `Date`, `Action`), and `Mark sent` `ConfirmDialog` mirroring a `DAMAGE`/`REFUND` row in `payments`.

### 3. Frontend Implementation
- `frontend/src/context/NotificationContext.jsx`, `frontend/src/pages/NotificationsPage.jsx`, `frontend/src/components/InnovativeNotification.jsx`.
- `frontend/src/pages/admin/AdminLayout.jsx`, `AdminDashboardPage.jsx`, `AdminClaimsPage.jsx`, `AdminClaimDetailPage.jsx`, `AdminPayoutsPage.jsx`, `frontend/src/components/admin/AdminUI.jsx`.

### 4. Backend Implementation
- `NotificationController.java` (`/api/notifications`) & `NotificationService.java`.
- `AdminController.java` (`/api/admin/**`) & `AdminService.java` (`listClaims`, `getClaimDetail`, `markUnderReview`, `resolveClaim`, `listPayouts`, `markPayoutSent`, `getReconciliation`).

### 5. Database
- **`public.notifications`**: `notification_id (PK)`, `recipient_id (FK -> users)`, `type`, `title`, `message`, `related_booking_id`, `is_read`, `created_at`.
- **`public.admin_audit_logs`**: `log_id (PK)`, `admin_id (FK -> users)`, `action`, `booking_id`, `old_values`, `new_values`, `created_at`.

### 6. Technologies Used
- **Supabase Realtime (`postgres_changes`)**, **Spring Security RBAC (`ROLE_ADMIN`)**, **Custom Reusable React Admin UI (`DataTable`, `ConfirmDialog`, `StatusBadge`)**.

### 7. Module Workflow
Claim event occurs → `NotificationService` inserts row in `notifications` → Supabase Realtime pushes event to `NotificationContext` → updates bell badge & shows `InnovativeToast` → Admin opens `/admin/claims/:id` → reviews photos & AI summary → clicks `Partially approve` → confirms in `ConfirmDialog` → `POST /api/admin/claims/{id}/resolve` updates claim & booking, creates payouts, writes `AdminAuditLog`, notifies both users.

### 8. Presentation Preparation
- **What to say:** *"Notifications are pushed live using Supabase Realtime subscriptions on PostgreSQL tables rather than polling alone. For platform governance, our Admin Console enforces `ROLE_ADMIN` in Spring Security, displays side-by-side condition evidence and AI findings, requires explicit confirmation dialogs before settling funds, and logs every admin action in `admin_audit_logs`."*
- **Demo:** Show the bell dropdown, open `/admin`, filter claims, open `/admin/claims/:id` (show two-column photo comparison & split preview without triggering settlement), and show `/admin/payouts` reconciliation KPIs.
- **Faculty Q&A:**
  - *Q: Do you use RabbitMQ for notifications?* **A:** No, we use Supabase Realtime (`postgres_changes` over WebSockets) backed by PostgreSQL `notifications` and `bookings` tables, with a 20-second polling fallback, which removes the need to host a separate RabbitMQ broker.
  - *Q: How do you ensure accountability for admin settlements?* **A:** Every admin state change (`CLAIM_UNDER_REVIEW`, `CLAIM_RESOLVED`, `PAYOUT_SENT`) writes an immutable row to `admin_audit_logs` with `admin_id`, `booking_id`, old/new values, and timestamp.

---

## Overall Architecture & Module Connections

```
React + Vite SPA (Vercel/Netlify)
  ├── Supabase JS Auth + Storage (JWT + Item/Handover/Return/Damage Photos)
  ├── Supabase Realtime WebSockets (Live Notifications & Booking Sync)
  └── Axios REST Client (/api/* with Bearer JWT)
          │
          ▼
Spring Boot 4.1.1 API (Java 21, Render Docker)
  ├── SecurityConfig (Supabase JWKS JWT + ROLE_ADMIN guard on /api/admin/**)
  ├── Controllers & Services (Items, Geocoding, Bookings, Payments, Handover, Returns, AI, Claims, Payouts, Reviews, TrustScore, Admin)
  ├── External APIs: Razorpay (Orders & HMAC Verify), Google Gemini Vision, OpenStreetMap Nominatim
  └── Spring Data JPA / Hibernate
          │
          ▼
Supabase PostgreSQL (users, categories, items, item_images, bookings, payments, returns, damage_reports, payouts, reviews, notifications, admin_audit_logs)
```

---

## Suggested Presentation Order (10–12 Minutes)
1. **Introduction & Architecture** (1 min) — Problem statement (idle items + trust gap in peer-to-peer rentals) + React/Spring Boot/Supabase stack.
2. **Module 1: Auth & Renting/Lending Mode** (1 min) — JWT flow, mode switching, route guards.
3. **Module 2 & 3: Discovery, City Autocomplete & Listings** (1.5 min) — Nominatim proxy, Filter modal, Supabase Storage uploads.
4. **Module 4: Booking Lifecycle & Conflict Prevention** (1.5 min) — Overlap detection & auto-rejection.
5. **Module 5: Razorpay Payments & Deposit Holds** (1.5 min) — Trust-based deposit discounts + HMAC verification.
6. **Module 6: QR Pickup Handover & Baseline Photos** (1 min) — `qrcode.react` + `html5-qrcode`.
7. **Module 7: Return & AI Visual Inspection** (1.5 min) — Gemini Vision comparison + fallback.
8. **Module 8 & 10: Damage Claims, Admin Console & Live Notifications** (2 min) — Dispute lock, two-column Admin review, `ConfirmDialog`, payouts, audit log, Supabase Realtime.
9. **Module 9: Reviews & Trust Score** (1 min) — Score formula + Completed state.

---

## Complete End-to-End Project Workflow
1. **Register & List (Owner):** User A signs up → switches to **Lending** → creates listing with City Autocomplete & photos.
2. **Discover & Book (Borrower):** User B logs in (starts in **Renting** on `/`) → searches Explore → requests time slot.
3. **Approve & Pay:** User A approves (auto-rejecting overlapping requests) → User B pays Rent + 5% Fee + Held Deposit via Razorpay → booking becomes `CONFIRMED` with `pickupQrToken`.
4. **QR Pickup:** At meetup, User A scans User B's QR code and captures 2 baseline photos → booking becomes `IN_USE`.
5. **Return & Inspection:** User B returns item with photos → `RETURNED` → User A either verifies clean return (queuing `LENDER_RENT` + `BORROWER_DEPOSIT_REFUND` payouts) or runs AI Vision & files a claim (`DAMAGE_CLAIMED`).
6. **Dispute Settlement & Review:** User B responds → Admin resolves claim on `/admin/claims/:id` (splitting deposit into payouts + audit log) and marks payouts `SENT` on `/admin/payouts` → both parties rate each other → Trust Scores update and booking moves to **Completed**.
