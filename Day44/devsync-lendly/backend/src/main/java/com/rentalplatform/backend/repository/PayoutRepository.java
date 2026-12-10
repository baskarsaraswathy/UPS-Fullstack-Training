package com.rentalplatform.backend.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.rentalplatform.backend.entity.Payout;

public interface PayoutRepository extends JpaRepository<Payout, Long> {
    List<Payout> findByBookingId(Long bookingId);
    List<Payout> findByBookingIdIn(Collection<Long> bookingIds);
    Optional<Payout> findByBookingIdAndType(Long bookingId, String type);
    List<Payout> findByStatusOrderByDueDateAsc(String status);
    List<Payout> findByStatusOrderByCreatedAtDesc(String status);
    List<Payout> findAllByOrderByCreatedAtDesc();
    List<Payout> findByRecipientIdOrderByCreatedAtDesc(UUID recipientId);
}
