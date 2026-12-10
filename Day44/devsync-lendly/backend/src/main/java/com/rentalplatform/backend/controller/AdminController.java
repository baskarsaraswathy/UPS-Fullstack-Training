package com.rentalplatform.backend.controller;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Payout;
import com.rentalplatform.backend.service.AdminService;

@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final AdminService adminService;

    public AdminController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping("/me")
    public Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
        return Map.of(
                "userId", jwt != null ? jwt.getSubject() : "",
                "role", "ADMIN"
        );
    }

    @GetMapping("/claims")
    public List<Map<String, Object>> listClaims(@RequestParam(required = false) String status) {
        return adminService.listClaims(status);
    }

    @GetMapping("/claims/{id}")
    public Map<String, Object> getClaimDetail(@PathVariable Long id) {
        return adminService.getClaimDetail(id);
    }

    @PostMapping("/claims/{id}/under-review")
    public DamageReport markUnderReview(
            @PathVariable Long id,
            @AuthenticationPrincipal Jwt jwt) {
        return adminService.markUnderReview(id, extractUserId(jwt));
    }

    @PostMapping("/claims/{id}/resolve")
    public Map<String, Object> resolveClaim(
            @PathVariable Long id,
            @RequestBody Map<String, Object> body,
            @AuthenticationPrincipal Jwt jwt) {
        String resolution = body.get("resolution") != null ? body.get("resolution").toString() : "";
        BigDecimal approvedAmount = null;
        if (body.get("approvedAmount") != null && !body.get("approvedAmount").toString().isBlank()) {
            approvedAmount = new BigDecimal(body.get("approvedAmount").toString());
        }
        String resolutionNote = body.get("resolutionNote") != null ? body.get("resolutionNote").toString() : null;
        boolean relistItem = Boolean.TRUE.equals(body.get("relistItem"));
        return adminService.resolveClaim(id, extractUserId(jwt), resolution, approvedAmount, resolutionNote, relistItem);
    }

    @GetMapping("/payouts")
    public List<Map<String, Object>> listPayouts(@RequestParam(required = false) String status) {
        return adminService.listPayouts(status);
    }

    @PostMapping("/payouts/{id}/mark-sent")
    public Payout markPayoutSent(
            @PathVariable Long id,
            @RequestBody(required = false) Map<String, Object> body,
            @AuthenticationPrincipal Jwt jwt) {
        String referenceNo = body != null && body.get("referenceNo") != null ? body.get("referenceNo").toString() : null;
        String note = body != null && body.get("note") != null ? body.get("note").toString() : null;
        return adminService.markPayoutSent(id, extractUserId(jwt), referenceNo, note);
    }

    @GetMapping("/reconciliation")
    public Map<String, Object> getReconciliation() {
        return adminService.getReconciliation();
    }

    private UUID extractUserId(Jwt jwt) {
        if (jwt == null || jwt.getSubject() == null) return null;
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
