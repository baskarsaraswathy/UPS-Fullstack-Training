package com.rentalplatform.backend.controller;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.service.BookingService;

import lombok.Data;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/bookings")
@RequiredArgsConstructor
public class HandoverController {

    private final BookingService bookingService;

    @GetMapping("/{id}/qr-token")
    public Map<String, Object> getPickupQrToken(@PathVariable Long id) {
        return bookingService.getOrGeneratePickupQrToken(id);
    }

    @PostMapping("/{id}/verify-pickup")
    public Booking verifyPickup(
            @PathVariable Long id,
            @RequestBody VerifyPickupRequest request) {
        return bookingService.verifyPickupHandover(
                id,
                request.getQrToken(),
                request.getPickupPhotos());
    }

    @Data
    public static class VerifyPickupRequest {
        private String qrToken;
        private List<String> pickupPhotos;
    }
}
