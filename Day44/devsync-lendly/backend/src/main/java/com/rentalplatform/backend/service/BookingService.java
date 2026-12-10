package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.entity.Payout;
import com.rentalplatform.backend.entity.Review;
import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.PaymentRepository;
import com.rentalplatform.backend.repository.PayoutRepository;
import com.rentalplatform.backend.repository.ReturnRepository;
import com.rentalplatform.backend.repository.ReviewRepository;
import com.rentalplatform.backend.repository.UserRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor

public class BookingService {
    public static final long OVERTIME_GRACE_MINUTES = 15;

    private final BookingRepository bookingRepository;
    private final ItemRepository itemRepository;
    private final ReturnRepository returnRepository;
    private final DamageReportRepository damageReportRepository;
    private final PaymentRepository paymentRepository;
    private final NotificationService notificationService;

    @Autowired(required = false)
    private TrustScoreService trustScoreService;

    @Autowired(required = false)
    private UserRepository userRepository;

    @Autowired(required = false)
    private ReviewRepository reviewRepository;

    @Autowired(required = false)
    private PayoutRepository payoutRepository;

    @Autowired(required = false)
    private PayoutService payoutService;

    @Transactional
    public Booking createBooking(Booking booking) {

        if (booking.getItemId() == null || booking.getRenterId() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Item and renter are required");
        }

        if (booking.getStartTime() == null || booking.getEndTime() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Start time and end time are required");
        }

        if (!booking.getEndTime().isAfter(booking.getStartTime())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "End time must be after start time");
        }

        Item item = itemRepository.findById(booking.getItemId())
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Item not found"));

        if (booking.getRenterId().equals(item.getOwnerId())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "You cannot book your own item");
        }

        booking.setLenderId(item.getOwnerId());
        
        int maxQuantity = item.getQuantity() != null ? item.getQuantity() : 1;
        if (Boolean.TRUE.equals(item.getIsDeleted()) || !Boolean.TRUE.equals(item.getAvailability()) || maxQuantity <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Item is currently unavailable");
        }

        long overlappingBookings = bookingRepository.countOverlappingBookings(
                booking.getItemId(),
                booking.getStartTime(),
                booking.getEndTime()
        );

        if (overlappingBookings >= maxQuantity) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "This item is already booked for the selected time slot. Please choose a different time.");
        }

        long duplicatePending = bookingRepository.countOverlappingRenterPendingBookings(
                booking.getItemId(),
                booking.getRenterId(),
                booking.getStartTime(),
                booking.getEndTime()
        );

        if (duplicatePending > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "You already have a pending request for this item during the selected time slot.");
        }

        booking.setPrice(item.getRentalPrice());

        BigDecimal effectiveDeposit = item.getSecurityDeposit() != null ? item.getSecurityDeposit() : BigDecimal.ZERO;
        if (userRepository != null && booking.getRenterId() != null) {
            User renter = userRepository.findById(booking.getRenterId()).orElse(null);
            if (renter != null && renter.getTrustScore() != null) {
                int ts = renter.getTrustScore();
                int discountPct = ts >= 90 ? 20 : ts >= 80 ? 10 : 0;
                if (discountPct > 0) {
                    BigDecimal discount = effectiveDeposit
                            .multiply(BigDecimal.valueOf(discountPct))
                            .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
                    effectiveDeposit = effectiveDeposit.subtract(discount).max(BigDecimal.ZERO);
                }
            }
        }
        booking.setSecurityDeposit(effectiveDeposit);

        booking.setStatus("REQUESTED");

        if ("DELIVERY_PARTNER".equals(booking.getDeliveryMethod())) {
            booking.setDeliveryPartner("Assigned Delivery Partner");
        }

        Booking saved = bookingRepository.save(booking);
        if (notificationService != null && saved.getLenderId() != null) {
            notificationService.create(
                    saved.getLenderId(),
                    "RENTAL_REQUEST",
                    "New Rental Request",
                    "New rental request received for \"" + item.getItemName() + "\".",
                    saved.getBookingId());
        }
        return saved;

    }

    public Booking getById(Long bookingId) {
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));
        return enrichWithRenter(booking);
    }

    public List<Booking> getByRenter(UUID renterId) {
        return enrichListWithRenters(bookingRepository.findByRenterIdOrderByBookingIdDesc(renterId));
    }

    public List<Booking> getByLender(UUID lenderId) {
        return enrichListWithRenters(bookingRepository.findByLenderIdOrderByCreatedAtDesc(lenderId));
    }

    private Booking enrichWithRenter(Booking booking) {
        if (booking == null || userRepository == null) {
            return booking;
        }
        Set<UUID> userIds = new java.util.HashSet<>();
        if (booking.getRenterId() != null) userIds.add(booking.getRenterId());
        if (booking.getLenderId() != null) userIds.add(booking.getLenderId());
        if (userIds.isEmpty()) {
            return booking;
        }
        Map<UUID, User> usersById = userRepository.findAllById(userIds).stream()
                .filter(Objects::nonNull)
                .collect(Collectors.toMap(User::getUserId, Function.identity(), (a, b) -> a));
        applyParticipantDetails(booking, usersById);
        enrichClaimReviewPayout(List.of(booking));
        return booking;
    }

    private List<Booking> enrichListWithRenters(List<Booking> bookings) {
        if (bookings == null || bookings.isEmpty() || userRepository == null) {
            return bookings;
        }
        Set<UUID> userIds = new java.util.HashSet<>();
        for (Booking booking : bookings) {
            if (booking.getRenterId() != null) userIds.add(booking.getRenterId());
            if (booking.getLenderId() != null) userIds.add(booking.getLenderId());
        }
        if (userIds.isEmpty()) {
            return bookings;
        }
        Map<UUID, User> usersById = userRepository.findAllById(userIds).stream()
                .filter(Objects::nonNull)
                .collect(Collectors.toMap(User::getUserId, Function.identity(), (a, b) -> a));

        for (Booking booking : bookings) {
            applyParticipantDetails(booking, usersById);
        }
        enrichClaimReviewPayout(bookings);
        return bookings;
    }

    private void enrichClaimReviewPayout(List<Booking> bookings) {
        if (bookings == null || bookings.isEmpty()) return;
        List<Long> ids = bookings.stream().map(Booking::getBookingId).filter(Objects::nonNull).toList();
        if (ids.isEmpty()) return;

        Map<Long, List<DamageReport>> reportsByBooking = damageReportRepository != null
                ? damageReportRepository.findByBookingIdIn(ids).stream()
                        .collect(Collectors.groupingBy(DamageReport::getBookingId))
                : Map.of();
        Map<Long, List<Review>> reviewsByBooking = reviewRepository != null
                ? reviewRepository.findByBookingIdIn(ids).stream()
                        .collect(Collectors.groupingBy(Review::getBookingId))
                : Map.of();
        Map<Long, List<Payout>> payoutsByBooking = payoutRepository != null
                ? payoutRepository.findByBookingIdIn(ids).stream()
                        .collect(Collectors.groupingBy(Payout::getBookingId))
                : Map.of();

        for (Booking b : bookings) {
            List<DamageReport> reps = reportsByBooking.getOrDefault(b.getBookingId(), List.of());
            List<DamageReport> submittedClaims = reps.stream()
                    .filter(d -> d.getStatus() != null && !"AI_DRAFTED".equalsIgnoreCase(d.getStatus()))
                    .sorted(Comparator.comparing(DamageReport::getDamageId, Comparator.nullsLast(Comparator.naturalOrder())))
                    .toList();
            DamageReport latest = submittedClaims.isEmpty() ? null : submittedClaims.get(submittedClaims.size() - 1);
            if (latest != null) {
                String latestStatus = latest.getStatus() != null ? latest.getStatus().toUpperCase(Locale.ROOT) : "";
                boolean isOpenClaim = Set.of("PENDING", "UNDER_REVIEW", "OPEN", "DISPUTED").contains(latestStatus);
                b.setHasClaim(isOpenClaim);
                b.setClaimStatus(latest.getStatus());
                b.setDamageReport(latest);
            } else {
                b.setHasClaim(false);
                b.setClaimStatus(null);
            }

            List<Review> revs = reviewsByBooking.getOrDefault(b.getBookingId(), List.of());
            Review lenderRev = revs.stream()
                    .filter(r -> r.getReviewerId() != null && r.getReviewerId().equals(b.getLenderId()))
                    .findFirst().orElse(null);
            Review renterRev = revs.stream()
                    .filter(r -> r.getReviewerId() != null && r.getReviewerId().equals(b.getRenterId()))
                    .findFirst().orElse(null);
            b.setLenderReviewed(lenderRev != null);
            b.setRenterReviewed(renterRev != null);
            b.setLenderReview(lenderRev);
            b.setRenterReview(renterRev);
            b.setPayouts(payoutsByBooking.getOrDefault(b.getBookingId(), List.of()));
        }
    }

    private void applyParticipantDetails(Booking booking, Map<UUID, User> usersById) {
        if (booking.getRenterId() != null) {
            User renter = usersById.get(booking.getRenterId());
            if (renter != null) {
                booking.setRenterName(renter.getName());
                booking.setRenterPhone(renter.getMobile());
                booking.setRenterLocation(renter.getLocation());
                booking.setRenterTrustScore(renter.getTrustScore());
            }
        }
        if (booking.getLenderId() != null) {
            User lender = usersById.get(booking.getLenderId());
            if (lender != null) {
                booking.setLenderName(lender.getName());
            }
        }
    }

    public Booking updateStatus(Long bookingId, String status) {
        return updateStatus(bookingId, status, null);
    }

    @Transactional
    public Booking updateStatus(Long bookingId, String status, String rejectionReason) {
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        Item item = booking.getItemId() != null
                ? itemRepository.findById(booking.getItemId()).orElse(null)
                : null;
        String itemName = item != null && item.getItemName() != null
                ? item.getItemName()
                : "this item";
        int maxQuantity = (item != null && item.getQuantity() != null)
                ? Math.max(0, item.getQuantity())
                : 1;

        if ("APPROVED".equalsIgnoreCase(status)
                && booking.getItemId() != null
                && booking.getStartTime() != null
                && booking.getEndTime() != null
                && maxQuantity > 0) {
            long alreadyBooked = bookingRepository.countOverlappingBookings(
                    booking.getItemId(),
                    booking.getStartTime(),
                    booking.getEndTime());
            if (alreadyBooked >= maxQuantity) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "This item is already booked for the selected time slot. Please choose a different time.");
            }
        }

        booking.setStatus(status);
        if ("REJECTED".equalsIgnoreCase(status) && rejectionReason != null && !rejectionReason.isBlank()) {
            booking.setRejectionReason(rejectionReason.trim());
        }
        Booking saved = bookingRepository.save(booking);

        // When approving fills remaining slot capacity, auto-reject overlapping pending requests for the same window
        if ("APPROVED".equalsIgnoreCase(status) && booking.getItemId() != null) {
            long occupiedForWindow = (booking.getStartTime() != null && booking.getEndTime() != null)
                    ? Math.max(1L, bookingRepository.countOverlappingBookings(
                            booking.getItemId(),
                            booking.getStartTime(),
                            booking.getEndTime()))
                    : 1L;

            if (occupiedForWindow >= maxQuantity) {
                List<Booking> otherPendingBookings = bookingRepository
                        .findByItemIdAndStatusAndBookingIdNot(booking.getItemId(), "REQUESTED", booking.getBookingId());

                for (Booking other : otherPendingBookings) {
                    if (!windowsOverlap(booking, other)) {
                        continue;
                    }
                    String slotWindow = formatSlotWindow(other.getStartTime(), other.getEndTime());
                    String autoRejectReason = slotWindow != null
                            ? "Your request for " + itemName + " (" + slotWindow
                                    + ") was declined because another borrower booked that time slot first"
                            : "Your request for " + itemName
                                    + " was declined because another borrower booked that time slot first";

                    other.setStatus("REJECTED");
                    other.setRejectionReason(autoRejectReason);
                    bookingRepository.save(other);

                    notificationService.create(
                            other.getRenterId(),
                            "REQUEST_REJECTED",
                            "Request Declined",
                            autoRejectReason,
                            other.getBookingId());
                }
            }

            notificationService.create(
                    booking.getRenterId(),
                    "REQUEST_APPROVED",
                    "Request Approved!",
                    "Your request for \"" + itemName + "\" has been approved by the lender.",
                    booking.getBookingId());
        } else if ("REJECTED".equalsIgnoreCase(status)) {
            notificationService.create(
                    booking.getRenterId(),
                    "REQUEST_REJECTED",
                    "Request Declined",
                    "Your request for \"" + itemName + "\" was declined by the lender.",
                    booking.getBookingId());
        } else if ("PAID".equalsIgnoreCase(status)) {
            notificationService.create(
                    booking.getLenderId(),
                    "PAYMENT",
                    "Payment Received",
                    "Payment confirmed for \"" + itemName + "\" (booking #" + booking.getBookingId() + ").",
                    booking.getBookingId());
        } else if ("PICKED_UP".equalsIgnoreCase(status) || "IN_USE".equalsIgnoreCase(status) || "ACTIVE".equalsIgnoreCase(status)) {
            notificationService.create(
                    booking.getRenterId(),
                    "ITEM_HANDED_OVER",
                    "Pickup Confirmed",
                    "Pickup handover confirmed for \"" + itemName + "\". Rental is now active.",
                    booking.getBookingId());
        } else if ("RETURN_INITIATED".equalsIgnoreCase(status) || "RETURNED".equalsIgnoreCase(status)) {
            notificationService.create(
                    booking.getLenderId(),
                    "RETURN",
                    "Return Initiated",
                    "Borrower initiated return for \"" + itemName + "\" (booking #" + booking.getBookingId() + ").",
                    booking.getBookingId());
        }

        return saved;
    }

    private static boolean windowsOverlap(Booking a, Booking b) {
        if (a == null || b == null) {
            return false;
        }
        if (a.getStartTime() == null || a.getEndTime() == null
                || b.getStartTime() == null || b.getEndTime() == null) {
            return true;
        }
        return a.getStartTime().isBefore(b.getEndTime())
                && a.getEndTime().isAfter(b.getStartTime());
    }

    private static String formatSlotWindow(Instant startTime, Instant endTime) {
        if (startTime == null || endTime == null) {
            return null;
        }
        ZoneId zone = ZoneId.of("Asia/Kolkata");
        ZonedDateTime start = startTime.atZone(zone);
        ZonedDateTime end = endTime.atZone(zone);
        DateTimeFormatter dateFmt = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH);
        DateTimeFormatter timeFmt = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH);
        if (start.toLocalDate().equals(end.toLocalDate())) {
            return start.format(dateFmt) + ", " + start.format(timeFmt) + "–" + end.format(timeFmt);
        }
        return start.format(dateFmt) + " " + start.format(timeFmt)
                + "–" + end.format(dateFmt) + " " + end.format(timeFmt);
    }

    /**
     * Pure overtime computation helper comparing actual return time against
     * endTime + 15 minute grace period using the provided hourly rate.
     */
    public static Booking computeAndApplyOvertime(
            Booking booking,
            Instant actualReturnedAt,
            BigDecimal resolvedHourlyRate) {
        if (booking == null) {
            return null;
        }
        Instant effectiveReturn = actualReturnedAt != null
                ? actualReturnedAt
                : (booking.getReturnedAt() != null ? booking.getReturnedAt() : Instant.now());
        booking.setReturnedAt(effectiveReturn);

        BigDecimal deposit = booking.getSecurityDeposit() != null
                ? booking.getSecurityDeposit().max(BigDecimal.ZERO)
                : BigDecimal.ZERO;

        if (booking.getEndTime() == null) {
            booking.setOvertimeMinutes(0);
            booking.setOvertimeFee(BigDecimal.ZERO);
            booking.setOvertimeBalanceDue(BigDecimal.ZERO);
            if (!Boolean.TRUE.equals(booking.getHasClaim())) {
                booking.setDeductedAmount(BigDecimal.ZERO);
                booking.setRefundedAmount(deposit);
            }
            return booking;
        }

        Instant graceCutoff = booking.getEndTime().plus(OVERTIME_GRACE_MINUTES, ChronoUnit.MINUTES);
        if (!effectiveReturn.isAfter(graceCutoff)) {
            booking.setOvertimeMinutes(0);
            booking.setOvertimeFee(BigDecimal.ZERO);
            booking.setOvertimeBalanceDue(BigDecimal.ZERO);
            if (!Boolean.TRUE.equals(booking.getHasClaim())) {
                booking.setDeductedAmount(BigDecimal.ZERO);
                booking.setRefundedAmount(deposit);
            }
            return booking;
        }

        long secondsLate = Math.max(1L, Duration.between(booking.getEndTime(), effectiveReturn).getSeconds());
        long lateMinutes = Math.max(16L, (secondsLate + 59L) / 60L);
        long overtimeHours = (lateMinutes + 59L) / 60L;

        BigDecimal hourlyRate = resolvedHourlyRate != null ? resolvedHourlyRate : booking.getPrice();
        if (hourlyRate == null || hourlyRate.compareTo(BigDecimal.ZERO) < 0) {
            hourlyRate = BigDecimal.ZERO;
        }

        BigDecimal fee = hourlyRate.multiply(BigDecimal.valueOf(overtimeHours))
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal deductedFromDeposit = fee.min(deposit).setScale(2, RoundingMode.HALF_UP);
        BigDecimal balanceDue = fee.subtract(deductedFromDeposit).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
        BigDecimal remainingDeposit = deposit.subtract(deductedFromDeposit).max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);

        booking.setOvertimeMinutes((int) lateMinutes);
        booking.setOvertimeFee(fee);
        booking.setOvertimeBalanceDue(balanceDue);
        booking.setDeductedAmount(deductedFromDeposit);
        booking.setRefundedAmount(remainingDeposit);
        return booking;
    }

    /**
     * Resolves item hourly rate and applies overtime detection/deduction on the booking.
     */
    public Booking applyOvertimeCalculation(Booking booking, Instant actualReturnedAt) {
        if (booking == null) {
            return null;
        }
        BigDecimal hourlyRate = null;
        if (booking.getItemId() != null) {
            hourlyRate = itemRepository.findById(booking.getItemId())
                    .map(Item::getRentalPrice)
                    .orElse(null);
        }
        return computeAndApplyOvertime(booking, actualReturnedAt, hourlyRate);
    }

    @Transactional
    public Booking completeReturn(Long bookingId, boolean relistProduct) {
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        List<DamageReport> damageReports = damageReportRepository.findByBookingId(bookingId);
        boolean hasOpenClaim = Boolean.TRUE.equals(booking.getHasClaim())
                || "DAMAGE_CLAIMED".equalsIgnoreCase(booking.getStatus())
                || "ON_HOLD".equalsIgnoreCase(booking.getDepositStatus())
                || damageReports.stream().anyMatch(r ->
                        "PENDING".equalsIgnoreCase(r.getStatus())
                        || "UNDER_REVIEW".equalsIgnoreCase(r.getStatus())
                        || "OPEN".equalsIgnoreCase(r.getStatus())
                        || "DISPUTED".equalsIgnoreCase(r.getStatus()));

        if (hasOpenClaim) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Cannot verify return or release deposit while an active damage claim exists.");
        }

        var existingReturn = returnRepository.findByBookingId(bookingId);
        Instant recordedReturnAt = booking.getReturnedAt() != null
                ? booking.getReturnedAt()
                : existingReturn.map(r -> r.getReturnDate()).orElse(Instant.now());
        applyOvertimeCalculation(booking, recordedReturnAt);

        BigDecimal deposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit() : BigDecimal.ZERO;
        BigDecimal overtimeFee = booking.getOvertimeFee() != null ? booking.getOvertimeFee() : BigDecimal.ZERO;
        BigDecimal deducted = booking.getDeductedAmount() != null ? booking.getDeductedAmount() : BigDecimal.ZERO;
        BigDecimal refunded = booking.getRefundedAmount() != null ? booking.getRefundedAmount() : deposit.subtract(deducted).max(BigDecimal.ZERO);
        BigDecimal balanceDue = booking.getOvertimeBalanceDue() != null ? booking.getOvertimeBalanceDue() : BigDecimal.ZERO;

        booking.setHasClaim(false);
        booking.setHeldDepositAmount(BigDecimal.ZERO);
        booking.setStatus("COMPLETED");
        if (deducted.compareTo(BigDecimal.ZERO) == 0) {
            booking.setDepositStatus("REFUNDED");
        } else if (deposit.compareTo(BigDecimal.ZERO) > 0 && deducted.compareTo(deposit) >= 0) {
            booking.setDepositStatus("FORWARDED_TO_LENDER");
        } else {
            booking.setDepositStatus("PARTIALLY_DEDUCTED");
        }
        booking.setDeductedAmount(deducted);
        booking.setRefundedAmount(refunded);
        bookingRepository.save(booking);

        // Update return record status if present
        existingReturn.ifPresent(rentalReturn -> {
            rentalReturn.setStatus("CONFIRMED_BY_LENDER");
            returnRepository.save(rentalReturn);
        });

        boolean depositNotificationSent = false;
        if (payoutService != null) {
            payoutService.createCleanReturnPayouts(booking);
            if (refunded.compareTo(BigDecimal.ZERO) > 0) {
                depositNotificationSent = true;
            }
            if (overtimeFee.compareTo(BigDecimal.ZERO) > 0 && notificationService != null) {
                if (booking.getRenterId() != null) {
                    notificationService.create(
                            booking.getRenterId(),
                            "OVERTIME_SETTLEMENT",
                            "Overtime Fee Deducted from Deposit",
                            "Late return fee of ₹" + overtimeFee + " for booking #" + bookingId
                                    + ": ₹" + deducted + " deducted from deposit, ₹" + refunded + " released for refund"
                                    + (balanceDue.compareTo(BigDecimal.ZERO) > 0 ? " (remaining balance due: ₹" + balanceDue + ")." : "."),
                            bookingId);
                    depositNotificationSent = true;
                }
                if (booking.getLenderId() != null) {
                    notificationService.create(
                            booking.getLenderId(),
                            "OVERTIME_SETTLEMENT",
                            "Overtime Fee Added to Payout",
                            "Overtime return fee of ₹" + deducted + " for booking #" + bookingId
                                    + " has been added to your lender payout.",
                            bookingId);
                }
            }
        } else if (refunded.compareTo(BigDecimal.ZERO) > 0) {
            boolean alreadyRefunded = paymentRepository.findByBookingId(bookingId).stream()
                    .anyMatch(p -> "REFUND".equalsIgnoreCase(p.getPaymentType()));

            if (!alreadyRefunded) {
                Payment refund = new Payment();
                refund.setBookingId(bookingId);
                refund.setAmount(refunded);
                refund.setPaymentType("REFUND");
                refund.setPaymentMethod("DIRECT_DEPOSIT_REFUND");
                refund.setTransactionId("AUTO-RFD-" + bookingId + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase());
                refund.setPaymentStatus("COMPLETED");
                paymentRepository.save(refund);

                notificationService.create(
                        booking.getRenterId(),
                        "DEPOSIT_RELEASED",
                        overtimeFee.compareTo(BigDecimal.ZERO) > 0
                                ? "Partial Deposit Refund Initiated After Overtime Deduction"
                                : "Security Deposit Refund Initiated",
                        overtimeFee.compareTo(BigDecimal.ZERO) > 0
                                ? "Overtime fee ₹" + deducted + " deducted from deposit for booking #" + bookingId
                                        + "; remaining ₹" + refunded + " refund has been initiated."
                                : "Your security deposit refund of ₹" + refunded
                                        + " for booking #" + bookingId + " has been initiated.",
                        bookingId);
                depositNotificationSent = true;
            }
        } else if (overtimeFee.compareTo(BigDecimal.ZERO) > 0 && notificationService != null && booking.getRenterId() != null) {
            notificationService.create(
                    booking.getRenterId(),
                    "OVERTIME_SETTLEMENT",
                    "Deposit Applied Toward Overtime Fee",
                    "Your security deposit of ₹" + deducted + " for booking #" + bookingId
                            + " was applied to the overtime fee of ₹" + overtimeFee
                            + (balanceDue.compareTo(BigDecimal.ZERO) > 0 ? " (balance due: ₹" + balanceDue + ")." : "."),
                    bookingId);
            depositNotificationSent = true;
        }

        if (!depositNotificationSent && notificationService != null && booking.getRenterId() != null) {
            notificationService.create(
                    booking.getRenterId(),
                    "RETURN",
                    "Return Completed",
                    "Your rental return for booking #" + bookingId + " has been completed by the lender.",
                    bookingId);
        }

        // Update item availability and quantity based on lender choice
        if (booking.getItemId() != null) {
            itemRepository.findById(booking.getItemId()).ifPresent(item -> {
                if (relistProduct) {
                    int currentQty = item.getQuantity() != null ? item.getQuantity() : 0;
                    item.setQuantity(Math.max(1, currentQty + 1));
                    item.setAvailability(true);
                } else {
                    item.setAvailability(false);
                }
                itemRepository.save(item);
            });
        }

        if (trustScoreService != null) {
            trustScoreService.recalculateAndSave(booking.getRenterId());
            trustScoreService.recalculateAndSave(booking.getLenderId());
        }

        return booking;
    }

    public Map<String, Object> getCustomerHistory(UUID lenderId, UUID renterId) {
        long timesWithLender = bookingRepository.countByLenderIdAndRenterId(lenderId, renterId);
        long totalRentals = bookingRepository.countByRenterId(renterId);

        Map<String, Object> stats = new HashMap<>();
        stats.put("timesWithLender", timesWithLender);
        stats.put("totalRentals", totalRentals);
        stats.put("hasRentedBefore", timesWithLender > 0);
        return stats;
    }

    public Map<String, Object> getOrGeneratePickupQrToken(Long bookingId) {
        Booking booking = getById(bookingId);

        if (!"CONFIRMED".equalsIgnoreCase(booking.getStatus())
                && !"BOOKED".equalsIgnoreCase(booking.getStatus())
                && !"PAID".equalsIgnoreCase(booking.getStatus())
                && !"IN_USE".equalsIgnoreCase(booking.getStatus())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "QR token is only available after payment confirmation");
        }

        if (booking.getPickupQrToken() == null || booking.getPickupQrToken().isBlank()) {
            booking.setPickupQrToken("LENDLY-QR-" + booking.getBookingId() + "-"
                    + UUID.randomUUID().toString().substring(0, 12).toUpperCase());
            bookingRepository.save(booking);
        }

        Map<String, Object> response = new HashMap<>();
        response.put("bookingId", booking.getBookingId());
        response.put("pickupQrToken", booking.getPickupQrToken());
        response.put("status", booking.getStatus());
        return response;
    }

    public Booking verifyPickupHandover(Long bookingId, String qrToken, List<String> pickupPhotos) {
        Booking booking = getById(bookingId);

        if (!"CONFIRMED".equalsIgnoreCase(booking.getStatus())
                && !"BOOKED".equalsIgnoreCase(booking.getStatus())
                && !"PAID".equalsIgnoreCase(booking.getStatus())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Booking must be CONFIRMED before pickup handover");
        }

        if (qrToken == null || qrToken.isBlank()
                || booking.getPickupQrToken() == null
                || !booking.getPickupQrToken().equals(qrToken.trim())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Invalid pickup QR token");
        }

        if (pickupPhotos == null || pickupPhotos.size() < 2) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "At least 2 baseline condition photos are required for pickup verification");
        }

        booking.setPickupPhotos(pickupPhotos);
        booking.setPickupTime(Instant.now());
        booking.setStatus("IN_USE");
        Booking saved = bookingRepository.save(booking);

        String itemName = booking.getItemId() != null
                ? itemRepository.findById(booking.getItemId())
                        .map(Item::getItemName)
                        .orElse("your rented item")
                : "your rented item";

        notificationService.create(
                booking.getRenterId(),
                "ITEM_HANDED_OVER",
                "Pickup Verified",
                "Handover for \"" + itemName + "\" is verified. Rental is now IN_USE.",
                booking.getBookingId());

        return saved;
    }

    public Map<String, Object> getDashboardStats(UUID userId) {
        if (userId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "User ID is required");
        }
        List<Booking> lenderBookings = bookingRepository.findByLenderIdOrderByCreatedAtDesc(userId);
        List<Booking> renterBookings = bookingRepository.findByRenterIdOrderByBookingIdDesc(userId);
        List<Item> ownerItems = itemRepository.findByOwnerId(userId).stream()
                .filter(it -> !Boolean.TRUE.equals(it.getIsDeleted()))
                .toList();

        Set<Long> allBookingIds = new java.util.HashSet<>();
        Set<Long> allItemIds = new java.util.HashSet<>();
        Set<UUID> allUserIds = new java.util.HashSet<>();

        for (Booking b : lenderBookings) {
            if (b.getBookingId() != null) allBookingIds.add(b.getBookingId());
            if (b.getItemId() != null) allItemIds.add(b.getItemId());
            if (b.getRenterId() != null) allUserIds.add(b.getRenterId());
        }
        for (Booking b : renterBookings) {
            if (b.getBookingId() != null) allBookingIds.add(b.getBookingId());
            if (b.getItemId() != null) allItemIds.add(b.getItemId());
            if (b.getLenderId() != null) allUserIds.add(b.getLenderId());
        }

        List<Payment> allPayments = allBookingIds.isEmpty()
                ? List.of()
                : paymentRepository.findByBookingIdIn(allBookingIds);
        Map<Long, List<Payment>> paymentsByBooking = allPayments.stream()
                .filter(p -> p.getBookingId() != null)
                .collect(Collectors.groupingBy(Payment::getBookingId));

        Map<Long, Item> itemsById = new HashMap<>();
        if (!allItemIds.isEmpty()) {
            itemRepository.findAllById(allItemIds).forEach(it -> itemsById.put(it.getItemId(), it));
        }
        Map<UUID, User> usersById = new HashMap<>();
        if (userRepository != null && !allUserIds.isEmpty()) {
            userRepository.findAllById(allUserIds).forEach(u -> usersById.put(u.getUserId(), u));
        }

        Set<String> escrowStatuses = Set.of("CONFIRMED", "BOOKED", "PAID", "IN_USE", "ACTIVE", "RETURNED");
        Set<String> activeStatuses = Set.of("REQUESTED", "PENDING", "APPROVED", "CONFIRMED", "BOOKED", "PAID", "IN_USE", "ACTIVE", "RETURNED");

        BigDecimal totalEarned = BigDecimal.ZERO;
        BigDecimal lenderEscrowHeld = BigDecimal.ZERO;
        int lenderActive = 0;
        int pendingRequests = 0;
        int lenderCompleted = 0;

        for (Booking b : lenderBookings) {
            String st = b.getStatus() != null ? b.getStatus().toUpperCase(Locale.ROOT) : "";
            if ("REQUESTED".equals(st) || "PENDING".equals(st)) pendingRequests++;
            if (activeStatuses.contains(st)) lenderActive++;
            if ("COMPLETED".equals(st)) lenderCompleted++;
            if (escrowStatuses.contains(st) && b.getSecurityDeposit() != null) {
                lenderEscrowHeld = lenderEscrowHeld.add(b.getSecurityDeposit());
            }
            for (Payment p : paymentsByBooking.getOrDefault(b.getBookingId(), List.of())) {
                if (isSettledPayment(p)) {
                    BigDecimal deposit = b.getSecurityDeposit() != null ? b.getSecurityDeposit() : BigDecimal.ZERO;
                    BigDecimal earnedPart = "COMPLETED".equals(st)
                            ? p.getAmount().subtract(deposit).max(BigDecimal.ZERO)
                            : p.getAmount();
                    totalEarned = totalEarned.add(earnedPart);
                }
            }
        }

        BigDecimal totalSpent = BigDecimal.ZERO;
        BigDecimal borrowerEscrowHeld = BigDecimal.ZERO;
        int renterActive = 0;
        int renterCompleted = 0;

        for (Booking b : renterBookings) {
            String st = b.getStatus() != null ? b.getStatus().toUpperCase(Locale.ROOT) : "";
            if (activeStatuses.contains(st)) renterActive++;
            if ("COMPLETED".equals(st)) renterCompleted++;
            if (escrowStatuses.contains(st) && b.getSecurityDeposit() != null) {
                borrowerEscrowHeld = borrowerEscrowHeld.add(b.getSecurityDeposit());
            }
            for (Payment p : paymentsByBooking.getOrDefault(b.getBookingId(), List.of())) {
                if (isSettledPayment(p)) {
                    totalSpent = totalSpent.add(p.getAmount());
                }
            }
        }

        // Build chronological 6-month series strictly from DB bookings & payments
        YearMonth currentMonth = YearMonth.now(ZoneOffset.UTC);
        Map<YearMonth, BigDecimal> earnedByMonth = new LinkedHashMap<>();
        Map<YearMonth, BigDecimal> spentByMonth = new LinkedHashMap<>();
        Map<YearMonth, Integer> countByMonth = new LinkedHashMap<>();
        for (int i = 5; i >= 0; i--) {
            YearMonth ym = currentMonth.minusMonths(i);
            earnedByMonth.put(ym, BigDecimal.ZERO);
            spentByMonth.put(ym, BigDecimal.ZERO);
            countByMonth.put(ym, 0);
        }

        for (Booking b : lenderBookings) {
            Instant ts = b.getCreatedAt() != null ? b.getCreatedAt() : b.getStartTime();
            if (ts != null) {
                YearMonth ym = YearMonth.from(ts.atZone(ZoneOffset.UTC));
                if (countByMonth.containsKey(ym)) {
                    countByMonth.put(ym, countByMonth.get(ym) + 1);
                }
            }
            for (Payment p : paymentsByBooking.getOrDefault(b.getBookingId(), List.of())) {
                if (isSettledPayment(p)) {
                    if (ts != null) {
                        YearMonth ym = YearMonth.from(ts.atZone(ZoneOffset.UTC));
                        if (earnedByMonth.containsKey(ym)) {
                            earnedByMonth.put(ym, earnedByMonth.get(ym).add(p.getAmount()));
                        }
                    }
                }
            }
        }

        for (Booking b : renterBookings) {
            Instant ts = b.getCreatedAt() != null ? b.getCreatedAt() : b.getStartTime();
            if (ts != null) {
                YearMonth ym = YearMonth.from(ts.atZone(ZoneOffset.UTC));
                if (countByMonth.containsKey(ym)) {
                    countByMonth.put(ym, countByMonth.get(ym) + 1);
                }
            }
            for (Payment p : paymentsByBooking.getOrDefault(b.getBookingId(), List.of())) {
                if (isSettledPayment(p)) {
                    if (ts != null) {
                        YearMonth ym = YearMonth.from(ts.atZone(ZoneOffset.UTC));
                        if (spentByMonth.containsKey(ym)) {
                            spentByMonth.put(ym, spentByMonth.get(ym).add(p.getAmount()));
                        }
                    }
                }
            }
        }

        List<Map<String, Object>> monthlySeries = new ArrayList<>();
        for (YearMonth ym : earnedByMonth.keySet()) {
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("month", ym.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH));
            point.put("yearMonth", ym.toString());
            point.put("earned", earnedByMonth.get(ym));
            point.put("spent", spentByMonth.get(ym));
            point.put("bookings", countByMonth.get(ym));
            monthlySeries.add(point);
        }

        List<Booking> combined = new ArrayList<>();
        combined.addAll(lenderBookings);
        combined.addAll(renterBookings);
        combined.sort(Comparator.comparing(
                (Booking b) -> b.getCreatedAt() != null ? b.getCreatedAt() : b.getStartTime(),
                Comparator.nullsLast(Comparator.reverseOrder())));

        List<Map<String, Object>> timeline = combined.stream()
                .limit(8)
                .map(b -> {
                    boolean isLender = userId.equals(b.getLenderId());
                    UUID otherId = isLender ? b.getRenterId() : b.getLenderId();
                    User other = otherId != null ? usersById.get(otherId) : null;
                    Item item = b.getItemId() != null ? itemsById.get(b.getItemId()) : null;
                    Map<String, Object> entry = new LinkedHashMap<>();
                    entry.put("bookingId", b.getBookingId());
                    entry.put("itemId", b.getItemId());
                    entry.put("itemName", item != null ? item.getItemName() : "Item #" + b.getItemId());
                    entry.put("role", isLender ? "LENDER" : "BORROWER");
                    entry.put("status", b.getStatus());
                    entry.put("counterpartyName", other != null ? other.getName() : null);
                    entry.put("price", b.getPrice());
                    entry.put("securityDeposit", b.getSecurityDeposit());
                    entry.put("startTime", b.getStartTime());
                    entry.put("endTime", b.getEndTime());
                    entry.put("createdAt", b.getCreatedAt());
                    return entry;
                })
                .toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("userId", userId);
        result.put("listedItemsCount", ownerItems.size());
        result.put("totalEarned", totalEarned);
        result.put("totalSpent", totalSpent);
        result.put("lenderEscrowHeld", lenderEscrowHeld);
        result.put("borrowerEscrowHeld", borrowerEscrowHeld);
        result.put("pendingRequests", pendingRequests);
        result.put("activeAsLender", lenderActive);
        result.put("completedAsLender", lenderCompleted);
        result.put("activeAsBorrower", renterActive);
        result.put("completedAsBorrower", renterCompleted);
        result.put("monthlySeries", monthlySeries);
        result.put("recentTimeline", timeline);
        return result;
    }

    private static boolean isSettledPayment(Payment p) {
        if (p == null || p.getAmount() == null || "REFUND".equalsIgnoreCase(p.getPaymentType())) {
            return false;
        }
        return "COMPLETED".equalsIgnoreCase(p.getPaymentStatus())
                || "PAID".equalsIgnoreCase(p.getPaymentStatus());
    }
}
