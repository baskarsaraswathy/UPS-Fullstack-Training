import React, { useEffect, useRef, useState } from "react";
import "../styles/CardEntrance.css";

function getColumnCount(gridEl) {
  if (!gridEl || typeof window === "undefined") return 1;
  const cols = window
    .getComputedStyle(gridEl)
    .gridTemplateColumns.split(" ")
    .filter((s) => s.trim() && s !== "none").length;
  return Math.max(1, cols);
}

function getDirectionForIndex(index, cols) {
  if (cols <= 1) {
    const mod = index % 3;
    if (mod === 0) return "left";
    if (mod === 1) return "right";
    return "up";
  }
  const col = index % cols;
  if (col === 0) return "left";
  if (col === cols - 1) return "right";
  return "up";
}

// Micro-batch queue so cards intersecting in the same frame stagger 60ms apart and reset per batch
let pendingBatch = [];
let batchRaf = null;

function enqueueStaggerReveal(callback) {
  pendingBatch.push(callback);
  if (batchRaf === null && typeof window !== "undefined") {
    batchRaf = window.requestAnimationFrame(() => {
      const batch = pendingBatch;
      pendingBatch = [];
      batchRaf = null;
      batch.forEach((cb, i) => cb(i * 60));
    });
  }
}

export function EntranceCard({
  itemKey,
  index,
  animatedKeysRef,
  className = "",
  children,
}) {
  const alreadyAnimated = Boolean(
    animatedKeysRef?.current && animatedKeysRef.current.has(itemKey)
  );
  const [visible, setVisible] = useState(alreadyAnimated);
  const [dir, setDir] = useState("up");
  const [delayMs, setDelayMs] = useState(0);
  const elRef = useRef(null);

  useEffect(() => {
    if (visible) return;
    const node = elRef.current;
    if (!node) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      animatedKeysRef?.current?.add(itemKey);
      setVisible(true);
      return;
    }

    const cols = getColumnCount(node.parentElement);
    setDir(getDirectionForIndex(index, cols));

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            observer.disconnect();
            enqueueStaggerReveal((staggerDelay) => {
              setDelayMs(staggerDelay);
              animatedKeysRef?.current?.add(itemKey);
              setVisible(true);
            });
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -20px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, index, itemKey, animatedKeysRef]);

  return (
    <div
      ref={elRef}
      data-entrance-dir={dir}
      style={{ "--entrance-delay": `${delayMs}ms` }}
      className={`entrance-card ${visible ? "is-visible" : "is-hidden"} ${className}`.trim()}
    >
      {children}
    </div>
  );
}
