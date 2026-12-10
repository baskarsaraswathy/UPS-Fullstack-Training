import React from "react";
import { Link } from "react-router-dom";
import { IconMapPin, IconShield } from "./Icons";
import { getTrustScoreMeta } from "../utils/trustScore";
import {
  getSafeImageSrc,
  handleProductImageError,
} from "../utils/productImage";

function getTrustTintClass(score) {
  const num = Number(score);
  if (!Number.isFinite(num) || num >= 85) return "trust-tier-high";
  if (num >= 60) return "trust-tier-mid";
  return "trust-tier-low";
}

function ProductCard({ product }) {
  if (!product) return null;

  const imageSrc = getSafeImageSrc(product.imageUrl);
  const ownerName = product.owner?.name;
  const ownerTrust = product.owner?.trustScore;
  const trustMeta = ownerTrust != null ? getTrustScoreMeta(ownerTrust) : null;
  const qty =
    product.quantity !== undefined && product.quantity !== null
      ? Number(product.quantity)
      : 1;

  return (
    <div className="product-card card" key={product.itemId}>
      <div className="product-image">
        <img
          src={imageSrc}
          alt={product.itemName || "Product"}
          loading="lazy"
          onError={handleProductImageError}
        />
      </div>

      <div className="product-content">
        <div className="product-card-meta">
          <span className="product-category">
            {product.category || "Rental Gear"}
          </span>
          {product.location && (
            <span className="product-location-tag">
              <IconMapPin size={11} />
              {product.location}
            </span>
          )}
        </div>

        <h3>{product.itemName}</h3>

        <p className="product-description">
          {product.description || "Verified peer-to-peer rental item."}
        </p>

        <div className="product-stock-row">
          <span className="stock-indicator">
            Available: <strong>{qty} {qty === 1 ? "unit" : "units"}</strong>
          </span>
          {ownerName && (
            <span className="stock-indicator owner-chip">
              By <strong>{ownerName}</strong>
              {trustMeta && (
                <span
                  className="owner-trust-inline"
                  title={`${trustMeta.tier} (${trustMeta.score}/100)`}
                >
                  <span className={`owner-trust-icon ${getTrustTintClass(trustMeta.score)}`}>
                    <IconShield size={12} />
                  </span>
                  <span>{trustMeta.score}</span>
                </span>
              )}
            </span>
          )}
          {product.condition && (
            <span className="stock-indicator">{product.condition}</span>
          )}
        </div>

        <div className="product-bottom">
          <div className="product-price">
            <strong>₹{product.rentalPrice}</strong>
            <span>/ hour</span>
          </div>

          <Link
            to={`/products/${product.itemId}`}
            className="view-details-button"
          >
            View Details
          </Link>
        </div>
      </div>
    </div>
  );
}

export default ProductCard;
