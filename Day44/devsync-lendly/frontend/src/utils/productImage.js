const PLACEHOLDER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420" role="img" aria-label="Product image unavailable">
  <defs>
    <linearGradient id="lendlyBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#e3f1ff" />
      <stop offset="100%" stop-color="#c3e0ff" />
    </linearGradient>
  </defs>
  <rect width="600" height="420" fill="url(#lendlyBg)" />
  <rect x="235" y="130" width="130" height="96" rx="16" fill="#ffffff" fill-opacity="0.88" stroke="#7fb8f5" stroke-width="3" />
  <circle cx="272" cy="162" r="10" fill="#5aa2ef" />
  <path d="M250 212 L285 178 L311 200 L328 184 L350 212 Z" fill="#2f80ed" fill-opacity="0.82" />
  <text x="300" y="264" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="22" font-weight="700" fill="#082b4c">Lendly</text>
  <text x="300" y="290" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#36536d">Image unavailable</text>
</svg>
`.trim();

export const DEFAULT_PRODUCT_IMAGE = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(PLACEHOLDER_SVG)}`;

/**
 * Checks whether an image URL is valid and persistent across page reloads.
 * Ephemeral blob: URLs stored in the database become invalid once the creating tab closes.
 */
export function isUsableImageUrl(url) {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (lower === "null" || lower === "undefined") return false;
  if (lower.startsWith("blob:")) return false;

  return (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("data:image/") ||
    trimmed.startsWith("/")
  );
}

/**
 * Resolves the best displayable image URL from a product's image records or fallback URL.
 */
export function resolvePrimaryImageUrl(images = [], fallbackUrl = "") {
  if (Array.isArray(images) && images.length > 0) {
    const primary = images.find((img) => img?.isPrimary && isUsableImageUrl(img?.imageUrl));
    if (primary) return primary.imageUrl.trim();

    const firstValid = images.find((img) => isUsableImageUrl(img?.imageUrl));
    if (firstValid) return firstValid.imageUrl.trim();
  }

  if (isUsableImageUrl(fallbackUrl)) {
    return fallbackUrl.trim();
  }

  return DEFAULT_PRODUCT_IMAGE;
}

/**
 * Resolves an ordered, deduplicated list of usable image URLs (primary image first).
 */
export function resolveGalleryImages(images = [], fallbackUrl = "") {
  const ordered = [];
  const seen = new Set();

  if (Array.isArray(images) && images.length > 0) {
    const sorted = [...images].sort((a, b) => Number(Boolean(b?.isPrimary)) - Number(Boolean(a?.isPrimary)));
    for (const img of sorted) {
      const raw = typeof img === "string" ? img : img?.imageUrl;
      if (isUsableImageUrl(raw)) {
        const clean = raw.trim();
        if (!seen.has(clean)) {
          seen.add(clean);
          ordered.push(clean);
        }
      }
    }
  }

  if (isUsableImageUrl(fallbackUrl)) {
    const cleanFallback = fallbackUrl.trim();
    if (!seen.has(cleanFallback)) {
      ordered.push(cleanFallback);
    }
  }

  return ordered.length > 0 ? ordered : [DEFAULT_PRODUCT_IMAGE];
}

/**
 * Returns a safe image src string, falling back to DEFAULT_PRODUCT_IMAGE.
 */
export function getSafeImageSrc(imageUrl) {
  return isUsableImageUrl(imageUrl) ? imageUrl.trim() : DEFAULT_PRODUCT_IMAGE;
}

/**
 * Swaps a broken <img> element to the default placeholder once without looping.
 */
export function handleProductImageError(event) {
  const img = event.currentTarget;
  if (img.dataset.fallbackApplied === "true") return;
  img.dataset.fallbackApplied = "true";
  img.src = DEFAULT_PRODUCT_IMAGE;
}

/**
 * Converts a File object into a compressed JPEG data URL for persistent storage fallback.
 */
export function fileToCompressedDataUrl(file, maxDimension = 720, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result || ""));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
        const height = Math.max(1, Math.round((img.height || maxDimension) * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result || ""));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}
