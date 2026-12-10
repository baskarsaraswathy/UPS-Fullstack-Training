import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import ProductCard from "../components/ProductCard";
import { EntranceCard } from "../components/EntranceCard";
import { ProductGridSkeleton } from "../components/SkeletonLoader";
import {
  getCategories,
  getItemImages,
  getProducts,
  getUserById,
  getApiErrorMessage,
} from "../services/api";
import { useAuth } from "../context/AuthContext";
import { IconSearch, IconMapPin, IconSliders, IconX } from "../components/Icons";
import CityAutocomplete from "../components/CityAutocomplete";
import { isUsableImageUrl, resolvePrimaryImageUrl } from "../utils/productImage";
import "./ProductsPage.css";

function ProductsPage() {
  const { user: authUser, loading: authLoading } = useAuth();
  const [products, setProducts] = useState([]);
  const [categoriesList, setCategoriesList] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedCity, setSelectedCity] = useState("All");
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [userCity, setUserCity] = useState(
    () => localStorage.getItem("user_city") || ""
  );
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minTrustScore, setMinTrustScore] = useState("");
  const [availabilityStart, setAvailabilityStart] = useState("");
  const [availabilityHours, setAvailabilityHours] = useState("2");
  const [sortBy, setSortBy] = useState("newest");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const filterBtnRef = useRef(null);
  const filterModalRef = useRef(null);
  const wasFilterOpenRef = useRef(false);
  const animatedKeysRef = useRef(new Set());

  useEffect(() => {
    if (showAdvancedFilters) {
      wasFilterOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";

      const dialog = filterModalRef.current;
      const focusable = dialog?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable && focusable.length > 0) {
        focusable[0].focus();
      } else {
        dialog?.focus();
      }

      const handleKeyDown = (e) => {
        if (e.key === "Escape") {
          setShowAdvancedFilters(false);
          return;
        }
        if (e.key === "Tab" && focusable && focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = prevOverflow;
        document.removeEventListener("keydown", handleKeyDown);
      };
    } else if (wasFilterOpenRef.current) {
      wasFilterOpenRef.current = false;
      filterBtnRef.current?.focus();
    }
  }, [showAdvancedFilters]);

  const [currentUserId, setCurrentUserId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    getCategories()
      .then((cats) => {
        if (Array.isArray(cats) && cats.length > 0) {
          setCategoriesList(cats);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!authUser?.id) {
      setCurrentUserId(null);
      setUserCity("");
      return;
    }

    let active = true;
    setCurrentUserId(authUser.id);
    getUserById(authUser.id)
      .then((profile) => {
        if (!active) return;
        if (profile?.location && profile.location.trim()) {
          const dbCity = profile.location.trim();
          try {
            localStorage.setItem("user_city", dbCity);
          } catch {
            // ignore storage errors
          }
          setUserCity(dbCity);
        }
      })
      .catch(() => {
        if (!active) return;
        const metaCity = authUser?.user_metadata?.location?.trim();
        if (metaCity) {
          setUserCity(metaCity);
        }
      });

    return () => {
      active = false;
    };
  }, [authLoading, authUser]);

  const fetchCatalog = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      let startTimeIso = null;
      let endTimeIso = null;
      if (availabilityStart) {
        const startDate = new Date(availabilityStart);
        if (!Number.isNaN(startDate.getTime())) {
          const hrs = Math.max(1, Number(availabilityHours || 2));
          startTimeIso = startDate.toISOString();
          endTimeIso = new Date(startDate.getTime() + hrs * 60 * 60 * 1000).toISOString();
        }
      }

      const data = await getProducts({
        keyword: debouncedSearch,
        catId: selectedCategory,
        city: selectedPlace?.city || selectedCity,
        placeId: selectedPlace?.placeId,
        minPrice: minPrice !== "" ? Number(minPrice) : undefined,
        maxPrice: maxPrice !== "" ? Number(maxPrice) : undefined,
        minTrustScore: minTrustScore !== "" ? Number(minTrustScore) : undefined,
        startTime: startTimeIso,
        endTime: endTimeIso,
        sort: sortBy,
      });

      const list = Array.isArray(data) ? data : [];
      const productsWithImages = await Promise.all(
        list.map(async (product) => {
          if (isUsableImageUrl(product.imageUrl)) {
            return product;
          }
          if (Array.isArray(product.images) && product.images.length > 0) {
            return {
              ...product,
              imageUrl: resolvePrimaryImageUrl(product.images, product.imageUrl),
            };
          }
          try {
            const images = await getItemImages(product.itemId);
            return {
              ...product,
              imageUrl: resolvePrimaryImageUrl(images, product.imageUrl),
            };
          } catch {
            return product;
          }
        })
      );

      setProducts(productsWithImages);
    } catch (fetchErr) {
      console.error("Error fetching products:", fetchErr);
      setError(getApiErrorMessage(fetchErr, "Unable to load products from the server."));
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    selectedCategory,
    selectedCity,
    selectedPlace,
    minPrice,
    maxPrice,
    minTrustScore,
    availabilityStart,
    availabilityHours,
    sortBy,
  ]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    const handleItemsUpdated = () => fetchCatalog();
    window.addEventListener("lendly:items-updated", handleItemsUpdated);
    return () => window.removeEventListener("lendly:items-updated", handleItemsUpdated);
  }, [fetchCatalog]);

  const categories = useMemo(() => {
    const base = [{ label: "All", id: null }];
    if (categoriesList.length > 0) {
      return [
        ...base,
        ...categoriesList.map((c) => ({ label: c.catName, id: c.catID })),
      ];
    }
    return [
      ...base,
      { label: "Electronics", id: 1 },
      { label: "Tools & Equipment", id: 2 },
      { label: "Furniture & Home", id: 3 },
      { label: "Outdoor & Events", id: 4 },
    ];
  }, [categoriesList]);

  const visibleProducts = products.filter((product) => {
    const isAvailable =
      product.availability !== false &&
      (product.quantity === undefined ||
        product.quantity === null ||
        Number(product.quantity) > 0);
    const isNotOwnItem =
      !currentUserId ||
      !product.ownerId ||
      String(product.ownerId) !== String(currentUserId);
    return isAvailable && isNotOwnItem;
  });

  const activeFilterCount = [
    minPrice !== "",
    maxPrice !== "",
    minTrustScore !== "",
    Boolean(availabilityStart),
    sortBy !== "newest",
  ].filter(Boolean).length;

  const handleResetAllFilters = () => {
    setSearchTerm("");
    setSelectedCategory(null);
    setSelectedCity("All");
    setSelectedPlace(null);
    setMinPrice("");
    setMaxPrice("");
    setMinTrustScore("");
    setAvailabilityStart("");
    setAvailabilityHours("2");
    setSortBy("newest");
  };

  return (
    <div className="products-page">
      <Navbar />

      <section className="products-header">
        <div className="products-header-content">
          <h1>Explore Verified Rentals</h1>
          <p>
            Search live local inventory by city, trust score, hourly price, and real-time slot availability.
          </p>
        </div>
      </section>

      <section className="products-search-section">
        <div className="search-and-filter-row">
          <div className="search-box">
            <IconSearch size={17} className="search-icon" />
            <input
              type="text"
              placeholder="Search cameras, drills, projectors, cities..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearchTerm("")}
                title="Clear search"
              >
                <IconX size={14} />
              </button>
            )}
          </div>

          <CityAutocomplete
            id="explore-city-filter"
            name="city"
            compact
            allowClear
            value={selectedPlace}
            initialLabel={selectedCity !== "All" ? selectedCity : ""}
            placeholder="All cities"
            onChange={(place) => {
              setSelectedPlace(place);
              setSelectedCity(place ? place.city : "All");
            }}
          />

          <select
            className="sort-select-compact"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort products"
          >
            <option value="newest">Sort: Newest</option>
            <option value="trust_desc">Highest Trust Score</option>
            <option value="price_asc">Lowest Price</option>
            <option value="price_desc">Highest Price</option>
            <option value="location">Nearest / City A–Z</option>
          </select>

          <button
            ref={filterBtnRef}
            type="button"
            className={`filters-toggle-btn${showAdvancedFilters || activeFilterCount > 0 ? " active" : ""}`}
            onClick={() => setShowAdvancedFilters((p) => !p)}
            aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount} active)` : "Filters"}
            aria-expanded={showAdvancedFilters}
          >
            <span className="filters-btn-label-desktop">
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </span>
            <span className="filters-btn-icon-mobile" aria-hidden="true">
              <IconSliders size={18} />
              {activeFilterCount > 0 && (
                <span className="filters-count-badge">{activeFilterCount}</span>
              )}
            </span>
          </button>
        </div>

        {showAdvancedFilters && (
          <div
            className="filters-modal-overlay"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAdvancedFilters(false);
            }}
          >
            <div
              ref={filterModalRef}
              tabIndex={-1}
              className="filters-modal-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="filters-modal-title"
            >
              <div className="filters-modal-header">
                <h2 id="filters-modal-title">Filters</h2>
                <button
                  type="button"
                  className="filters-modal-close"
                  aria-label="Close filters"
                  onClick={() => setShowAdvancedFilters(false)}
                >
                  <IconX size={18} />
                </button>
              </div>

              <div className="filters-modal-body">
                <div className="advanced-filter-field">
                  <label htmlFor="filter-min-price">Min ₹ / hr</label>
                  <input
                    id="filter-min-price"
                    type="number"
                    min="0"
                    placeholder="0"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                  />
                </div>

                <div className="advanced-filter-field">
                  <label htmlFor="filter-max-price">Max ₹ / hr</label>
                  <input
                    id="filter-max-price"
                    type="number"
                    min="0"
                    placeholder="Any"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                  />
                </div>

                <div className="advanced-filter-field">
                  <label htmlFor="filter-trust">Min Trust Score</label>
                  <select
                    id="filter-trust"
                    value={minTrustScore}
                    onChange={(e) => setMinTrustScore(e.target.value)}
                  >
                    <option value="">Any Score</option>
                    <option value="80">80+ Trusted</option>
                    <option value="90">90+ Highly Trusted</option>
                  </select>
                </div>

                <div className="advanced-filter-field advanced-filter-field-datetime">
                  <label htmlFor="filter-start">Needed From</label>
                  <input
                    id="filter-start"
                    type="datetime-local"
                    value={availabilityStart}
                    onChange={(e) => setAvailabilityStart(e.target.value)}
                  />
                </div>

                <div className="advanced-filter-field">
                  <label htmlFor="filter-hours">Duration (hrs)</label>
                  <input
                    id="filter-hours"
                    type="number"
                    min="1"
                    max="72"
                    value={availabilityHours}
                    onChange={(e) => setAvailabilityHours(e.target.value)}
                  />
                </div>
              </div>

              <div className="filters-modal-footer">
                <button
                  type="button"
                  className="reset-filters-btn"
                  onClick={handleResetAllFilters}
                >
                  Reset all
                </button>
                <button
                  type="button"
                  className="filters-apply-btn"
                  onClick={() => setShowAdvancedFilters(false)}
                >
                  Show results
                </button>
              </div>
            </div>
          </div>
        )}

        {userCity && (
          <div className="location-context-bar">
            {selectedCity.toLowerCase() === userCity.toLowerCase() ? (
              <span className="location-context-pill active">
                <IconMapPin size={12} />
                Showing items in your city: <strong>{userCity}</strong>
                <button
                  type="button"
                  className="location-show-all-btn"
                  onClick={() => setSelectedCity("All")}
                >
                  Show all cities
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="location-quick-switch-btn"
                onClick={() => setSelectedCity(userCity)}
              >
                <IconMapPin size={12} />
                Switch back to my city ({userCity})
              </button>
            )}
          </div>
        )}

        <div className="category-filter-wrap">
          <div className="category-filter">
            {categories.map((category) => (
              <button
                key={category.label}
                className={
                  selectedCategory === category.id
                    ? "category-button active"
                    : "category-button"
                }
                onClick={() => setSelectedCategory(category.id)}
              >
                {category.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="products-section">
        <div className="products-section-header">
          <h2>Available Products</h2>
          <span>{loading ? "Syncing..." : `${visibleProducts.length} products`}</span>
        </div>

        {loading && <ProductGridSkeleton count={6} />}

        {!loading && error && (
          <div className="products-message error">
            <p>{error}</p>
            <button
              type="button"
              className="category-button active"
              style={{ marginTop: "10px" }}
              onClick={fetchCatalog}
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && visibleProducts.length > 0 && (
          <div className="products-grid">
            {visibleProducts.map((product, idx) => (
              <EntranceCard
                key={product.itemId}
                itemKey={product.itemId}
                index={idx}
                animatedKeysRef={animatedKeysRef}
              >
                <ProductCard product={product} />
              </EntranceCard>
            ))}
          </div>
        )}

        {!loading && !error && visibleProducts.length === 0 && (
          <div className="products-message">
            <h3>No products match these filters</h3>
            <p>
              {selectedCity !== "All"
                ? `No available items currently match in ${selectedCity}. Try selecting "All Cities" or resetting your filters.`
                : "Try adjusting your price range, availability window, or category selection."}
            </p>
            <div style={{ display: "flex", gap: "8px", justifyContent: "center", flexWrap: "wrap", marginTop: "12px" }}>
              {selectedCity !== "All" && (
                <button
                  type="button"
                  className="category-button active"
                  onClick={() => setSelectedCity("All")}
                >
                  Show all cities
                </button>
              )}
              <button
                type="button"
                className="category-button"
                onClick={handleResetAllFilters}
              >
                Reset All Filters
              </button>
            </div>
          </div>
        )}
      </section>

      <Footer />
    </div>
  );
}

export default ProductsPage;
