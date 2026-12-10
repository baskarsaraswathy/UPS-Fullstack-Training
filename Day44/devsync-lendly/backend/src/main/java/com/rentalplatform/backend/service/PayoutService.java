package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.entity.Payout;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.PaymentRepository;
import com.rentalplatform.backend.repository.PayoutRepository;

@Service
public class PayoutService {

    private static final Set<String> ACTIVE_CLAIM_STATUSES = Set.of("PENDING", "UNDER_REVIEW", "OPEN", "DISPUTED");

    private final PayoutRepository payoutRepository;
    private final PaymentRepository paymentRepository;

    @Autowired(required = false)
    private DamageReportRepository damageReportRepository;

    @Autowired(required = false)
    private NotificationService notificationService;

    public PayoutService(PayoutRepository payoutRepository, PaymentRepository paymentRepository) {
        this.payoutRepository = payoutRepository;
        this.paymentRepository = paymentRepository;
    }

    public List<Payout> getPendingPayouts() {
        return payoutRepository.findByStatusOrderByDueDateAsc("PENDING");
    }

    public List<Payout> getAllPayouts() {
        return payoutRepository.findAll();
    }

    public List<Payout> getByBooking(Long bookingId) {
        return payoutRepository.findByBookingId(bookingId);
    }

    @Transactional
    public Payout createPendingPayout(
            Long bookingId,
            UUID recipientId,
            String type,
            BigDecimal amount,
            String note) {
        if (bookingId == null || recipientId == null || type == null || amount == null) {
            return null;
        }
        if (amount.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        Optional<Payout> existing = payoutRepository.findByBookingIdAndType(bookingId, type);
        if (existing.isPresent()) {
            return existing.get();
        }
        Payout payout = new Payout();
        payout.setBookingId(bookingId);
        payout.setRecipientId(recipientId);
        payout.setType(type);
        payout.setAmount(amount);
        payout.setStatus("PENDING");
        payout.setDueDate(Instant.now().plus(2, ChronoUnit.DAYS));
        payout.setNote(note);
        return payoutRepository.save(payout);
    }

    public boolean hasActiveDamageClaim(Booking booking) {
        if (booking == null) {
            return false;
        }
        if (Boolean.TRUE.equals(booking.getHasClaim())
                || "DAMAGE_CLAIMED".equalsIgnoreCase(booking.getStatus())
                || "ON_HOLD".equalsIgnoreCase(booking.getDepositStatus())
                || "HELD_FOR_CLAIM".equalsIgnoreCase(booking.getDepositStatus())) {
            return true;
        }
        if (damageReportRepository != null && booking.getBookingId() != null) {
            List<DamageReport> reports = damageReportRepository.findByBookingId(booking.getBookingId());
            if (reports != null) {
                return reports.stream().anyMatch(r -> r.getStatus() != null
                        && ACTIVE_CLAIM_STATUSES.contains(r.getStatus().toUpperCase()));
            }
        }
        return false;
    }

    /**
     * Initiates a borrower deposit refund payout directly without requiring a manual pre-refund admin approval.
     */
    @Transactional
    public Payout initiateDirectDepositRefund(
            Booking booking,
            BigDecimal refundableDeposit,
            String note,
            boolean recordPaymentMirror) {
        if (booking == null || booking.getBookingId() == null || booking.getRenterId() == null
                || refundableDeposit == null || refundableDeposit.compareTo(BigDecimal.ZERO) <= 0) {
            return null;
        }
        if (hasActiveDamageClaim(booking)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Cannot release security deposit while an active damage claim exists.");
        }

        Optional<Payout> existing = payoutRepository.findByBookingIdAndType(
                booking.getBookingId(), "BORROWER_DEPOSIT_REFUND");
        Payout payout = existing.orElseGet(Payout::new);
        if (payout.getPayoutId() == null || "PENDING".equalsIgnoreCase(payout.getStatus())) {
            payout.setBookingId(booking.getBookingId());
            payout.setRecipientId(booking.getRenterId());
            payout.setType("BORROWER_DEPOSIT_REFUND");
            payout.setAmount(refundableDeposit);
            payout.setStatus("SENT");
            payout.setReferenceNo("AUTO-RFD-" + booking.getBookingId());
            payout.setDueDate(Instant.now());
            payout.setSentAt(Instant.now());
            payout.setNote(note);
            payout = payoutRepository.save(payout);
        }

        booking.setHeldDepositAmount(BigDecimal.ZERO);

        if (recordPaymentMirror && paymentRepository != null) {
            String autoTxnId = "AUTO-RFD-" + booking.getBookingId();
            boolean alreadyMirrored = paymentRepository.findByBookingId(booking.getBookingId()).stream()
                    .anyMatch(p -> "REFUND".equalsIgnoreCase(p.getPaymentType())
                            && "COMPLETED".equalsIgnoreCase(p.getPaymentStatus()));
            if (!alreadyMirrored) {
                Payment refundPayment = new Payment();
                refundPayment.setBookingId(booking.getBookingId());
                refundPayment.setAmount(refundableDeposit);
                refundPayment.setPaymentType("REFUND");
                refundPayment.setPaymentMethod("DIRECT_DEPOSIT_REFUND");
                refundPayment.setTransactionId(autoTxnId);
                refundPayment.setPaymentStatus("COMPLETED");
                paymentRepository.save(refundPayment);
            }
        }

        if (notificationService != null) {
            notificationService.create(
                    booking.getRenterId(),
                    "DEPOSIT_REFUND",
                    "Deposit Refund Initiated",
                    "Your security deposit refund of ₹" + refundableDeposit + " for booking #"
                            + booking.getBookingId() + " was initiated directly (Ref: AUTO-RFD-"
                            + booking.getBookingId() + ").",
                    booking.getBookingId());
        }

        return payout;
    }

    @Transactional
    public void createCleanReturnPayouts(Booking booking) {
        if (booking == null || booking.getBookingId() == null) return;
        if (hasActiveDamageClaim(booking)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Cannot release deposit on return while an active damage claim exists.");
        }
        BigDecimal rent = booking.getPrice() != null ? booking.getPrice() : BigDecimal.ZERO;
        BigDecimal deposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit() : BigDecimal.ZERO;
        BigDecimal overtimeFee = booking.getOvertimeFee() != null ? booking.getOvertimeFee().max(BigDecimal.ZERO) : BigDecimal.ZERO;
        BigDecimal overtimeDeducted = overtimeFee.min(deposit);
        BigDecimal refundableDeposit = deposit.subtract(overtimeDeducted).max(BigDecimal.ZERO);

        BigDecimal lenderAmount = rent.add(overtimeDeducted);
        if (lenderAmount.compareTo(BigDecimal.ZERO) > 0 && booking.getLenderId() != null) {
            String desc = overtimeDeducted.compareTo(BigDecimal.ZERO) > 0
                    ? "Rental payout + ₹" + overtimeDeducted + " overtime fee for booking #" + booking.getBookingId()
                    : "Rental payout for booking #" + booking.getBookingId();
            createPendingPayout(
                    booking.getBookingId(),
                    booking.getLenderId(),
                    "LENDER_RENT",
                    lenderAmount,
                    desc);
        }
        if (refundableDeposit.compareTo(BigDecimal.ZERO) > 0 && booking.getRenterId() != null) {
            String refundDesc = overtimeDeducted.compareTo(BigDecimal.ZERO) > 0
                    ? "Direct deposit refund after ₹" + overtimeDeducted + " overtime fee deduction for booking #" + booking.getBookingId()
                    : "Direct deposit refund on clean return for booking #" + booking.getBookingId();
            initiateDirectDepositRefund(booking, refundableDeposit, refundDesc, true);
        } else {
            booking.setHeldDepositAmount(BigDecimal.ZERO);
        }
    }

    @Transactional
    public void createClaimResolvedPayouts(Booking booking, BigDecimal approvedAmount) {
        if (booking == null || booking.getBookingId() == null) return;
        BigDecimal rent = booking.getPrice() != null ? booking.getPrice() : BigDecimal.ZERO;
        BigDecimal deposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit() : BigDecimal.ZERO;
        BigDecimal approved = approvedAmount != null ? approvedAmount : BigDecimal.ZERO;
        if (approved.compareTo(deposit) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Approved damage amount cannot exceed security deposit (₹" + deposit + ").");
        }
        BigDecimal overtimeFee = booking.getOvertimeFee() != null ? booking.getOvertimeFee().max(BigDecimal.ZERO) : BigDecimal.ZERO;
        BigDecimal overtimeDeducted = overtimeFee.min(deposit);
        BigDecimal remainingDepositAfterOvertime = deposit.subtract(overtimeDeducted).max(BigDecimal.ZERO);
        BigDecimal damageDeduction = approved.max(BigDecimal.ZERO).min(remainingDepositAfterOvertime);
        BigDecimal totalDeduction = overtimeDeducted.add(damageDeduction).min(deposit);
        BigDecimal refund = deposit.subtract(totalDeduction).max(BigDecimal.ZERO);

        BigDecimal lenderRentAmount = rent.add(overtimeDeducted);
        if (lenderRentAmount.compareTo(BigDecimal.ZERO) > 0 && booking.getLenderId() != null) {
            String rentDesc = overtimeDeducted.compareTo(BigDecimal.ZERO) > 0
                    ? "Rental payout + ₹" + overtimeDeducted + " overtime fee for booking #" + booking.getBookingId()
                    : "Rental payout for booking #" + booking.getBookingId();
            createPendingPayout(
                    booking.getBookingId(),
                    booking.getLenderId(),
                    "LENDER_RENT",
                    lenderRentAmount,
                    rentDesc);
        }
        if (damageDeduction.compareTo(BigDecimal.ZERO) > 0 && booking.getLenderId() != null) {
            createPendingPayout(
                    booking.getBookingId(),
                    booking.getLenderId(),
                    "LENDER_DAMAGE",
                    damageDeduction,
                    "Approved damage compensation for booking #" + booking.getBookingId());
        }
        booking.setHasClaim(false);
        booking.setHeldDepositAmount(BigDecimal.ZERO);
        booking.setDeductedAmount(totalDeduction);
        booking.setRefundedAmount(refund);
        if (totalDeduction.compareTo(BigDecimal.ZERO) == 0) {
            booking.setDepositStatus("REFUNDED");
        } else if (deposit.compareTo(BigDecimal.ZERO) > 0 && totalDeduction.compareTo(deposit) >= 0) {
            booking.setDepositStatus("FORWARDED_TO_LENDER");
        } else {
            booking.setDepositStatus("PARTIALLY_DEDUCTED");
        }

        if (refund.compareTo(BigDecimal.ZERO) > 0 && booking.getRenterId() != null) {
            String refundDesc = damageDeduction.compareTo(BigDecimal.ZERO) == 0
                    ? "Full held deposit refund after claim rejection for booking #" + booking.getBookingId()
                    : "Remaining held deposit refund after claim resolution for booking #" + booking.getBookingId();
            initiateDirectDepositRefund(booking, refund, refundDesc, false);
        }
    }

    @Transactional
    public Payout markPayoutSent(Long payoutId, UUID adminId, String referenceNo, String note) {
        if (referenceNo == null || referenceNo.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "A payment reference number (UPI/bank ref) is required.");
        }
        Payout payout = payoutRepository.findById(payoutId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payout not found"));

        if ("SENT".equalsIgnoreCase(payout.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This payout has already been marked as sent.");
        }

        payout.setStatus("SENT");
        payout.setReferenceNo(referenceNo.trim());
        payout.setSentAt(Instant.now());
        payout.setSentBy(adminId);
        if (note != null && !note.isBlank()) {
            payout.setNote(note.trim());
        }
        Payout saved = payoutRepository.save(payout);

        // Mirror into payments table for consistent transaction history
        Payment payment = new Payment();
        payment.setBookingId(saved.getBookingId());
        payment.setAmount(saved.getAmount());
        payment.setPaymentType("LENDER_DAMAGE".equalsIgnoreCase(saved.getType()) ? "DAMAGE" : "REFUND");
        payment.setPaymentMethod("MANUAL_PAYOUT");
        payment.setTransactionId("PO-" + saved.getPayoutId() + "-" + saved.getReferenceNo());
        payment.setPaymentStatus("COMPLETED");
        paymentRepository.save(payment);

        if (notificationService != null && saved.getRecipientId() != null) {
            String label = "BORROWER_DEPOSIT_REFUND".equalsIgnoreCase(saved.getType())
                    ? "Deposit refund"
                    : "LENDER_DAMAGE".equalsIgnoreCase(saved.getType())
                            ? "Damage compensation payout"
                            : "Rental payout";
            notificationService.create(
                    saved.getRecipientId(),
                    "PAYOUT_SENT",
                    label + " Sent",
                    label + " of ₹" + saved.getAmount() + " for booking #" + saved.getBookingId()
                            + " has been sent (Ref: " + saved.getReferenceNo() + ").",
                    saved.getBookingId());
        }

        return saved;
    }
}
