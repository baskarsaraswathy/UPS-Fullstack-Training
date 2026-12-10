package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.AdminAuditLog;
import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.entity.Payout;
import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.AdminAuditLogRepository;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.PaymentRepository;
import com.rentalplatform.backend.repository.PayoutRepository;
import com.rentalplatform.backend.repository.ReturnRepository;
import com.rentalplatform.backend.repository.UserRepository;

@Service
public class AdminService {

    private static final Set<String> OPEN_CLAIM_STATUSES = Set.of("PENDING", "UNDER_REVIEW", "DISPUTED");
    private static final Set<String> VALID_RESOLUTIONS = Set.of("APPROVED", "PARTIALLY_APPROVED", "REJECTED");

    private final DamageReportRepository damageReportRepository;
    private final BookingRepository bookingRepository;
    private final ItemRepository itemRepository;
    private final UserRepository userRepository;
    private final ReturnRepository returnRepository;
    private final PayoutRepository payoutRepository;
    private final PaymentRepository paymentRepository;
    private final AdminAuditLogRepository auditLogRepository;
    private final PayoutService payoutService;
    private final NotificationService notificationService;

    public AdminService(
            DamageReportRepository damageReportRepository,
            BookingRepository bookingRepository,
            ItemRepository itemRepository,
            UserRepository userRepository,
            ReturnRepository returnRepository,
            PayoutRepository payoutRepository,
            PaymentRepository paymentRepository,
            AdminAuditLogRepository auditLogRepository,
            PayoutService payoutService,
            NotificationService notificationService) {
        this.damageReportRepository = damageReportRepository;
        this.bookingRepository = bookingRepository;
        this.itemRepository = itemRepository;
        this.userRepository = userRepository;
        this.returnRepository = returnRepository;
        this.payoutRepository = payoutRepository;
        this.paymentRepository = paymentRepository;
        this.auditLogRepository = auditLogRepository;
        this.payoutService = payoutService;
        this.notificationService = notificationService;
    }

    public List<Map<String, Object>> listClaims(String statusFilter) {
        String filterUpper = statusFilter != null && !statusFilter.isBlank()
                ? statusFilter.trim().toUpperCase()
                : null;

        List<DamageReport> claims;
        if (filterUpper != null && !"ALL".equals(filterUpper)) {
            claims = damageReportRepository.findByStatusIgnoreCaseOrderByReportedAtDesc(filterUpper);
        } else {
            claims = damageReportRepository.findAllByOrderByReportedAtDesc();
        }
        if (claims == null || claims.isEmpty()) {
            return List.of();
        }

        // Batch-load bookings, items, users, and return records to avoid N+1 query storms
        Set<Long> bookingIds = new HashSet<>();
        for (DamageReport claim : claims) {
            if (claim.getBookingId() != null) {
                bookingIds.add(claim.getBookingId());
            }
        }

        Map<Long, Booking> bookingsById = new HashMap<>();
        if (!bookingIds.isEmpty()) {
            bookingRepository.findAllById(bookingIds).forEach(b -> {
                if (b != null && b.getBookingId() != null) {
                    bookingsById.put(b.getBookingId(), b);
                }
            });
        }

        Set<Long> itemIds = new HashSet<>();
        Set<UUID> userIds = new HashSet<>();
        for (Booking b : bookingsById.values()) {
            if (b.getItemId() != null) itemIds.add(b.getItemId());
            if (b.getLenderId() != null) userIds.add(b.getLenderId());
            if (b.getRenterId() != null) userIds.add(b.getRenterId());
        }

        Map<Long, Item> itemsById = new HashMap<>();
        if (!itemIds.isEmpty()) {
            itemRepository.findAllById(itemIds).forEach(it -> {
                if (it != null && it.getItemId() != null) {
                    itemsById.put(it.getItemId(), it);
                }
            });
        }

        Map<UUID, User> usersById = new HashMap<>();
        if (!userIds.isEmpty()) {
            userRepository.findAllById(userIds).forEach(u -> {
                if (u != null && u.getUserId() != null) {
                    usersById.put(u.getUserId(), u);
                }
            });
        }

        Map<Long, Return> returnsByBookingId = new HashMap<>();
        if (!bookingIds.isEmpty()) {
            returnRepository.findByBookingIdIn(bookingIds).forEach(ret -> {
                if (ret != null && ret.getBookingId() != null) {
                    returnsByBookingId.put(ret.getBookingId(), ret);
                }
            });
        }

        List<Map<String, Object>> result = new ArrayList<>(claims.size());
        for (DamageReport claim : claims) {
            Booking booking = claim.getBookingId() != null ? bookingsById.get(claim.getBookingId()) : null;
            Item item = booking != null && booking.getItemId() != null ? itemsById.get(booking.getItemId()) : null;
            User owner = booking != null && booking.getLenderId() != null ? usersById.get(booking.getLenderId()) : null;
            User borrower = booking != null && booking.getRenterId() != null ? usersById.get(booking.getRenterId()) : null;
            Return returnRecord = booking != null && booking.getBookingId() != null
                    ? returnsByBookingId.get(booking.getBookingId())
                    : null;

            BigDecimal deposit = resolveHeldDeposit(booking, item);

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("claim", claim);
            row.put("booking", booking);
            row.put("item", item);
            row.put("owner", owner);
            row.put("borrower", borrower);
            row.put("ownerName", owner != null ? owner.getName() : "Owner");
            row.put("borrowerName", borrower != null ? borrower.getName() : "Borrower");
            row.put("depositAmount", deposit);
            row.put("heldDepositAmount", deposit);
            row.put("returnRecord", returnRecord);
            result.add(row);
        }
        return result;
    }

    public Map<String, Object> getClaimDetail(Long damageId) {
        DamageReport claim = damageReportRepository.findById(damageId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Claim not found"));
        Booking booking = bookingRepository.findById(claim.getBookingId()).orElse(null);
        Item item = booking != null ? itemRepository.findById(booking.getItemId()).orElse(null) : null;
        User owner = booking != null && booking.getLenderId() != null
                ? userRepository.findById(booking.getLenderId()).orElse(null)
                : null;
        User borrower = booking != null && booking.getRenterId() != null
                ? userRepository.findById(booking.getRenterId()).orElse(null)
                : null;
        Return returnRecord = booking != null
                ? returnRepository.findByBookingId(booking.getBookingId()).orElse(null)
                : null;
        List<Payout> payouts = booking != null ? payoutRepository.findByBookingId(booking.getBookingId()) : List.of();
        List<AdminAuditLog> auditLogs = booking != null
                ? auditLogRepository.findByBookingIdOrderByCreatedAtDesc(booking.getBookingId())
                : List.of();

        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("claim", claim);
        detail.put("booking", booking);
        detail.put("item", item);
        detail.put("owner", owner);
        detail.put("borrower", borrower);
        BigDecimal deposit = resolveHeldDeposit(booking, item);
        detail.put("depositAmount", deposit);
        detail.put("heldDepositAmount", deposit);
        detail.put("returnRecord", returnRecord);
        detail.put("payouts", payouts);
        detail.put("auditLogs", auditLogs);
        return detail;
    }

    @Transactional
    public DamageReport markUnderReview(Long damageId, UUID adminId) {
        DamageReport claim = damageReportRepository.findById(damageId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Claim not found"));
        String current = claim.getStatus() != null ? claim.getStatus().toUpperCase() : "PENDING";
        if (!"PENDING".equals(current)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Only PENDING claims can be moved to UNDER_REVIEW");
        }
        claim.setStatus("UNDER_REVIEW");
        DamageReport saved = damageReportRepository.save(claim);
        writeAudit(adminId, "CLAIM_UNDER_REVIEW", claim.getBookingId(), "PENDING", "UNDER_REVIEW");
        return saved;
    }

    @Transactional
    public Map<String, Object> resolveClaim(
            Long damageId,
            UUID adminId,
            String resolution,
            BigDecimal approvedAmount,
            String resolutionNote,
            boolean relistItem) {
        DamageReport claim = damageReportRepository.findById(damageId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Claim not found"));

        String currentStatus = claim.getStatus() != null ? claim.getStatus().toUpperCase() : "PENDING";
        if (!OPEN_CLAIM_STATUSES.contains(currentStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Claim has already been finalized (" + currentStatus + ")");
        }

        String normalizedResolution = resolution != null ? resolution.trim().toUpperCase() : "";
        if (!VALID_RESOLUTIONS.contains(normalizedResolution)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Resolution must be APPROVED, PARTIALLY_APPROVED, or REJECTED");
        }

        Booking booking = bookingRepository.findById(claim.getBookingId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));
        Item item = itemRepository.findById(booking.getItemId()).orElse(null);
        BigDecimal totalDeposit = resolveDeposit(booking, item);
        BigDecimal refundableHeldDeposit = resolveHeldDeposit(booking, item);

        BigDecimal effectiveApproved;
        if ("REJECTED".equals(normalizedResolution)) {
            effectiveApproved = BigDecimal.ZERO;
        } else {
            if (approvedAmount == null || approvedAmount.compareTo(BigDecimal.ZERO) <= 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Approved amount must be greater than 0");
            }
            if (approvedAmount.compareTo(refundableHeldDeposit) > 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Approved amount (₹" + approvedAmount + ") cannot exceed held deposit (₹" + refundableHeldDeposit + ")");
            }
            effectiveApproved = approvedAmount;
        }

        claim.setStatus(normalizedResolution);
        claim.setApprovedAmount(effectiveApproved);
        claim.setResolutionNote(resolutionNote != null ? resolutionNote.trim() : null);
        claim.setResolvedBy(adminId);
        claim.setResolvedAt(OffsetDateTime.now());
        DamageReport savedClaim = damageReportRepository.save(claim);

        if (booking.getSecurityDeposit() == null && totalDeposit.compareTo(BigDecimal.ZERO) > 0) {
            booking.setSecurityDeposit(totalDeposit);
        }
        booking.setStatus("RETURNED");
        booking.setHasClaim(false);
        booking.setHeldDepositAmount(BigDecimal.ZERO);
        payoutService.createClaimResolvedPayouts(booking, effectiveApproved);
        Booking savedBooking = bookingRepository.save(booking);
        BigDecimal refunded = savedBooking.getRefundedAmount() != null
                ? savedBooking.getRefundedAmount()
                : refundableHeldDeposit.subtract(effectiveApproved).max(BigDecimal.ZERO);

        if (item != null && (relistItem || "REJECTED".equals(normalizedResolution))) {
            boolean otherOpenDispute = bookingRepository.findByItemId(item.getItemId()).stream()
                    .anyMatch(b -> !b.getBookingId().equals(savedBooking.getBookingId())
                            && "DAMAGE_CLAIMED".equalsIgnoreCase(b.getStatus()));
            if (!otherOpenDispute) {
                item.setAvailability(true);
                itemRepository.save(item);
            }
        }

        writeAudit(adminId, "CLAIM_RESOLVED", savedBooking.getBookingId(), currentStatus,
                "Resolution=" + normalizedResolution + ", approved=₹" + effectiveApproved
                        + ", refunded=₹" + refunded
                        + (resolutionNote != null ? ", note=" + resolutionNote : ""));

        String itemLabel = item != null ? item.getItemName() : "Item #" + booking.getItemId();
        if (booking.getRenterId() != null) {
            notificationService.create(
                    booking.getRenterId(),
                    "CLAIM_RESOLVED",
                    "Damage Claim Resolved",
                    "Your damage claim on " + itemLabel + " was resolved (" + normalizedResolution
                            + "). Approved deduction: ₹" + effectiveApproved
                            + ", deposit refund: ₹" + refunded + ".",
                    savedBooking.getBookingId());
        }
        if (booking.getLenderId() != null) {
            notificationService.create(
                    booking.getLenderId(),
                    "CLAIM_RESOLVED",
                    "Damage Claim Resolved",
                    "Your damage claim on " + itemLabel + " was resolved (" + normalizedResolution
                            + "). Approved payout: ₹" + effectiveApproved + ".",
                    savedBooking.getBookingId());
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("claim", savedClaim);
        result.put("booking", savedBooking);
        result.put("payouts", payoutRepository.findByBookingId(savedBooking.getBookingId()));
        return result;
    }

    public List<Map<String, Object>> listPayouts(String statusFilter) {
        List<Payout> all = (statusFilter != null && !statusFilter.isBlank() && !"ALL".equalsIgnoreCase(statusFilter))
                ? payoutRepository.findByStatusOrderByCreatedAtDesc(statusFilter.trim().toUpperCase())
                : payoutRepository.findAllByOrderByCreatedAtDesc();

        if (all == null || all.isEmpty()) {
            return List.of();
        }

        Set<Long> bookingIds = new HashSet<>();
        Set<UUID> recipientIds = new HashSet<>();
        for (Payout payout : all) {
            if (payout.getBookingId() != null) bookingIds.add(payout.getBookingId());
            if (payout.getRecipientId() != null) recipientIds.add(payout.getRecipientId());
        }

        Map<Long, Booking> bookingsById = new HashMap<>();
        if (!bookingIds.isEmpty()) {
            bookingRepository.findAllById(bookingIds).forEach(b -> {
                if (b != null && b.getBookingId() != null) bookingsById.put(b.getBookingId(), b);
            });
        }

        Set<Long> itemIds = bookingsById.values().stream()
                .map(Booking::getItemId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, Item> itemsById = new HashMap<>();
        if (!itemIds.isEmpty()) {
            itemRepository.findAllById(itemIds).forEach(it -> {
                if (it != null && it.getItemId() != null) itemsById.put(it.getItemId(), it);
            });
        }

        Map<UUID, User> usersById = new HashMap<>();
        if (!recipientIds.isEmpty()) {
            userRepository.findAllById(recipientIds).forEach(u -> {
                if (u != null && u.getUserId() != null) usersById.put(u.getUserId(), u);
            });
        }

        Map<Long, List<Payment>> paymentsByBookingId = new HashMap<>();
        if (!bookingIds.isEmpty()) {
            paymentRepository.findByBookingIdIn(bookingIds).forEach(pay -> {
                if (pay != null && pay.getBookingId() != null) {
                    paymentsByBookingId
                            .computeIfAbsent(pay.getBookingId(), k -> new ArrayList<>())
                            .add(pay);
                }
            });
        }

        List<Map<String, Object>> result = new ArrayList<>(all.size());
        for (Payout payout : all) {
            Booking booking = payout.getBookingId() != null ? bookingsById.get(payout.getBookingId()) : null;
            Item item = booking != null && booking.getItemId() != null ? itemsById.get(booking.getItemId()) : null;
            User recipient = payout.getRecipientId() != null ? usersById.get(payout.getRecipientId()) : null;
            List<Payment> bookingPayments = payout.getBookingId() != null
                    ? paymentsByBookingId.getOrDefault(payout.getBookingId(), List.of())
                    : List.of();
            BigDecimal rentAmount = sumPaymentType(bookingPayments, "RENT");
            if (rentAmount.compareTo(BigDecimal.ZERO) == 0 && booking != null && booking.getPrice() != null) {
                rentAmount = booking.getPrice();
            }
            BigDecimal platformFee = sumPaymentType(bookingPayments, "PLATFORM_FEE");

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("payout", payout);
            row.put("recipientName", recipient != null ? recipient.getName() : "User");
            row.put("recipientEmail", null);
            row.put("recipientMobile", recipient != null ? recipient.getMobile() : null);
            row.put("payoutUpiId", null);
            row.put("rentAmount", rentAmount);
            row.put("platformFee", platformFee);
            row.put("itemName", item != null ? item.getItemName() : null);
            row.put("bookingStatus", booking != null ? booking.getStatus() : null);
            result.add(row);
        }
        return result;
    }

    @Transactional
    public Payout markPayoutSent(Long payoutId, UUID adminId, String referenceNo, String note) {
        Payout saved = payoutService.markPayoutSent(payoutId, adminId, referenceNo, note);
        writeAudit(adminId, "PAYOUT_SENT", saved.getBookingId(), "PENDING",
                "Marked payout #" + payoutId + " (" + saved.getType() + ", ₹" + saved.getAmount()
                        + ") as SENT" + (referenceNo != null && !referenceNo.isBlank() ? ", ref=" + referenceNo : ""));
        return saved;
    }

    public Map<String, Object> getReconciliation() {
        List<Payment> payments = paymentRepository.findAll();
        BigDecimal rentCollected = sumPaymentType(payments, "RENT");
        BigDecimal platformFeeCollected = sumPaymentType(payments, "PLATFORM_FEE");
        BigDecimal depositsCollected = sumPaymentType(payments, "DEPOSIT");
        BigDecimal damageRecorded = sumPaymentType(payments, "DAMAGE");
        BigDecimal refundsRecorded = sumPaymentType(payments, "REFUND");

        List<Payout> payouts = payoutRepository.findAll();
        BigDecimal pendingPayoutTotal = payouts.stream()
                .filter(p -> "PENDING".equalsIgnoreCase(p.getStatus()))
                .map(p -> p.getAmount() != null ? p.getAmount() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sentPayoutTotal = payouts.stream()
                .filter(p -> "SENT".equalsIgnoreCase(p.getStatus()))
                .map(p -> p.getAmount() != null ? p.getAmount() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        long pendingPayoutCount = payouts.stream()
                .filter(p -> "PENDING".equalsIgnoreCase(p.getStatus()))
                .count();
        long sentPayoutCount = payouts.stream()
                .filter(p -> "SENT".equalsIgnoreCase(p.getStatus()))
                .count();
        long openClaimsCount = damageReportRepository.findAll().stream()
                .filter(d -> d.getStatus() != null && OPEN_CLAIM_STATUSES.contains(d.getStatus().toUpperCase()))
                .count();

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("rentCollected", rentCollected);
        summary.put("platformFeeCollected", platformFeeCollected);
        summary.put("depositsCollected", depositsCollected);
        summary.put("damageRecorded", damageRecorded);
        summary.put("refundsRecorded", refundsRecorded);
        summary.put("pendingPayoutTotal", pendingPayoutTotal);
        summary.put("sentPayoutTotal", sentPayoutTotal);
        summary.put("pendingPayoutCount", pendingPayoutCount);
        summary.put("sentPayoutCount", sentPayoutCount);
        summary.put("openClaimsCount", openClaimsCount);
        return summary;
    }

    private BigDecimal sumPaymentType(List<Payment> payments, String type) {
        return payments.stream()
                .filter(p -> type.equalsIgnoreCase(p.getPaymentType())
                        && "COMPLETED".equalsIgnoreCase(p.getPaymentStatus()))
                .map(p -> p.getAmount() != null ? p.getAmount() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private BigDecimal resolveDeposit(Booking booking, Item item) {
        if (booking != null && booking.getSecurityDeposit() != null) {
            return booking.getSecurityDeposit();
        }
        if (item != null && item.getSecurityDeposit() != null) {
            return item.getSecurityDeposit();
        }
        return BigDecimal.ZERO;
    }

    private BigDecimal resolveHeldDeposit(Booking booking, Item item) {
        BigDecimal base = resolveDeposit(booking, item);
        if (booking != null && booking.getHeldDepositAmount() != null
                && booking.getHeldDepositAmount().compareTo(BigDecimal.ZERO) > 0) {
            return booking.getHeldDepositAmount();
        }
        BigDecimal overtime = (booking != null && booking.getOvertimeFee() != null)
                ? booking.getOvertimeFee().max(BigDecimal.ZERO)
                : BigDecimal.ZERO;
        return base.subtract(overtime.min(base)).max(BigDecimal.ZERO);
    }

    private void writeAudit(UUID adminId, String action, Long bookingId, String oldValues, String newValues) {
        AdminAuditLog log = new AdminAuditLog();
        log.setAdminId(adminId);
        log.setAction(action);
        log.setBookingId(bookingId);
        log.setOldValues(oldValues);
        log.setNewValues(newValues);
        auditLogRepository.save(log);
    }
}
