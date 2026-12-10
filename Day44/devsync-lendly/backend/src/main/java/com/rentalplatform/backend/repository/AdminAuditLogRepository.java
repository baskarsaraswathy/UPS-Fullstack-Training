package com.rentalplatform.backend.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.rentalplatform.backend.entity.AdminAuditLog;

public interface AdminAuditLogRepository extends JpaRepository<AdminAuditLog, Long> {
    List<AdminAuditLog> findAllByOrderByCreatedAtDesc();
    List<AdminAuditLog> findByBookingIdOrderByCreatedAtDesc(Long bookingId);
}
