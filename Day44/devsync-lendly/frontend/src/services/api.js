import axios from "axios";
import { supabase } from "../lib/supabase";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, "") ||
  (import.meta.env.DEV ? "/api" : "http://localhost:8080/api");

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 20000,
});

const USER_CACHE_TTL_MS = 60 * 1000;
const HISTORY_CACHE_TTL_MS = 60 * 1000;
const ADMIN_LIST_CACHE_TTL_MS = 10 * 1000;
const SHORT_INFLIGHT_TTL_MS = 2 * 1000;

const responseCache = new Map();
const inFlightRequests = new Map();

function cachedDedupFetch(cacheKey, fetcher, ttlMs = 0) {
  const cached = responseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.value);
  }
  const existing = inFlightRequests.get(cacheKey);
  if (existing) {
    return existing;
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .then((result) => {
      if (ttlMs > 0) {
        responseCache.set(cacheKey, { value: result, expiresAt: Date.now() + ttlMs });
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });
  inFlightRequests.set(cacheKey, promise);
  return promise;
}

function invalidateCachePrefix(prefix) {
  for (const key of Array.from(responseCache.keys())) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}

export function clearUserCache(userId = null) {
  if (userId) {
    responseCache.delete(`user:${userId}`);
  } else {
    invalidateCachePrefix("user:");
  }
}

api.interceptors.request.use(async (config) => {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.access_token) {
      config.headers.Authorization = `Bearer ${session.access_token}`;
    }
  } catch {
    // Allow public endpoints without blocking on session lookup
  }

  return config;
});

export function getApiErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  const data = error?.response?.data;
  if (typeof data === "string" && data.trim()) {
    return data.trim();
  }
  return (
    data?.message ||
    data?.detail ||
    data?.error ||
    error?.message ||
    fallback
  );
}

export async function uploadImageToStorage(folderPath, file) {
  const ext = (file?.name?.split(".").pop() || "jpg").toLowerCase();
  const safeExt = ["jpg", "jpeg", "png", "webp", "gif"].includes(ext) ? ext : "jpg";
  const filePath = `${folderPath}/${crypto.randomUUID()}.${safeExt}`;

  const { error: uploadError } = await supabase.storage
    .from("item-images")
    .upload(filePath, file, {
      contentType: file?.type || "image/jpeg",
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message || "Failed to upload image to storage.");
  }

  const { data } = supabase.storage.from("item-images").getPublicUrl(filePath);
  if (!data?.publicUrl) {
    throw new Error("Unable to resolve uploaded image URL.");
  }
  return data.publicUrl;
}

export const searchLocations = async (query, signal) => {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const response = await api.get("/locations/search", {
    params: { q },
    signal,
  });
  return Array.isArray(response.data) ? response.data : [];
};

export const getProducts = async (filters = {}) => {
  const params = {};
  if (filters.keyword?.trim()) params.keyword = filters.keyword.trim();
  if (filters.catId !== null && filters.catId !== undefined && filters.catId !== "") {
    params.catId = filters.catId;
  }
  if (filters.city && filters.city !== "All") params.city = filters.city;
  if (filters.placeId) params.placeId = filters.placeId;
  if (filters.minPrice !== "" && filters.minPrice !== undefined && filters.minPrice !== null) {
    params.minPrice = filters.minPrice;
  }
  if (filters.maxPrice !== "" && filters.maxPrice !== undefined && filters.maxPrice !== null) {
    params.maxPrice = filters.maxPrice;
  }
  if (filters.minTrustScore !== "" && filters.minTrustScore !== undefined && filters.minTrustScore !== null) {
    params.minTrustScore = filters.minTrustScore;
  }
  if (filters.startTime) params.startTime = filters.startTime;
  if (filters.endTime) params.endTime = filters.endTime;
  if (filters.sort) params.sort = filters.sort;

  const response = await api.get("/items/available", { params });
  return response.data;
};

export const getProductById = async (productId) => {
  const response = await api.get(`/items/${productId}`);
  return response.data;
};

export const getItemBookedSlots = async (itemId) => {
  const response = await api.get(`/items/${itemId}/booked-slots`);
  return response.data;
};

export const getItemQuote = async (itemId, { hours = 1, deliveryMethod = "SELF_PICKUP", renterId = null } = {}) => {
  const params = { hours, deliveryMethod };
  if (renterId) params.renterId = renterId;
  const response = await api.get(`/items/${itemId}/quote`, { params });
  return response.data;
};

export const getItemImages = async (itemId) => {
  const response = await api.get(`/items/${itemId}/images`);
  return response.data;
};

export const addItemImage = async (itemId, imageUrl, primary = false) => {
  const response = await api.post(`/items/${itemId}/images`, {
    imageUrl,
    primary,
  });
  return response.data;
};

export const createBooking = async (bookingData) => {
  const response = await api.post("/bookings", bookingData);
  return response.data;
};

export const getBookingsByRenter = async (renterId) => {
  if (!renterId) return [];
  return cachedDedupFetch(
    `bookings:renter:${renterId}`,
    async () => {
      const response = await api.get(`/bookings/renter/${renterId}`);
      return response.data;
    },
    SHORT_INFLIGHT_TTL_MS
  );
};

export const getBookingsByLender = async (lenderId) => {
  if (!lenderId) return [];
  return cachedDedupFetch(
    `bookings:lender:${lenderId}`,
    async () => {
      const response = await api.get(`/bookings/lender/${lenderId}`);
      return response.data;
    },
    SHORT_INFLIGHT_TTL_MS
  );
};

export const approveBooking = async (bookingId) => {
  invalidateCachePrefix("bookings:");
  const response = await api.put(`/bookings/${bookingId}/approve`);
  return response.data;
};

export const updateBookingStatus = async (bookingId, status, rejectionReason = null) => {
  invalidateCachePrefix("bookings:");
  const params = rejectionReason ? { status, rejectionReason } : { status };
  const response = await api.put(`/bookings/${bookingId}/status`, null, { params });
  return response.data;
};

export const completeReturn = async (bookingId, relist = true) => {
  invalidateCachePrefix("bookings:");
  const response = await api.put(`/bookings/${bookingId}/complete-return`, null, {
    params: { relist },
  });
  return response.data;
};

export const getCustomerHistory = async (lenderId, renterId) => {
  if (!lenderId || !renterId) {
    return { timesWithLender: 0, totalRentals: 0, hasRentedBefore: false };
  }
  return cachedDedupFetch(
    `customer-history:${lenderId}:${renterId}`,
    async () => {
      const response = await api.get("/bookings/customer-history", {
        params: { lenderId, renterId },
      });
      return response.data;
    },
    HISTORY_CACHE_TTL_MS
  );
};

export const getUserDashboardStats = async (userId) => {
  const response = await api.get(`/users/${userId}/dashboard-stats`);
  return response.data;
};

export const getPaymentQuote = async (bookingId) => {
  const response = await api.get(`/payments/quote/${bookingId}`);
  return response.data;
};

export const createPayment = async (paymentData) => {
  const response = await api.post("/payments", paymentData);
  return response.data;
};

export const createRazorpayOrder = async (orderData) => {
  const response = await api.post("/payments/create-order", orderData);
  return response.data;
};

export const verifyRazorpayPayment = async (verificationData) => {
  const response = await api.post("/payments/verify", verificationData);
  return response.data;
};

export const getPaymentsByBooking = async (bookingId) => {
  const response = await api.get(`/payments/booking/${bookingId}`);
  return response.data;
};

export const getPickupQrToken = async (bookingId) => {
  const response = await api.get(`/bookings/${bookingId}/qr-token`);
  return response.data;
};

export const verifyPickupHandover = async (bookingId, handoverData) => {
  const response = await api.post(`/bookings/${bookingId}/verify-pickup`, handoverData);
  return response.data;
};

export const createProduct = async (productData) => {
  const response = await api.post("/items", productData);
  return response.data;
};

export const getMyItems = async (ownerId) => {
  const response = await api.get(`/items/owner/${ownerId}`);
  return response.data;
};

export const updateProduct = async (productId, productData) => {
  const response = await api.put(`/items/${productId}`, productData);
  return response.data;
};

export const deleteProduct = async (productId) => {
  const response = await api.delete(`/items/${productId}`);
  return response.data;
};

export const searchProducts = async (keyword) => {
  const response = await api.get("/products/search", {
    params: { keyword },
  });
  return response.data;
};

export const getProductsByCategory = async (categoryId) => {
  const response = await api.get(`/products/category/${categoryId}`);
  return response.data;
};

export const createRentalRequest = async (rentalData) => createBooking(rentalData);

export const getMyRentals = async (renterId) => getBookingsByRenter(renterId);

export const getNotifications = async (recipientId) => {
  if (!recipientId) return [];
  return cachedDedupFetch(
    `notifications:${recipientId}`,
    async () => {
      const response = await api.get(`/notifications/recipient/${recipientId}`);
      return response.data;
    },
    SHORT_INFLIGHT_TTL_MS
  );
};

export const markNotificationRead = async (notificationId) => {
  invalidateCachePrefix("notifications:");
  const response = await api.put(`/notifications/${notificationId}/read`);
  return response.data;
};

export const markAllNotificationsRead = async (recipientId) => {
  invalidateCachePrefix("notifications:");
  const response = await api.put(`/notifications/recipient/${recipientId}/read-all`);
  return response.data;
};

export const getUserById = async (userId) => {
  if (!userId) return null;
  return cachedDedupFetch(
    `user:${userId}`,
    async () => {
      const response = await api.get(`/users/${userId}`);
      return response.data;
    },
    USER_CACHE_TTL_MS
  );
};

export const getUserTrustScore = async (userId) => {
  if (!userId) return null;
  return cachedDedupFetch(
    `trust-score:${userId}`,
    async () => {
      const response = await api.get(`/users/${userId}/trust-score`);
      return response.data;
    },
    USER_CACHE_TTL_MS
  );
};

export const updateUserById = async (userId, userData) => {
  const response = await api.put(`/users/${userId}`, userData);
  clearUserCache(userId);
  responseCache.delete(`trust-score:${userId}`);
  return response.data;
};

export const getCategories = async () => {
  const response = await api.get("/categories");
  return response.data;
};

export const getReviewsByReviewee = async (revieweeId) => {
  const response = await api.get(`/reviews/reviewee/${revieweeId}`);
  return response.data;
};

export const getReviewsByReviewer = async (reviewerId) => {
  const response = await api.get(`/reviews/reviewer/${reviewerId}`);
  return response.data;
};

export const createReturn = async (returnData) => {
  const response = await api.post("/returns", returnData);
  return response.data;
};

export const getReturnByBooking = async (bookingId) => {
  const response = await api.get(`/returns/booking/${bookingId}`);
  return response.data;
};

export const runAiDamageInspection = async (returnId, inspectionData = {}) => {
  const response = await api.post(`/returns/${returnId}/ai-inspect`, inspectionData, {
    timeout: 105000,
  });
  return response.data;
};

export const createDamageReport = async (reportData) => {
  const config =
    typeof FormData !== "undefined" && reportData instanceof FormData
      ? { headers: { "Content-Type": undefined } }
      : undefined;
  const response = await api.post("/damage-reports", reportData, config);
  return response.data;
};

export const getDamageReportsByBooking = async (bookingId) => {
  const response = await api.get(`/damage-reports/booking/${bookingId}`);
  return response.data;
};

export const addDamageEvidence = async (damageId, payload) => {
  const response = await api.post(`/damage-reports/${damageId}/evidence`, payload);
  return response.data;
};

export const withdrawDamageClaim = async (damageId) => {
  const response = await api.post(`/damage-reports/${damageId}/withdraw`);
  return response.data;
};

export const submitBorrowerClaimResponse = async (damageId, payload) => {
  const response = await api.post(`/damage-reports/${damageId}/borrower-response`, payload);
  return response.data;
};

export const getAdminClaims = async (status = "ALL", { forceRefresh = false } = {}) => {
  const normalizedStatus = status || "ALL";
  if (forceRefresh) {
    invalidateCachePrefix("admin:claims:");
  }
  return cachedDedupFetch(
    `admin:claims:${normalizedStatus}`,
    async () => {
      const response = await api.get("/admin/claims", {
        params: normalizedStatus !== "ALL" ? { status: normalizedStatus } : undefined,
      });
      return Array.isArray(response.data) ? response.data : [];
    },
    ADMIN_LIST_CACHE_TTL_MS
  );
};

export const getAdminClaimDetail = async (claimId) => {
  return cachedDedupFetch(
    `admin:claim-detail:${claimId}`,
    async () => {
      const response = await api.get(`/admin/claims/${claimId}`);
      return response.data;
    },
    2000
  );
};

export const markAdminClaimUnderReview = async (claimId) => {
  const response = await api.post(`/admin/claims/${claimId}/under-review`);
  invalidateCachePrefix("admin:claims:");
  responseCache.delete(`admin:claim-detail:${claimId}`);
  return response.data;
};

export const resolveAdminClaim = async (claimId, payload) => {
  const response = await api.post(`/admin/claims/${claimId}/resolve`, payload);
  invalidateCachePrefix("admin:claims:");
  invalidateCachePrefix("admin:payouts:");
  invalidateCachePrefix("admin:reconciliation");
  responseCache.delete(`admin:claim-detail:${claimId}`);
  return response.data;
};

export const getAdminPayouts = async (status = "ALL", { forceRefresh = false } = {}) => {
  const normalizedStatus = status || "ALL";
  if (forceRefresh) {
    invalidateCachePrefix("admin:payouts:");
  }
  return cachedDedupFetch(
    `admin:payouts:${normalizedStatus}`,
    async () => {
      const response = await api.get("/admin/payouts", {
        params: normalizedStatus !== "ALL" ? { status: normalizedStatus } : undefined,
      });
      return Array.isArray(response.data) ? response.data : [];
    },
    ADMIN_LIST_CACHE_TTL_MS
  );
};

export const markAdminPayoutSent = async (payoutId, payload = {}) => {
  const response = await api.post(`/admin/payouts/${payoutId}/mark-sent`, payload);
  invalidateCachePrefix("admin:payouts:");
  invalidateCachePrefix("admin:reconciliation");
  return response.data;
};

export const getAdminReconciliation = async ({ forceRefresh = false } = {}) => {
  if (forceRefresh) {
    invalidateCachePrefix("admin:reconciliation");
  }
  return cachedDedupFetch(
    "admin:reconciliation",
    async () => {
      const response = await api.get("/admin/reconciliation");
      return response.data;
    },
    ADMIN_LIST_CACHE_TTL_MS
  );
};

export const getAdminMe = async () => {
  return cachedDedupFetch(
    "admin:me",
    async () => {
      const response = await api.get("/admin/me");
      return response.data;
    },
    USER_CACHE_TTL_MS
  );
};

export const createReview = async (reviewData) => {
  const response = await api.post("/reviews", reviewData);
  return response.data;
};

export default api;
