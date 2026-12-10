package com.rentalplatform.backend.controller;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.service.AiInspectionService;
import com.rentalplatform.backend.service.ReturnService;

import lombok.Data;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/returns")
@RequiredArgsConstructor
public class ReturnController {

    private final ReturnService service;
    private final AiInspectionService aiInspectionService;

    @PostMapping
    public Return create(@RequestBody Return rentalReturn) {
        return service.create(rentalReturn);
    }

    @GetMapping("/booking/{bookingId}")
    public Return getByBooking(@PathVariable Long bookingId) {
        return service.getByBooking(bookingId);
    }

    @PostMapping("/{id}/ai-inspect")
    public CompletableFuture<Map<String, Object>> aiInspect(
            @PathVariable Long id,
            @RequestBody(required = false) AiInspectRequest request) {
        List<String> returnPhotos = request != null ? request.getReturnPhotos() : null;
        return aiInspectionService.inspectReturnAsync(id, returnPhotos);
    }

    @Data
    public static class AiInspectRequest {
        private Long bookingId;
        private List<String> pickupPhotos;
        private List<String> returnPhotos;
    }
}