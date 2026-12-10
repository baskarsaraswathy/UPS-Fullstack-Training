package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ItemRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class DamageReportService {

    public static final Set<String> OPEN_CLAIM_STATUSES = Set.of("PENDING", "UNDER_REVIEW");
    private static final Set<String> CLAIMABLE_BOOKING_STATUSES =
            Set.of("RETURNED", "RETURN_INITIATED", "IN_USE", "ACTIVE", "PICKED_UP");

    private final DamageReportRepository repo;

    @Autowired(required = false)
    private BookingRepository bookingRepository;

    @Autowired(required = false)
    private ItemRepository itemRepository;

    @Autowired(required = false)
    private TrustScoreService trustScoreService;

    @Autowired(required = false)
    private PayoutService payoutService;

    @Autowired(required = false)
    private NotificationService notificationService;

    public List<DamageReport> getAll() {
        return repo.findAll();
    }

    public List<DamageReport> getByBooking(Long bookingId) {
        return repo.findByBookingId(bookingId);
    }

    public DamageReport get(Long id) {
        return repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Damage report not found"));
    }

    public DamageReport create(DamageReport report) {
        return create(report, null);
    }

    @Transactional
    public DamageReport create(DamageReport report, UUID callerId) {
        if (report.getBookingId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "bookingId is required");
        }

        Booking booking = bookingRepository != null
                ? bookingRepository.findById(report.getBookingId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"))
                : null;

        if (booking != null) {
            if (callerId != null && !callerId.equals(booking.getLenderId())) {
                throw new ResponseStatusException(
                        HttpStatus.FORBIDDEN,
                        "Only the booking's lender may create a damage claim.");
            }
            String bStatus = booking.getStatus() != null ? booking.getStatus().toUpperCase() : "";
            if ("COMPLETED".equals(bStatus) || "REJECTED".equals(bStatus) || "CANCELLED".equals(bStatus)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Cannot submit a damage claim on a " + bStatus.toLowerCase() + " booking.");
            }
            if (!CLAIMABLE_BOOKING_STATUSES.contains(bStatus) && !"DAMAGE_CLAIMED".equals(bStatus)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Damage claims can only be submitted after handover or return.");
            }
            if (Boolean.TRUE.equals(booking.getHasClaim()) || "DAMAGE_CLAIMED".equals(bStatus)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "A damage claim already exists for this booking.");
            }
        }

        List<DamageReport> existing = repo.findByBookingId(report.getBookingId());
        boolean hasActiveExisting = existing != null && existing.stream()
                .anyMatch(d -> d.getStatus() != null
                        && !"AI_DRAFTED".equalsIgnoreCase(d.getStatus())
                        && !"WITHDRAWN".equalsIgnoreCase(d.getStatus()));
        if (hasActiveExisting) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "A damage claim already exists for this booking.");
        }

        BigDecimal claimed = report.getClaimedAmount() != null && report.getClaimedAmount().compareTo(BigDecimal.ZERO) > 0
                ? report.getClaimedAmount()
                : (report.getDamageCost() != null ? report.getDamageCost() : BigDecimal.ZERO);

        report.setStatus("PENDING");
        report.setClaimedAmount(claimed);
        report.setDamageCost(claimed);
        if ((report.getEvidencePhotos() == null || report.getEvidencePhotos().isEmpty())
                && report.getImageUrl() != null && !report.getImageUrl().isBlank()) {
            report.setEvidencePhotos(List.of(report.getImageUrl().trim()));
        }

        DamageReport saved = repo.save(report);

        if (booking != null) {
            BigDecimal baseDeposit = booking.getSecurityDeposit() != null
                    ? booking.getSecurityDeposit().max(BigDecimal.ZERO)
                    : BigDecimal.ZERO;
            if (baseDeposit.compareTo(BigDecimal.ZERO) == 0 && itemRepository != null && booking.getItemId() != null) {
                baseDeposit = itemRepository.findById(booking.getItemId())
                        .map(item -> item.getSecurityDeposit() != null ? item.getSecurityDeposit().max(BigDecimal.ZERO) : BigDecimal.ZERO)
                        .orElse(BigDecimal.ZERO);
            }
            BigDecimal overtimeDeducted = booking.getOvertimeFee() != null
                    ? booking.getOvertimeFee().max(BigDecimal.ZERO).min(baseDeposit)
                    : BigDecimal.ZERO;
            BigDecimal heldAmount = baseDeposit.subtract(overtimeDeducted).max(BigDecimal.ZERO);

            booking.setHasClaim(true);
            booking.setStatus("DAMAGE_CLAIMED");
            booking.setDepositStatus("ON_HOLD");
            booking.setHeldDepositAmount(heldAmount);
            booking.setDeductedAmount(overtimeDeducted);
            booking.setRefundedAmount(BigDecimal.ZERO);
            bookingRepository.save(booking);

            if (itemRepository != null && booking.getItemId() != null) {
                itemRepository.findById(booking.getItemId()).ifPresent(item -> {
                    item.setAvailability(false);
                    itemRepository.save(item);
                });
            }

            if (notificationService != null && booking.getRenterId() != null) {
                notificationService.create(
                        booking.getRenterId(),
                        "DAMAGE_CLAIM_OPENED",
                        "Damage Claim Opened — Deposit On Hold",
                        "The owner opened a damage claim on booking #" + booking.getBookingId()
                                + " (claimed ₹" + claimed + "). Held deposit of ₹" + heldAmount
                                + " is on hold pending admin resolution.",
                        booking.getBookingId());
            }
        }

        refreshRenterTrustScore(saved.getBookingId());
        return saved;
    }

    @Transactional
    public DamageReport addEvidence(Long damageId, UUID callerId, List<String> photoUrls, String note) {
        DamageReport report = get(damageId);
        if (!OPEN_CLAIM_STATUSES.contains(String.valueOf(report.getStatus()).toUpperCase())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Cannot add evidence to a closed claim.");
        }
        Booking booking = bookingRepository != null
                ? bookingRepository.findById(report.getBookingId()).orElse(null)
                : null;
        if (booking != null && callerId != null && !callerId.equals(booking.getLenderId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the lender can add claim evidence.");
        }

        List<String> merged = new ArrayList<>(report.getEvidencePhotos() != null ? report.getEvidencePhotos() : List.of());
        if (photoUrls != null) {
            for (String url : photoUrls) {
                if (url != null && !url.isBlank() && !merged.contains(url.trim())) {
                    merged.add(url.trim());
                }
            }
        }
        report.setEvidencePhotos(merged);
        if (report.getImageUrl() == null && !merged.isEmpty()) {
            report.setImageUrl(merged.get(0));
        }
        if (note != null && !note.isBlank()) {
            report.setDamageDescription(report.getDamageDescription() + "\n[Additional Evidence]: " + note.trim());
        }
        return repo.save(report);
    }

    @Transactional
    public DamageReport withdrawClaim(Long damageId, UUID callerId) {
        DamageReport report = get(damageId);
        if (!"PENDING".equalsIgnoreCase(report.getStatus())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Claims can only be withdrawn while in PENDING status.");
        }

        Booking booking = bookingRepository != null
                ? bookingRepository.findById(report.getBookingId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"))
                : null;

        if (booking != null && callerId != null && !callerId.equals(booking.getLenderId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the lender may withdraw this claim.");
        }

        report.setStatus("WITHDRAWN");
        report.setApprovedAmount(BigDecimal.ZERO);
        report.setResolvedAt(OffsetDateTime.now());
        DamageReport saved = repo.save(report);

        if (booking != null) {
            BigDecimal deposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit().max(BigDecimal.ZERO) : BigDecimal.ZERO;
            BigDecimal overtimeFee = booking.getOvertimeFee() != null ? booking.getOvertimeFee().max(BigDecimal.ZERO) : BigDecimal.ZERO;
            BigDecimal overtimeDeducted = overtimeFee.min(deposit);
            BigDecimal refundable = deposit.subtract(overtimeDeducted).max(BigDecimal.ZERO);

            booking.setHasClaim(false);
            booking.setHeldDepositAmount(BigDecimal.ZERO);
            booking.setStatus("COMPLETED");
            if (overtimeDeducted.compareTo(BigDecimal.ZERO) == 0) {
                booking.setDepositStatus("REFUNDED");
            } else if (deposit.compareTo(BigDecimal.ZERO) > 0 && overtimeDeducted.compareTo(deposit) >= 0) {
                booking.setDepositStatus("FORWARDED_TO_LENDER");
            } else {
                booking.setDepositStatus("PARTIALLY_DEDUCTED");
            }
            booking.setDeductedAmount(overtimeDeducted);
            booking.setRefundedAmount(refundable);
            bookingRepository.save(booking);

            if (payoutService != null) {
                payoutService.createCleanReturnPayouts(booking);
            }
            if (notificationService != null && booking.getRenterId() != null) {
                notificationService.create(
                        booking.getRenterId(),
                        "CLAIM_WITHDRAWN",
                        "Damage Claim Withdrawn — Deposit Released",
                        "The owner withdrew the damage claim for booking #" + booking.getBookingId()
                                + ". Your refundable deposit of ₹" + refundable + " has been released directly.",
                        booking.getBookingId());
            }
        }
        return saved;
    }

    @Transactional
    public DamageReport submitBorrowerResponse(
            Long damageId,
            UUID callerId,
            String responseText,
            List<String> photos) {
        DamageReport report = get(damageId);
        if (!OPEN_CLAIM_STATUSES.contains(String.valueOf(report.getStatus()).toUpperCase())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This claim is already resolved.");
        }
        if (responseText == null || responseText.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Response text is required.");
        }

        Booking booking = bookingRepository != null
                ? bookingRepository.findById(report.getBookingId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"))
                : null;

        if (booking != null && callerId != null && !callerId.equals(booking.getRenterId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the borrower may respond to this claim.");
        }

        report.setBorrowerResponse(responseText.trim());
        report.setBorrowerPhotos(photos != null ? photos : List.of());
        report.setBorrowerRespondedAt(OffsetDateTime.now());
        if ("PENDING".equalsIgnoreCase(report.getStatus())) {
            report.setStatus("UNDER_REVIEW");
        }
        DamageReport saved = repo.save(report);

        if (booking != null && notificationService != null && booking.getLenderId() != null) {
            notificationService.create(
                    booking.getLenderId(),
                    "CLAIM_RESPONSE_RECEIVED",
                    "Borrower Responded to Claim",
                    "The borrower submitted a response for booking #" + booking.getBookingId()
                            + ". An admin will review both sides.",
                    booking.getBookingId());
        }
        return saved;
    }

    public DamageReport updateStatus(Long id, String status) {
        DamageReport report = get(id);
        report.setStatus(status);
        DamageReport saved = repo.save(report);
        refreshRenterTrustScore(saved.getBookingId());
        return saved;
    }

    public void delete(Long id) {
        repo.deleteById(id);
    }

    private void refreshRenterTrustScore(Long bookingId) {
        if (bookingId == null || bookingRepository == null || trustScoreService == null) {
            return;
        }
        bookingRepository.findById(bookingId)
                .ifPresent(booking -> trustScoreService.recalculateAndSave(booking.getRenterId()));
    }
}
