import React from "react";
import "./SkeletonLoader.css";

export function ProductGridSkeleton({ count = 6 }) {
  return (
    <div className="products-grid" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skeleton-card">
          <div className="skeleton-shimmer skeleton-media" />
          <div className="skeleton-body">
            <div className="skeleton-row">
              <div className="skeleton-shimmer skeleton-pill" />
              <div className="skeleton-shimmer skeleton-pill small" />
            </div>
            <div className="skeleton-shimmer skeleton-title" />
            <div className="skeleton-shimmer skeleton-line" />
            <div className="skeleton-shimmer skeleton-line short" />
            <div className="skeleton-row bottom">
              <div className="skeleton-shimmer skeleton-price" />
              <div className="skeleton-shimmer skeleton-btn" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function WorkflowListSkeleton({ count = 3 }) {
  return (
    <div className="workflow-list" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skeleton-workflow-card">
          <div className="skeleton-row">
            <div className="skeleton-shimmer skeleton-pill" />
            <div className="skeleton-shimmer skeleton-pill small" />
          </div>
          <div className="skeleton-shimmer skeleton-title wide" />
          <div className="skeleton-shimmer skeleton-line" />
          <div className="skeleton-shimmer skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

export function DetailsSkeleton() {
  return (
    <div className="product-details-card skeleton-details" aria-busy="true" aria-label="Loading item details">
      <div className="skeleton-shimmer skeleton-details-image" />
      <div className="skeleton-details-info">
        <div className="skeleton-shimmer skeleton-pill" />
        <div className="skeleton-shimmer skeleton-title wide" />
        <div className="skeleton-shimmer skeleton-line" />
        <div className="skeleton-shimmer skeleton-line short" />
        <div className="skeleton-shimmer skeleton-block" />
        <div className="skeleton-shimmer skeleton-block" />
      </div>
    </div>
  );
}
