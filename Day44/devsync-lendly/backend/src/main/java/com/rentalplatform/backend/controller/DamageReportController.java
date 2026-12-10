package com.rentalplatform.backend.controller;

import java.math.BigDecimal;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.service.DamageReportService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/damage-reports")
@RequiredArgsConstructor
public class DamageReportController {

    private final DamageReportService service;

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public DamageReport create(@RequestBody DamageReport report, @AuthenticationPrincipal Jwt jwt) {
        UUID callerId = extractUserId(jwt);
        return service.create(report, callerId);
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public DamageReport createMultipart(
            @RequestParam Long bookingId,
            @RequestParam String damageDescription,
            @RequestParam(required = false, defaultValue = "0") BigDecimal damageCost,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String imageUrl,
            @RequestParam(value = "files", required = false) List<MultipartFile> files,
            @AuthenticationPrincipal Jwt jwt) throws Exception {
        DamageReport report = new DamageReport();
        report.setBookingId(bookingId);
        report.setDamageDescription(damageDescription);
        report.setDamageCost(damageCost != null ? damageCost : BigDecimal.ZERO);
        report.setClaimedAmount(damageCost != null ? damageCost : BigDecimal.ZERO);
        if (status != null && !status.isBlank()) {
            report.setStatus(status);
        }

        if (imageUrl != null && !imageUrl.isBlank()) {
            report.setImageUrl(imageUrl.trim());
        } else if (files != null && !files.isEmpty()) {
            MultipartFile primary = files.get(0);
            if (!primary.isEmpty()) {
                String contentType = (primary.getContentType() != null && primary.getContentType().startsWith("image/"))
                        ? primary.getContentType()
                        : "image/jpeg";
                String encoded = Base64.getEncoder().encodeToString(primary.getBytes());
                report.setImageUrl("data:" + contentType + ";base64," + encoded);
            }
        }

        return service.create(report, extractUserId(jwt));
    }

    @PostMapping("/{id}/evidence")
    public DamageReport addEvidence(
            @PathVariable Long id,
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal Jwt jwt) {
        @SuppressWarnings("unchecked")
        List<String> photos = body.get("photos") instanceof List<?> list
                ? list.stream().map(String::valueOf).toList()
                : List.of();
        String note = body.get("note") != null ? String.valueOf(body.get("note")) : null;
        return service.addEvidence(id, extractUserId(jwt), photos, note);
    }

    @PutMapping("/{id}/withdraw")
    public DamageReport withdrawClaim(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt) {
        return service.withdrawClaim(id, extractUserId(jwt));
    }

    @PostMapping(value = "/{id}/borrower-response", consumes = MediaType.APPLICATION_JSON_VALUE)
    public DamageReport submitBorrowerResponse(
            @PathVariable Long id,
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal Jwt jwt) {
        String responseText = firstNonBlank(body, "response", "borrowerResponse", "responseText");
        List<String> photos = firstStringList(body, "photos", "borrowerPhotos");
        return service.submitBorrowerResponse(id, extractUserId(jwt), responseText, photos);
    }

    @PostMapping(value = "/{id}/borrower-response", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public DamageReport submitBorrowerResponseMultipart(
            @PathVariable Long id,
            @RequestParam(value = "response", required = false) String response,
            @RequestParam(value = "borrowerResponse", required = false) String borrowerResponse,
            @RequestParam(value = "responseText", required = false) String responseText,
            @RequestParam(value = "photos", required = false) List<String> photos,
            @RequestParam(value = "borrowerPhotos", required = false) List<String> borrowerPhotos,
            @RequestParam(value = "files", required = false) List<MultipartFile> files,
            @AuthenticationPrincipal Jwt jwt) throws Exception {
        String resolvedText = firstNonBlankString(response, borrowerResponse, responseText);
        List<String> resolvedPhotos = new java.util.ArrayList<>();
        if (photos != null) resolvedPhotos.addAll(photos);
        if (borrowerPhotos != null) resolvedPhotos.addAll(borrowerPhotos);
        if (files != null) {
            for (MultipartFile file : files) {
                if (file != null && !file.isEmpty()) {
                    String contentType = (file.getContentType() != null && file.getContentType().startsWith("image/"))
                            ? file.getContentType()
                            : "image/jpeg";
                    String encoded = Base64.getEncoder().encodeToString(file.getBytes());
                    resolvedPhotos.add("data:" + contentType + ";base64," + encoded);
                }
            }
        }
        return service.submitBorrowerResponse(id, extractUserId(jwt), resolvedText, resolvedPhotos);
    }

    private static String firstNonBlank(Map<String, Object> body, String... keys) {
        if (body == null) return "";
        for (String key : keys) {
            Object val = body.get(key);
            if (val != null && !String.valueOf(val).isBlank()) {
                return String.valueOf(val).trim();
            }
        }
        return "";
    }

    private static String firstNonBlankString(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) {
                return v.trim();
            }
        }
        return "";
    }

    private static List<String> firstStringList(Map<String, Object> body, String... keys) {
        if (body == null) return List.of();
        for (String key : keys) {
            Object val = body.get(key);
            if (val instanceof List<?> list && !list.isEmpty()) {
                return list.stream().filter(java.util.Objects::nonNull).map(String::valueOf).toList();
            }
        }
        return List.of();
    }

    private UUID extractUserId(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) return null;
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    @GetMapping
    public List<DamageReport> getAll() {
        return service.getAll();
    }

    @GetMapping("/{id}")
    public DamageReport get(@PathVariable Long id) {
        return service.get(id);
    }

    @GetMapping("/booking/{bookingId}")
    public List<DamageReport> getByBooking(@PathVariable Long bookingId) {
        return service.getByBooking(bookingId);
    }

    @PutMapping("/{id}/status")
    public DamageReport updateStatus(
            @PathVariable Long id,
            @RequestParam String status) {
        return service.updateStatus(id, status);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        service.delete(id);
    }
}
