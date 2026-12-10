import React from "react";
import { Link } from "react-router-dom";

function CategoryCard({
  title,
  description,
  to = "/products",
  actionText = "View items",
  icon = null,
  className = "",
  onClick,
}) {
  const content = (
    <>
      {icon && <div className="category-card-icon">{icon}</div>}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      <span className="more">{actionText}</span>
    </>
  );

  if (onClick) {
    return (
      <div className={`category-card card ${className}`} onClick={onClick} role="button" tabIndex={0}>
        {content}
      </div>
    );
  }

  return (
    <Link to={to} className={`category-card card ${className}`}>
      {content}
    </Link>
  );
}

export default CategoryCard;
