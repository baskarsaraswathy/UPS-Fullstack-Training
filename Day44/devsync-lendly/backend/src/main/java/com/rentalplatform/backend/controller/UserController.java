package com.rentalplatform.backend.controller;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.service.BookingService;
import com.rentalplatform.backend.service.UserService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {
    private final UserService userService;

    @Autowired(required = false)
    private BookingService bookingService;

    @GetMapping("/{id}")
    public User getUser(@PathVariable UUID id) {
        return userService.getUser(id);
    }

    @GetMapping("/{id}/trust-score")
    public Map<String, Object> getTrustScore(@PathVariable UUID id) {
        return userService.getTrustScore(id);
    }

    @GetMapping("/{id}/dashboard-stats")
    public Map<String, Object> getDashboardStats(@PathVariable UUID id) {
        if (bookingService == null) {
            return Map.of();
        }
        return bookingService.getDashboardStats(id);
    }

    @PutMapping("/{id}")
    public User updateUser(@PathVariable UUID id, @RequestBody User updatedUser) {
        return userService.updateUser(id, updatedUser);
    }
}
