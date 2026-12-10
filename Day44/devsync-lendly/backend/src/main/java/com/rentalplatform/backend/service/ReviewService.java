package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.Review;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.ReviewRepository;
import com.rentalplatform.backend.repository.UserRepository;

@Service
public class ReviewService {

    private static final Set<String> REVIEWABLE_STATUSES = Set.of("RETURNED", "COMPLETED");

    private final ReviewRepository reviewRepository;
    private final BookingRepository bookingRepository;
    private final UserRepository userRepository;

    @Autowired(required = false)
    private TrustScoreService trustScoreService;

    public ReviewService(
            ReviewRepository reviewRepository,
            BookingRepository bookingRepository,
            UserRepository userRepository) {
        this.reviewRepository = reviewRepository;
        this.bookingRepository = bookingRepository;
        this.userRepository = userRepository;
    }

    public Review createReview(Review review) {
        if (review.getBookingId() == null || review.getReviewerId() == null || review.getRevieweeId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "bookingId, reviewerId and revieweeId are required");
        }

        if (review.getRating() == null
                || review.getRating().compareTo(BigDecimal.ONE) < 0
                || review.getRating().compareTo(BigDecimal.valueOf(5)) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Rating must be between 1 and 5");
        }

        Booking booking = bookingRepository.findById(review.getBookingId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        boolean renterReviewsLender = review.getReviewerId().equals(booking.getRenterId())
                && review.getRevieweeId().equals(booking.getLenderId());
        boolean lenderReviewsRenter = review.getReviewerId().equals(booking.getLenderId())
                && review.getRevieweeId().equals(booking.getRenterId());

        if (!renterReviewsLender && !lenderReviewsRenter) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Reviewer and reviewee do not match the participants of this booking");
        }

        if (!REVIEWABLE_STATUSES.contains(booking.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This booking cannot be reviewed until the rental has been returned or completed");
        }

        // One review per (booking, reviewer) — lets both sides of the same booking review each other
        // independently instead of overwriting one another.
        Optional<Review> existing = reviewRepository.findByBookingIdAndReviewerId(
                review.getBookingId(), review.getReviewerId());
        Review saved;
        if (existing.isPresent()) {
            Review current = existing.get();
            current.setRating(review.getRating());
            current.setComment(review.getComment());
            saved = reviewRepository.save(current);
        } else {
            review.setCreatedAt(review.getCreatedAt() != null ? review.getCreatedAt() : OffsetDateTime.now());
            saved = reviewRepository.save(review);
        }

        recalculateUserRating(saved.getRevieweeId());
        if (trustScoreService != null) {
            trustScoreService.recalculateAndSave(saved.getRevieweeId());
        }
        return saved;
    }

    private void recalculateUserRating(UUID revieweeId) {
        List<Review> reviews = reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(revieweeId);
        if (reviews.isEmpty()) {
            return;
        }
        BigDecimal sum = reviews.stream()
                .map(Review::getRating)
                .filter(r -> r != null)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        long count = reviews.stream().filter(r -> r.getRating() != null).count();
        if (count == 0) {
            return;
        }
        BigDecimal average = sum.divide(BigDecimal.valueOf(count), 2, RoundingMode.HALF_UP);
        userRepository.findById(revieweeId).ifPresent(user -> {
            user.setRating(average);
            userRepository.save(user);
        });
    }

    public List<Review> getAllReviews() {
        return reviewRepository.findAll();
    }

    public Review getReviewById(Long id) {
        return reviewRepository.findById(id)
                .orElse(null);
    }

    public List<Review> getByReviewee(UUID revieweeId) {
        return reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(revieweeId);
    }

    public List<Review> getByReviewer(UUID reviewerId) {
        return reviewRepository.findByReviewerId(reviewerId);
    }

    public void deleteReview(Long id) {
        reviewRepository.deleteById(id);
    }
}
