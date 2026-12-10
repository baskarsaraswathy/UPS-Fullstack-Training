package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.entity.Review;
import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ReturnRepository;
import com.rentalplatform.backend.repository.ReviewRepository;
import com.rentalplatform.backend.repository.UserRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class TrustScoreService {

    public static final int BASELINE_SCORE = 85;
    public static final int COMPLETED_RENTAL_BONUS = 3;
    public static final int ON_TIME_CLEAN_RETURN_BONUS = 2;
    public static final int LATE_RETURN_PENALTY = 5;
    public static final int DAMAGE_FLAG_PENALTY = 10;
    public static final int POSITIVE_REVIEW_BONUS = 2;
    public static final int LOW_REVIEW_PENALTY = 4;
    private static final long ON_TIME_GRACE_MINUTES = 15;

    private final UserRepository userRepository;
    private final BookingRepository bookingRepository;
    private final ReturnRepository returnRepository;
    private final DamageReportRepository damageReportRepository;
    private final ReviewRepository reviewRepository;

    public Map<String, Object> computeBreakdown(UUID userId) {
        int completedRentals = 0;
        int onTimeReturns = 0;
        int lateReturns = 0;
        int damageFlags = 0;
        int positiveReviews = 0;
        int lowReviews = 0;

        if (userId != null) {
            List<Booking> renterBookings = safeList(bookingRepository.findByRenterIdOrderByBookingIdDesc(userId));
            List<Booking> lenderBookings = safeList(bookingRepository.findByLenderIdOrderByCreatedAtDesc(userId));

            Set<Long> completedBookingIds = new HashSet<>();
            List<Long> renterBookingIds = new ArrayList<>();
            for (Booking b : renterBookings) {
                if (b.getBookingId() != null) {
                    renterBookingIds.add(b.getBookingId());
                    if ("COMPLETED".equalsIgnoreCase(b.getStatus())) {
                        completedBookingIds.add(b.getBookingId());
                    }
                }
            }
            for (Booking b : lenderBookings) {
                if (b.getBookingId() != null && "COMPLETED".equalsIgnoreCase(b.getStatus())) {
                    completedBookingIds.add(b.getBookingId());
                }
            }
            completedRentals = completedBookingIds.size();

            if (!renterBookingIds.isEmpty()) {
                Map<Long, List<DamageReport>> reportsByBooking = safeList(
                        damageReportRepository.findByBookingIdIn(renterBookingIds))
                        .stream()
                        .filter(r -> r.getBookingId() != null)
                        .collect(Collectors.groupingBy(DamageReport::getBookingId));

                Map<Long, Return> returnByBooking = safeList(
                        returnRepository.findByBookingIdIn(renterBookingIds))
                        .stream()
                        .filter(r -> r.getBookingId() != null)
                        .collect(Collectors.toMap(Return::getBookingId, Function.identity(), (a, b) -> a));

                for (Booking b : renterBookings) {
                    if (b.getBookingId() == null) continue;

                    List<DamageReport> reports = reportsByBooking.getOrDefault(b.getBookingId(), List.of());
                    boolean hasActiveDamage = reports.stream()
                            .anyMatch(r -> !"DISMISSED".equalsIgnoreCase(r.getStatus()));
                    if (hasActiveDamage) {
                        damageFlags++;
                    }

                    Return rentalReturn = returnByBooking.get(b.getBookingId());
                    if (rentalReturn != null) {
                        Instant returnTime = rentalReturn.getReturnDate();
                        Instant dueTime = b.getEndTime();
                        if (returnTime != null && dueTime != null) {
                            Instant graceDeadline = dueTime.plus(ON_TIME_GRACE_MINUTES, ChronoUnit.MINUTES);
                            if (returnTime.isAfter(graceDeadline)) {
                                lateReturns++;
                            } else if (!hasActiveDamage) {
                                onTimeReturns++;
                            }
                        } else if (!hasActiveDamage) {
                            onTimeReturns++;
                        }
                    }
                }
            }

            List<Review> receivedReviews = safeList(reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(userId));
            for (Review review : receivedReviews) {
                BigDecimal rating = review.getRating();
                if (rating == null) continue;
                if (rating.compareTo(BigDecimal.valueOf(4)) >= 0) {
                    positiveReviews++;
                } else if (rating.compareTo(BigDecimal.valueOf(2)) <= 0) {
                    lowReviews++;
                }
            }
        }

        int rawScore = BASELINE_SCORE
                + (completedRentals * COMPLETED_RENTAL_BONUS)
                + (onTimeReturns * ON_TIME_CLEAN_RETURN_BONUS)
                + (positiveReviews * POSITIVE_REVIEW_BONUS)
                - (lateReturns * LATE_RETURN_PENALTY)
                - (damageFlags * DAMAGE_FLAG_PENALTY)
                - (lowReviews * LOW_REVIEW_PENALTY);

        int finalScore = Math.max(0, Math.min(100, rawScore));

        Map<String, Object> breakdown = new HashMap<>();
        breakdown.put("trustScore", finalScore);
        breakdown.put("baseline", BASELINE_SCORE);
        breakdown.put("completedRentals", completedRentals);
        breakdown.put("onTimeReturns", onTimeReturns);
        breakdown.put("lateReturns", lateReturns);
        breakdown.put("damageFlags", damageFlags);
        breakdown.put("positiveReviews", positiveReviews);
        breakdown.put("lowReviews", lowReviews);
        breakdown.put("tier", resolveTier(finalScore));
        return breakdown;
    }

    public Map<String, Object> recalculateAndSave(UUID userId) {
        if (userId == null) {
            return computeBreakdown(null);
        }
        Map<String, Object> breakdown = computeBreakdown(userId);
        int score = ((Number) breakdown.get("trustScore")).intValue();

        userRepository.findById(userId).ifPresent(user -> {
            if (!Objects.equals(score, user.getTrustScore())) {
                user.setTrustScore(score);
                userRepository.save(user);
            }
        });
        return breakdown;
    }

    public User enrichUser(User user) {
        if (user == null || user.getUserId() == null) {
            return user;
        }
        Map<String, Object> breakdown = computeBreakdown(user.getUserId());
        int score = ((Number) breakdown.get("trustScore")).intValue();
        if (!Objects.equals(score, user.getTrustScore())) {
            user.setTrustScore(score);
            try {
                userRepository.save(user);
            } catch (RuntimeException ignored) {
                // ignore persistence failure during read enrichment
            }
        }
        user.setTrustBreakdown(breakdown);
        return user;
    }

    public static String resolveTier(int score) {
        if (score >= 85) return "Highly Trusted";
        if (score >= 70) return "Reliable Member";
        return "Needs Attention";
    }

    private static <T> List<T> safeList(List<T> input) {
        return input != null ? input : List.of();
    }
}
