import React, { useMemo, useRef, useState } from "react";
import CameraCaptureModal from "./CameraCaptureModal";
import { IconX, IconCheck, IconAlertTriangle } from "./Icons";

/**
 * Reusable dual photo uploader supporting both live camera capture ("Take Photo (Camera)")
 * and multi-file selection ("Choose from Device"), with horizontal thumbnail preview & removal.
 */
function ImageCaptureUploader({
  maxFiles = 4,
  files = [],
  onChange,
  label = "Photos",
  hint = "",
  disabled = false,
  onBeforeOpenCamera,
  primaryIndex = null,
  onSelectPrimary = null,
}) {
  const fileInputRef = useRef(null);
  const cameraFallbackInputRef = useRef(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [validationError, setValidationError] = useState("");

  const normalizedItems = useMemo(() => {
    return (files || []).map((entry) => {
      if (entry instanceof File) {
        return { file: entry, preview: URL.createObjectURL(entry) };
      }
      return entry;
    });
  }, [files]);

  const appendSelectedFiles = (rawFiles) => {
    if (!rawFiles || rawFiles.length === 0) return;
    const valid = [];
    for (const file of rawFiles) {
      if (!file.type || !file.type.startsWith("image/")) {
        setValidationError("Please select valid image files only.");
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setValidationError("Each image must be under 10 MB.");
        return;
      }
      valid.push({ file, preview: URL.createObjectURL(file) });
    }
    setValidationError("");
    const next = [...normalizedItems, ...valid].slice(0, maxFiles);
    onChange?.(next);
  };

  const handleFileInputChange = (event) => {
    const picked = Array.from(event.target.files || []);
    appendSelectedFiles(picked);
    event.target.value = "";
  };

  const handleOpenCamera = () => {
    if (disabled || normalizedItems.length >= maxFiles) return;
    setValidationError("");
    onBeforeOpenCamera?.();
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      setCameraModalOpen(true);
    } else {
      cameraFallbackInputRef.current?.click();
    }
  };

  const handleRemove = (index) => {
    const target = normalizedItems[index];
    if (target?.preview?.startsWith("blob:")) {
      URL.revokeObjectURL(target.preview);
    }
    const next = normalizedItems.filter((_, idx) => idx !== index);
    onChange?.(next);
  };

  return (
    <div style={{ display: "grid", gap: "8px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: "13.5px", color: "var(--text)" }}>
          {label} ({normalizedItems.length}/{maxFiles})
        </strong>
        {hint && <span style={{ fontSize: "12px", color: "var(--muted)" }}>{hint}</span>}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple={maxFiles > 1}
        onChange={handleFileInputChange}
        style={{ display: "none" }}
      />
      <input
        ref={cameraFallbackInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInputChange}
        style={{ display: "none" }}
      />

      <div className="photo-source-actions">
        <button
          type="button"
          className="workflow-button secondary photo-source-btn"
          onClick={handleOpenCamera}
          disabled={disabled || normalizedItems.length >= maxFiles}
        >
          <span>📷</span>
          Take Photo (Camera)
        </button>
        <button
          type="button"
          className="workflow-button secondary photo-source-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || normalizedItems.length >= maxFiles}
        >
          <span>📁</span>
          Choose from Device
        </button>
      </div>

      {validationError && (
        <p
          style={{
            margin: 0,
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "12.5px",
            color: "var(--error-text)",
          }}
        >
          <IconAlertTriangle size={14} />
          {validationError}
        </p>
      )}

      {normalizedItems.length > 0 && (
        <div
          className="image-preview-grid"
          style={{
            gridTemplateColumns: `repeat(${Math.min(maxFiles, 4)}, minmax(0, 1fr))`,
            marginTop: "2px",
          }}
        >
          {normalizedItems.map((item, idx) => {
            const isPrimary = onSelectPrimary && primaryIndex === idx;
            return (
              <div
                key={item.preview || idx}
                className={`preview-thumb-card${isPrimary ? " is-primary" : ""}`}
                onClick={onSelectPrimary ? () => onSelectPrimary(idx) : undefined}
                style={{ cursor: onSelectPrimary ? "pointer" : "default" }}
              >
                <img
                  src={item.preview}
                  alt={`Uploaded preview ${idx + 1}`}
                  style={{ height: "86px" }}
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
                    handleRemove(idx);
                  }}
                  disabled={disabled}
                  aria-label={`Remove photo ${idx + 1}`}
                  title="Remove photo"
                >
                  <IconX size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <CameraCaptureModal
        isOpen={cameraModalOpen}
        title={`Take Photo (${normalizedItems.length + 1}/${maxFiles})`}
        subtitle="Frame the item clearly and click Capture Photo."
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

export default ImageCaptureUploader;
