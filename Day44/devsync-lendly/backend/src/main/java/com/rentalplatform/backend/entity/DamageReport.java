package com.rentalplatform.backend.entity;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "damage_reports")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DamageReport {
    
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "damage_id")
    private Long damageId;
    
    @Column(name = "booking_id", nullable = false)
    private Long bookingId;

    @Column(name = "damage_description", nullable = false)
    private String damageDescription;

    @Column(name = "damage_cost", nullable = false)
    private BigDecimal damageCost;

    @Column(name = "image_url")
    private String imageUrl;

    @Column(name = "status", nullable = false)
    private String status;

    @Column(name = "reported_at", nullable = false, insertable = false, updatable = false)
    private OffsetDateTime reportedAt;

    @Column(name = "ai_detected")
    private Boolean aiDetected = false;

    @Column(name = "ai_confidence")
    private BigDecimal aiConfidence;

    @Column(name = "ai_analysis_summary")
    private String aiAnalysisSummary;

    @Column(name = "claimed_amount")
    private BigDecimal claimedAmount = BigDecimal.ZERO;

    @Column(name = "approved_amount")
    private BigDecimal approvedAmount;

    @Column(name = "resolution_note")
    private String resolutionNote;

    @Column(name = "resolved_by")
    private UUID resolvedBy;

    @Column(name = "resolved_at")
    private OffsetDateTime resolvedAt;

    @Column(name = "evidence_photos", columnDefinition = "text[]")
    private List<String> evidencePhotos;

    @Column(name = "borrower_response")
    private String borrowerResponse;

    @Column(name = "borrower_photos", columnDefinition = "text[]")
    private List<String> borrowerPhotos;

    @Column(name = "borrower_responded_at")
    private OffsetDateTime borrowerRespondedAt;
}