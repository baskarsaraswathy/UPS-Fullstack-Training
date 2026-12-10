package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.Category;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.ItemImage;
import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.CategoryRepository;
import com.rentalplatform.backend.repository.ItemImageRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.UserRepository;

@Service
public class ItemService {
    private final ItemRepository repo;
    private final ItemImageRepository itemImageRepository;
    private final UserRepository userRepository;

    @Autowired(required = false)
    private BookingRepository bookingRepository;

    @Autowired(required = false)
    private CategoryRepository categoryRepository;

    @Autowired(required = false)
    private GeocodingService geocodingService;

    @Autowired
    public ItemService(
            ItemRepository repo,
            ItemImageRepository itemImageRepository,
            UserRepository userRepository) {
        this.repo = repo;
        this.itemImageRepository = itemImageRepository;
        this.userRepository = userRepository;
    }

    public ItemService(
            ItemRepository repo,
            ItemImageRepository itemImageRepository,
            UserRepository userRepository,
            TrustScoreService ignoredTrustScoreService) {
        this(repo, itemImageRepository, userRepository);
    }

    public ItemService(ItemRepository repo, ItemImageRepository itemImageRepository) {
        this(repo, itemImageRepository, null);
    }

    public ItemService(ItemRepository repo) {
        this(repo, null, null);
    }

    private static final Set<String> TERMINAL_BOOKING_STATUSES = Set.of("COMPLETED", "REJECTED", "CANCELLED");

    public List<Item> getAll() {
        return enrichList(filterActive(repo.findAll()));
    }

    public List<Item> getAvailable() {
        return enrichList(filterActive(repo.findByAvailabilityTrue()));
    }

    public List<Item> getAvailableFiltered(
            String keyword,
            Long catId,
            String city,
            BigDecimal minPrice,
            BigDecimal maxPrice,
            Integer minTrustScore,
            Instant startTime,
            Instant endTime,
            String sort) {
        return getAvailableFiltered(
                keyword, catId, city, null, minPrice, maxPrice, minTrustScore, startTime, endTime, sort);
    }

    public List<Item> getAvailableFiltered(
            String keyword,
            Long catId,
            String city,
            String placeId,
            BigDecimal minPrice,
            BigDecimal maxPrice,
            Integer minTrustScore,
            Instant startTime,
            Instant endTime,
            String sort) {
        List<Item> base = enrichList(filterActive(repo.findByAvailabilityTrue()));
        String q = keyword != null ? keyword.trim().toLowerCase(Locale.ROOT) : "";
        String placeFilter = placeId != null ? placeId.trim() : "";
        String cityFilter = (city != null && !city.isBlank() && !"all".equalsIgnoreCase(city.trim()))
                ? city.trim().toLowerCase(Locale.ROOT)
                : "";
        boolean checkDates = startTime != null && endTime != null && endTime.isAfter(startTime) && bookingRepository != null;

        List<Item> filtered = base.stream()
                .filter(it -> (it.getQuantity() == null || it.getQuantity() > 0))
                .filter(it -> {
                    if (q.isEmpty()) return true;
                    String name = it.getItemName() != null ? it.getItemName().toLowerCase(Locale.ROOT) : "";
                    String desc = it.getDescription() != null ? it.getDescription().toLowerCase(Locale.ROOT) : "";
                    String loc = it.getLocation() != null ? it.getLocation().toLowerCase(Locale.ROOT) : "";
                    String cat = it.getCategory() != null ? it.getCategory().toLowerCase(Locale.ROOT) : "";
                    return name.contains(q) || desc.contains(q) || loc.contains(q) || cat.contains(q);
                })
                .filter(it -> catId == null || Objects.equals(it.getCatID(), catId))
                .filter(it -> {
                    if (!placeFilter.isEmpty()) {
                        if (it.getPlaceId() != null && it.getPlaceId().trim().equals(placeFilter)) {
                            return true;
                        }
                        if (!cityFilter.isEmpty() && it.getCity() != null && it.getCountry() != null) {
                            String itemNorm = (it.getCity().trim() + ", " + it.getCountry().trim()).toLowerCase(Locale.ROOT);
                            return itemNorm.equals(cityFilter) || it.getCity().trim().toLowerCase(Locale.ROOT).equals(cityFilter);
                        }
                        return false;
                    }
                    if (cityFilter.isEmpty()) return true;
                    if (it.getCity() != null && it.getCity().trim().toLowerCase(Locale.ROOT).equals(cityFilter)) {
                        return true;
                    }
                    return it.getLocation() != null
                            && it.getLocation().trim().toLowerCase(Locale.ROOT).equals(cityFilter);
                })
                .filter(it -> minPrice == null || (it.getRentalPrice() != null && it.getRentalPrice().compareTo(minPrice) >= 0))
                .filter(it -> maxPrice == null || (it.getRentalPrice() != null && it.getRentalPrice().compareTo(maxPrice) <= 0))
                .filter(it -> {
                    if (minTrustScore == null) return true;
                    Object tsObj = it.getOwner() != null ? it.getOwner().get("trustScore") : null;
                    int ts = tsObj instanceof Number n ? n.intValue() : 85;
                    return ts >= minTrustScore;
                })
                .filter(it -> {
                    if (!checkDates || it.getItemId() == null) return true;
                    long overlaps = bookingRepository.countOverlappingBookings(it.getItemId(), startTime, endTime);
                    int qty = it.getQuantity() != null ? it.getQuantity() : 1;
                    return overlaps < qty;
                })
                .collect(Collectors.toList());

        String sortKey = sort != null ? sort.trim().toLowerCase(Locale.ROOT) : "newest";
        Comparator<Item> comparator = switch (sortKey) {
            case "price_asc" -> Comparator.comparing(
                    it -> it.getRentalPrice() != null ? it.getRentalPrice() : BigDecimal.ZERO);
            case "price_desc" -> Comparator.comparing(
                    (Item it) -> it.getRentalPrice() != null ? it.getRentalPrice() : BigDecimal.ZERO).reversed();
            case "trust_desc" -> Comparator.comparingInt(
                    (Item it) -> {
                        Object tsObj = it.getOwner() != null ? it.getOwner().get("trustScore") : null;
                        return tsObj instanceof Number n ? n.intValue() : 85;
                    }).reversed().thenComparing(Item::getItemId, Comparator.nullsLast(Comparator.reverseOrder()));
            case "location" -> Comparator.comparing(
                    it -> it.getLocation() != null ? it.getLocation().trim().toLowerCase(Locale.ROOT) : "zzz");
            default -> Comparator.comparing(Item::getItemId, Comparator.nullsLast(Comparator.reverseOrder()));
        };
        filtered.sort(comparator);
        return filtered;
    }

    public Map<String, Object> getBookedSlots(Long itemId) {
        Item item = get(itemId);
        List<Map<String, Object>> slots = List.of();
        if (bookingRepository != null) {
            List<Booking> bookings = bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(itemId));
            if (bookings != null) {
                slots = bookings.stream()
                        .filter(b -> b.getStartTime() != null && b.getEndTime() != null)
                        .filter(b -> {
                            String st = b.getStatus() != null ? b.getStatus().trim().toUpperCase(Locale.ROOT) : "";
                            return !TERMINAL_BOOKING_STATUSES.contains(st);
                        })
                        .sorted(Comparator.comparing(Booking::getStartTime))
                        .map(b -> {
                            Map<String, Object> slot = new HashMap<>();
                            slot.put("bookingId", b.getBookingId());
                            slot.put("startTime", b.getStartTime());
                            slot.put("endTime", b.getEndTime());
                            slot.put("status", b.getStatus());
                            return slot;
                        })
                        .toList();
            }
        }
        Map<String, Object> res = new HashMap<>();
        res.put("itemId", item.getItemId());
        res.put("quantity", item.getQuantity());
        res.put("bookedSlots", slots);
        return res;
    }

    public Map<String, Object> calculateQuote(Long itemId, Integer hours, String deliveryMethod, UUID renterId) {
        Item item = get(itemId);
        int resolvedHours = Math.max(1, hours != null ? hours : 1);
        BigDecimal hourlyRate = item.getRentalPrice() != null ? item.getRentalPrice() : BigDecimal.ZERO;
        BigDecimal baseRent = hourlyRate.multiply(BigDecimal.valueOf(resolvedHours));
        BigDecimal standardDeposit = item.getSecurityDeposit() != null ? item.getSecurityDeposit() : BigDecimal.ZERO;

        int renterTrustScore = 85;
        int discountPercent = 0;
        if (renterId != null && userRepository != null) {
            User renter = userRepository.findById(renterId).orElse(null);
            if (renter != null && renter.getTrustScore() != null) {
                renterTrustScore = renter.getTrustScore();
                if (renterTrustScore >= 90) {
                    discountPercent = 20;
                } else if (renterTrustScore >= 80) {
                    discountPercent = 10;
                }
            }
        }

        BigDecimal depositDiscount = standardDeposit
                .multiply(BigDecimal.valueOf(discountPercent))
                .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
        BigDecimal effectiveDeposit = standardDeposit.subtract(depositDiscount).max(BigDecimal.ZERO);
        BigDecimal platformFee = baseRent.multiply(new BigDecimal("0.05")).setScale(0, RoundingMode.HALF_UP);
        BigDecimal deliveryFee = "DELIVERY_PARTNER".equalsIgnoreCase(deliveryMethod)
                ? new BigDecimal("50")
                : BigDecimal.ZERO;
        BigDecimal totalPayable = baseRent.add(effectiveDeposit).add(platformFee).add(deliveryFee);

        Map<String, Object> quote = new HashMap<>();
        quote.put("itemId", item.getItemId());
        quote.put("rentalHours", resolvedHours);
        quote.put("hourlyRate", hourlyRate);
        quote.put("baseRent", baseRent);
        quote.put("standardDeposit", standardDeposit);
        quote.put("depositDiscountPercent", discountPercent);
        quote.put("depositDiscount", depositDiscount);
        quote.put("securityDeposit", effectiveDeposit);
        quote.put("renterTrustScore", renterTrustScore);
        quote.put("platformFee", platformFee);
        quote.put("deliveryFee", deliveryFee);
        quote.put("totalPayable", totalPayable);
        return quote;
    }

    public List<Item> getByOwner(UUID ownerId) {
        return enrichList(filterActive(repo.findByOwnerId(ownerId)));
    }

    public List<Item> getByCategory(Long catId) {
        return enrichList(filterActive(repo.findByCatIDAndAvailabilityTrue(catId)));
    }

    private List<Item> filterActive(List<Item> items) {
        if (items == null) return List.of();
        return items.stream()
                .filter(it -> it != null && !Boolean.TRUE.equals(it.getIsDeleted()))
                .toList();
    }

    public Item get(Long id) {
        Item item = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Item not found"));
        enrichWithImages(item);
        return enrichWithOwner(item);
    }

    public Item create(Item item) {
        if (geocodingService != null) {
            GeocodingService.NormalizedPlace norm = geocodingService.validateAndNormalize(
                    item.getPlaceId(),
                    item.getCity(),
                    item.getState(),
                    item.getCountry(),
                    item.getLatitude(),
                    item.getLongitude());
            item.setPlaceId(norm.placeId());
            item.setCity(norm.city());
            item.setState(norm.state());
            item.setCountry(norm.country());
            item.setLatitude(norm.latitude());
            item.setLongitude(norm.longitude());
            item.setLocation(norm.displayLocation());
        }
        if (item.getQuantity() == null || item.getQuantity() < 1) {
            item.setQuantity(1);
        }
        item.setAvailability(item.getQuantity() > 0);
        item.setIsDeleted(false);
        return repo.save(item);
    }

    public Item update(Long id, Item updated) {
        Item existing = get(id);
        if (updated.getItemName() != null) existing.setItemName(updated.getItemName());
        if (updated.getDescription() != null) existing.setDescription(updated.getDescription());
        if (updated.getPlaceId() != null || updated.getCity() != null) {
            if (geocodingService != null) {
                GeocodingService.NormalizedPlace norm = geocodingService.validateAndNormalize(
                        updated.getPlaceId(),
                        updated.getCity(),
                        updated.getState(),
                        updated.getCountry(),
                        updated.getLatitude(),
                        updated.getLongitude());
                existing.setPlaceId(norm.placeId());
                existing.setCity(norm.city());
                existing.setState(norm.state());
                existing.setCountry(norm.country());
                existing.setLatitude(norm.latitude());
                existing.setLongitude(norm.longitude());
                existing.setLocation(norm.displayLocation());
            } else {
                existing.setPlaceId(updated.getPlaceId());
                existing.setCity(updated.getCity());
                existing.setState(updated.getState());
                existing.setCountry(updated.getCountry());
                existing.setLatitude(updated.getLatitude());
                existing.setLongitude(updated.getLongitude());
                if (updated.getLocation() != null) existing.setLocation(updated.getLocation());
            }
        } else if (updated.getLocation() != null) {
            String incoming = updated.getLocation().trim();
            String current = existing.getLocation() != null ? existing.getLocation().trim() : "";
            if (!incoming.isEmpty() && !incoming.equalsIgnoreCase(current) && geocodingService != null) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Please select a valid city from the autocomplete suggestions.");
            }
        }
        if (updated.getCondition() != null) existing.setCondition(updated.getCondition());
        if (updated.getCatID() != null) existing.setCatID(updated.getCatID());
        if (updated.getRentalPrice() != null) existing.setRentalPrice(updated.getRentalPrice());
        if (updated.getSecurityDeposit() != null) existing.setSecurityDeposit(updated.getSecurityDeposit());
        if (updated.getQuantity() != null && updated.getQuantity() >= 0) {
            existing.setQuantity(updated.getQuantity());
            existing.setAvailability(updated.getQuantity() > 0);
        }
        if (updated.getAvailability() != null) {
            if (Boolean.TRUE.equals(updated.getAvailability()) && bookingRepository != null) {
                List<Booking> itemBookings = bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(id));
                boolean hasOpenDispute = itemBookings != null && itemBookings.stream().anyMatch(b ->
                        "DAMAGE_CLAIMED".equalsIgnoreCase(b.getStatus()) || Boolean.TRUE.equals(b.getHasClaim()));
                if (hasOpenDispute) {
                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "Cannot relist this item while a damage claim is open.");
                }
            }
            existing.setAvailability(updated.getAvailability());
        }
        Item saved = repo.save(existing);
        enrichWithImages(saved);
        return enrichWithOwner(saved);
    }

    @Transactional
    public Map<String, Object> delete(Long id) {
        Item item = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Listing not found"));

        if (Boolean.TRUE.equals(item.getIsDeleted())) {
            return Map.of(
                    "deleted", true,
                    "archived", true,
                    "itemId", id,
                    "message", "Listing has already been removed.");
        }

        if (bookingRepository != null) {
            List<Booking> bookings = bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(id));
            if (bookings != null && !bookings.isEmpty()) {
                boolean hasActive = bookings.stream().anyMatch(b -> {
                    String st = b.getStatus() != null ? b.getStatus().trim().toUpperCase() : "";
                    return !TERMINAL_BOOKING_STATUSES.contains(st);
                });
                if (hasActive) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Cannot delete this listing because it has active or pending rental bookings");
                }

                // Only completed/cancelled/rejected historical bookings exist:
                // soft-delete so rental/payment/review history & trust scores remain intact.
                item.setIsDeleted(true);
                item.setAvailability(false);
                item.setQuantity(0);
                repo.save(item);
                return Map.of(
                        "deleted", true,
                        "archived", true,
                        "itemId", id,
                        "message", "\"" + item.getItemName() + "\" removed from your active listings (historical bookings preserved).");
            }
        }

        try {
            if (itemImageRepository != null) {
                itemImageRepository.deleteByItemItemId(id);
            }
            repo.deleteById(id);
            repo.flush();
            return Map.of(
                    "deleted", true,
                    "archived", false,
                    "itemId", id,
                    "message", "\"" + item.getItemName() + "\" deleted permanently.");
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Cannot delete this listing because it is referenced by existing rental bookings.",
                    ex);
        }
    }

    private List<Item> enrichList(List<Item> items) {
        if (items == null || items.isEmpty()) {
            return items;
        }
        Set<Long> itemIds = items.stream()
                .map(Item::getItemId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        Map<Long, String> primaryUrlByItemId = new HashMap<>();
        if (itemImageRepository != null && !itemIds.isEmpty()) {
            // Single batched query for all items instead of N+1 per-item queries
            List<ItemImage> allImages = itemImageRepository.findByItemItemIdInOrderByIsPrimaryDescImageIdAsc(itemIds);
            for (ItemImage img : allImages) {
                Long itemId = img.getItem() != null ? img.getItem().getItemId() : null;
                if (itemId == null || primaryUrlByItemId.containsKey(itemId)) {
                    continue;
                }
                if (isUsableUrl(img.getImageUrl())) {
                    primaryUrlByItemId.put(itemId, img.getImageUrl().trim());
                }
            }
        }

        Map<UUID, User> ownersById = new HashMap<>();
        if (userRepository != null) {
            Set<UUID> ownerIds = items.stream()
                    .map(Item::getOwnerId)
                    .filter(Objects::nonNull)
                    .collect(Collectors.toSet());
            if (!ownerIds.isEmpty()) {
                userRepository.findAllById(ownerIds).forEach(u -> {
                    if (u != null && u.getUserId() != null) {
                        ownersById.put(u.getUserId(), u);
                    }
                });
            }
        }

        Map<Long, String> categoryNames = new HashMap<>();
        if (categoryRepository != null) {
            categoryRepository.findAll().forEach(c -> {
                if (c != null && c.getCatID() != null) {
                    categoryNames.put(c.getCatID(), c.getCatName());
                }
            });
        }

        for (Item item : items) {
            if (item.getItemId() != null && primaryUrlByItemId.containsKey(item.getItemId())) {
                item.setImageUrl(primaryUrlByItemId.get(item.getItemId()));
            }
            if (item.getOwnerId() != null && ownersById.containsKey(item.getOwnerId())) {
                item.setOwner(toOwnerMap(ownersById.get(item.getOwnerId())));
            }
            if (item.getCatID() != null && categoryNames.containsKey(item.getCatID())) {
                item.setCategory(categoryNames.get(item.getCatID()));
            }
        }
        return items;
    }

    private Item enrichWithImages(Item item) {
        if (item == null || itemImageRepository == null || item.getItemId() == null) {
            return item;
        }
        List<ItemImage> images = itemImageRepository.findByItemItemIdOrderByIsPrimaryDescImageIdAsc(item.getItemId());
        item.setImages(images);
        List<String> urls = images.stream()
                .map(ItemImage::getImageUrl)
                .filter(ItemService::isUsableUrl)
                .map(String::trim)
                .toList();
        item.setImageUrls(urls);
        item.setImageUrl(urls.isEmpty() ? null : urls.get(0));
        return item;
    }

    private Item enrichWithOwner(Item item) {
        if (item == null) {
            return null;
        }
        if (userRepository != null && item.getOwnerId() != null) {
            userRepository.findById(item.getOwnerId()).ifPresent(ownerUser ->
                    item.setOwner(toOwnerMap(ownerUser)));
        }
        if (categoryRepository != null && item.getCatID() != null) {
            categoryRepository.findById(item.getCatID()).ifPresent(cat ->
                    item.setCategory(cat.getCatName()));
        }
        return item;
    }

    private Map<String, Object> toOwnerMap(User ownerUser) {
        Map<String, Object> ownerMap = new HashMap<>();
        ownerMap.put("userId", ownerUser.getUserId());
        ownerMap.put("name", ownerUser.getName());
        ownerMap.put("location", ownerUser.getLocation());
        ownerMap.put("rating", ownerUser.getRating());
        ownerMap.put("trustScore", ownerUser.getTrustScore());
        return ownerMap;
    }

    private static boolean isUsableUrl(String url) {
        return url != null && !url.isBlank() && !url.trim().toLowerCase().startsWith("blob:");
    }
}
