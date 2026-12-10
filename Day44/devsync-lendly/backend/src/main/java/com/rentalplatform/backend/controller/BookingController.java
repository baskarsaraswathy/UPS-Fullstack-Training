package com.rentalplatform.backend.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.service.BookingService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/bookings")
@RequiredArgsConstructor

public class BookingController {
    private final BookingService bookingService;
    @PostMapping
    public Booking createBooking(@RequestBody Booking booking) {
        return bookingService.createBooking(booking);
    }

    @GetMapping("/{bookingId}")
    public Booking getById(@PathVariable Long bookingId) {
        return bookingService.getById(bookingId);
    }

    @GetMapping("/renter/{renterId}")
    public List<Booking> getByRenter(@PathVariable UUID renterId) {
        return bookingService.getByRenter(renterId);
    }

    @GetMapping("/lender/{lenderId}")
    public List<Booking> getByLender(@PathVariable UUID lenderId) {
        return bookingService.getByLender(lenderId);
    }

    @PutMapping("/{bookingId}/approve")
    public Booking approveBooking(@PathVariable Long bookingId) {
        return bookingService.updateStatus(bookingId, "APPROVED", null);
    }

    @PutMapping("/{bookingId}/status")
    public Booking updateStatus(
            @PathVariable Long bookingId,
            @RequestParam String status,
            @RequestParam(required = false) String rejectionReason) {
        return bookingService.updateStatus(bookingId, status, rejectionReason);
    }

    @PutMapping("/{bookingId}/complete-return")
    public Booking completeReturn(
            @PathVariable Long bookingId,
            @RequestParam(defaultValue = "true") boolean relist) {
        return bookingService.completeReturn(bookingId, relist);
    }

    @GetMapping("/customer-history")
    public java.util.Map<String, Object> getCustomerHistory(
            @RequestParam UUID lenderId,
            @RequestParam UUID renterId) {
        return bookingService.getCustomerHistory(lenderId, renterId);
    }

    @GetMapping("/analytics/{userId}")
    public java.util.Map<String, Object> getDashboardAnalytics(@PathVariable UUID userId) {
        return bookingService.getDashboardStats(userId);
    }
}
