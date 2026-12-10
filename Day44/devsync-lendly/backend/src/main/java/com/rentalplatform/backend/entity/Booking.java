package com.rentalplatform.backend.entity;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "bookings")
@Data
@NoArgsConstructor
public class Booking {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "booking_id")
    private Long bookingId;

    @Column(name = "item_id")
    private Long itemId;

    @Column(name = "renter_id")
    private UUID renterId;

    @Column(name = "lender_id")
    private UUID lenderId;

    @Column(name = "start_time")
    private Instant startTime;

    @Column(name = "end_time")
    private Instant endTime;

    @Column(name = "price")
    private BigDecimal price;

    @Column(name = "security_deposit")
    private BigDecimal securityDeposit;

    @Column(name = "status")
    private String status;

    @Column(name = "created_at", insertable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "delivery_method")
    private String deliveryMethod;

    @Column(name = "delivery_partner")
    private String deliveryPartner;

    @Column(name = "rejection_reason")
    private String rejectionReason;

    @Column(name = "pickup_qr_token")
    private String pickupQrToken;

    @Column(name = "pickup_time")
    private Instant pickupTime;

    @Column(name = "pickup_photos", columnDefinition = "text[]")
    private List<String> pickupPhotos;

    @Column(name = "returned_at")
    private Instant returnedAt;

    @Column(name = "overtime_minutes")
    private Integer overtimeMinutes = 0;

    @Column(name = "overtime_fee")
    private BigDecimal overtimeFee = BigDecimal.ZERO;

    @Column(name = "overtime_balance_due")
    private BigDecimal overtimeBalanceDue = BigDecimal.ZERO;

    @Column(name = "has_claim")
    private Boolean hasClaim = false;

    @Column(name = "deposit_status")
    private String depositStatus = "HELD";

    @Column(name = "held_deposit_amount")
    private BigDecimal heldDepositAmount = BigDecimal.ZERO;

    @Column(name = "deducted_amount")
    private BigDecimal deductedAmount = BigDecimal.ZERO;

    @Column(name = "refunded_amount")
    private BigDecimal refundedAmount = BigDecimal.ZERO;

    @Transient
    private String claimStatus;

    @Transient
    private Boolean lenderReviewed;

    @Transient
    private Boolean renterReviewed;

    @Transient
    private Review lenderReview;

    @Transient
    private Review renterReview;

    @Transient
    private DamageReport damageReport;

    @Transient
    private List<Payout> payouts;

    @Transient
    private String renterName;

    @Transient
    private String renterPhone;

    @Transient
    private String renterLocation;

    @Transient
    private Integer renterTrustScore;

    @Transient
    private String lenderName;
}