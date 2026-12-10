package com.rentalplatform.backend.controller;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.service.ItemService;

import lombok.RequiredArgsConstructor;


@RestController
@RequestMapping({"/api/items", "/api/products"})
@RequiredArgsConstructor
public class ItemController {
    private final ItemService service;
    @GetMapping
    public List<Item> getAll(){
        return service.getAll();
    }

    @GetMapping("/available")
    public List<Item> getAvailable(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Long catId,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String placeId,
            @RequestParam(required = false) BigDecimal minPrice,
            @RequestParam(required = false) BigDecimal maxPrice,
            @RequestParam(required = false) Integer minTrustScore,
            @RequestParam(required = false) Instant startTime,
            @RequestParam(required = false) Instant endTime,
            @RequestParam(required = false) String sort) {
        String search = (keyword != null && !keyword.isBlank()) ? keyword : q;
        boolean hasFilters = (search != null && !search.isBlank())
                || catId != null
                || (city != null && !city.isBlank())
                || (placeId != null && !placeId.isBlank())
                || minPrice != null
                || maxPrice != null
                || minTrustScore != null
                || startTime != null
                || endTime != null
                || (sort != null && !sort.isBlank());
        if (!hasFilters) {
            return service.getAvailable();
        }
        return service.getAvailableFiltered(
                search, catId, city, placeId, minPrice, maxPrice, minTrustScore, startTime, endTime, sort);
    }

    @GetMapping("/search")
    public List<Item> search(@RequestParam(required = false, defaultValue = "") String keyword) {
        return service.getAvailableFiltered(keyword, null, null, null, null, null, null, null, null);
    }

    @GetMapping("/{id}/booked-slots")
    public Map<String, Object> getBookedSlots(@PathVariable Long id) {
        return service.getBookedSlots(id);
    }

    @GetMapping("/{id}/quote")
    public Map<String, Object> getQuote(
            @PathVariable Long id,
            @RequestParam(defaultValue = "1") Integer hours,
            @RequestParam(defaultValue = "SELF_PICKUP") String deliveryMethod,
            @RequestParam(required = false) UUID renterId) {
        return service.calculateQuote(id, hours, deliveryMethod, renterId);
    }

    @GetMapping("/owner/{ownerId}")
    public List<Item> getByOwner(@PathVariable UUID ownerId) {
        return service.getByOwner(ownerId);
    }

    @GetMapping("/category/{catId}")
    public List<Item> getByCategory(@PathVariable Long catId) {
        return service.getByCategory(catId);
    }

    @GetMapping("/{id}")
    public Item get(@PathVariable Long id) {
        return service.get(id);
    }

    @PostMapping
    public Item create(@RequestBody Item item){
        return service.create(item);
    }

    @PutMapping("/{id}")
    public Item update(@PathVariable Long id, @RequestBody Item item) {
        return service.update(id, item);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Map<String, Object>> delete(@PathVariable Long id){
        return ResponseEntity.ok(service.delete(id));
    }
    
    
}
