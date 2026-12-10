import React from "react";
import { IconSearch, IconX } from "./Icons";

function SearchBar({
  value,
  onChange,
  onClear,
  placeholder = "Search products by name...",
  className = "",
}) {
  return (
    <div className={`search-box ${className}`}>
      <IconSearch size={17} className="search-icon" />
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          className="search-clear-btn"
          onClick={() => {
            if (onClear) onClear();
            else onChange("");
          }}
          title="Clear search"
        >
          <IconX size={14} />
        </button>
      )}
    </div>
  );
}

export default SearchBar;
