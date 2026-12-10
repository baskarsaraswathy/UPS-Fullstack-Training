import React, { useEffect, useId, useRef, useState } from "react";
import { searchLocations } from "../services/api";
import { IconMapPin, IconX } from "./Icons";

export function formatPlaceLabel(place) {
  if (!place) return "";
  if (place.label) return place.label;
  const parts = [place.city, place.state, place.country].filter(
    (p, idx, arr) => p && arr.indexOf(p) === idx
  );
  return parts.join(", ");
}

function CityAutocomplete({
  id,
  name,
  value = null,
  initialLabel = "",
  onChange,
  onBlur,
  placeholder = "Type a city (min 2 chars)...",
  ariaInvalid = false,
  ariaDescribedBy,
  allowClear = false,
  compact = false,
  disabled = false,
  className = "",
}) {
  const generatedId = useId();
  const inputId = id || `city-autocomplete-${generatedId}`;
  const listboxId = `${inputId}-listbox`;

  const [inputValue, setInputValue] = useState(
    () => formatPlaceLabel(value) || initialLabel || ""
  );
  const [options, setOptions] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef(null);
  const abortRef = useRef(null);
  const debounceRef = useRef(null);
  const userTypedRef = useRef(false);

  useEffect(() => {
    const nextLabel = formatPlaceLabel(value) || initialLabel || "";
    if (!userTypedRef.current) {
      setInputValue(nextLabel);
    }
  }, [value, initialLabel]);

  useEffect(() => {
    const handleOutside = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    return () => {
      clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const runSearch = (rawText) => {
    clearTimeout(debounceRef.current);
    abortRef.current?.abort();

    const trimmed = rawText.trim();
    if (trimmed.length < 2) {
      setOptions([]);
      setLoading(false);
      setFetchError("");
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    setLoading(true);
    setFetchError("");
    setIsOpen(true);

    debounceRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const list = await searchLocations(trimmed, controller.signal);
        setOptions(list);
        setActiveIndex(list.length > 0 ? 0 : -1);
      } catch (err) {
        if (err?.name === "CanceledError" || err?.name === "AbortError") {
          return;
        }
        setOptions([]);
        setFetchError("Could not load city suggestions. Please try again.");
      } finally {
        setLoading(false);
      }
    }, 300);
  };

  const handleInputChange = (event) => {
    const text = event.target.value;
    userTypedRef.current = true;
    setInputValue(text);
    if (value) {
      onChange?.(null);
    }
    runSearch(text);
  };

  const handleSelect = (option) => {
    userTypedRef.current = false;
    const label = formatPlaceLabel(option);
    setInputValue(label);
    setOptions([]);
    setIsOpen(false);
    setActiveIndex(-1);
    setFetchError("");
    onChange?.({
      placeId: option.placeId,
      city: option.city,
      state: option.state || "",
      country: option.country,
      latitude: option.latitude,
      longitude: option.longitude,
      label,
    });
  };

  const handleClear = () => {
    userTypedRef.current = false;
    clearTimeout(debounceRef.current);
    abortRef.current?.abort();
    setInputValue("");
    setOptions([]);
    setIsOpen(false);
    setActiveIndex(-1);
    setFetchError("");
    onChange?.(null);
  };

  const handleKeyDown = (event) => {
    if (!isOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
      }
    } else if (event.key === "Enter") {
      if (activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault();
        handleSelect(options[activeIndex]);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
    }
  };

  const showClear = allowClear && Boolean(inputValue || value);

  return (
    <div
      ref={rootRef}
      className={`city-autocomplete ${compact ? "is-compact" : ""} ${className}`.trim()}
    >
      <div className="city-autocomplete-input-wrap">
        {compact && <IconMapPin size={15} className="city-icon" />}
        <input
          id={inputId}
          name={name}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
          }
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          value={inputValue}
          placeholder={placeholder}
          disabled={disabled}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            setTimeout(() => {
              if (rootRef.current && !rootRef.current.contains(document.activeElement)) {
                setIsOpen(false);
                onBlur?.();
              }
            }, 120);
          }}
        />
        {showClear && (
          <button
            type="button"
            className="city-clear-btn"
            onClick={handleClear}
            aria-label="Clear selected city"
            title="Clear city"
          >
            <IconX size={12} />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          className="city-autocomplete-menu"
          aria-label="City suggestions"
        >
          {loading && (
            <div className="city-autocomplete-status">Searching cities...</div>
          )}
          {!loading && fetchError && (
            <div className="city-autocomplete-status error">{fetchError}</div>
          )}
          {!loading && !fetchError && options.length === 0 && (
            <div className="city-autocomplete-status">
              No matching cities found.
            </div>
          )}
          {!loading &&
            !fetchError &&
            options.map((opt, idx) => (
              <button
                key={`${opt.placeId}-${idx}`}
                id={`${listboxId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`city-autocomplete-option ${
                  idx === activeIndex ? "is-active" : ""
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(opt);
                }}
              >
                <IconMapPin size={13} />
                <span>{formatPlaceLabel(opt)}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export default CityAutocomplete;
