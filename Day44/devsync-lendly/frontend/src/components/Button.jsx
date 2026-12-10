import React from "react";

function Button({
  children,
  type = "button",
  variant = "primary",
  size = "md",
  disabled = false,
  loading = false,
  onClick,
  className = "",
  style = {},
  icon = null,
  ...rest
}) {
  const getVariantClass = () => {
    switch (variant) {
      case "secondary":
        return "workflow-button secondary";
      case "success":
        return "workflow-button success";
      case "outline":
        return "workflow-button outline";
      case "link":
        return "btn-link";
      case "danger":
        return "workflow-button danger";
      default:
        return "workflow-button";
    }
  };

  return (
    <button
      type={type}
      className={`${getVariantClass()} ${className}`}
      disabled={disabled || loading}
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "6px",
        cursor: disabled || loading ? "not-allowed" : "pointer",
        opacity: disabled ? 0.6 : 1,
        ...style,
      }}
      {...rest}
    >
      {icon && <span className="btn-icon">{icon}</span>}
      {loading ? "Loading..." : children}
    </button>
  );
}

export default Button;
