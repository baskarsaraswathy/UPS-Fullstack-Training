package com.rentalplatform.backend.repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.rentalplatform.backend.entity.Payment;

public interface PaymentRepository extends JpaRepository<Payment, Long>{
    List<Payment> findByBookingId(Long bookingId);
    List<Payment> findByBookingIdIn(Collection<Long> bookingIds);
}
