package com.rentalplatform.backend.service;

import java.time.Instant;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.ReturnRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class ReturnService {

    private final ReturnRepository repo;
    private final BookingRepository bookingRepository;

    @Autowired(required = false)
    private TrustScoreService trustScoreService;

    @Autowired(required = false)
    private NotificationService notificationService;

    @Autowired(required = false)
    private BookingService bookingService;

    public Return create(Return rentalReturn) {
        if (rentalReturn.getBookingId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Booking ID is required");
        }

        // Update the corresponding booking to RETURNED
        Booking booking = bookingRepository.findById(rentalReturn.getBookingId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        Instant returnTimestamp = rentalReturn.getReturnDate() != null
                ? rentalReturn.getReturnDate()
                : Instant.now();

        booking.setStatus("RETURNED");
        if (bookingService != null) {
            bookingService.applyOvertimeCalculation(booking, returnTimestamp);
        } else {
            BookingService.computeAndApplyOvertime(booking, returnTimestamp, booking.getPrice());
        }
        bookingRepository.save(booking);

        // Check if return record already exists for this booking to avoid unique constraint violations
        Optional<Return> existing = repo.findByBookingId(rentalReturn.getBookingId());
        Return saved;
        if (existing.isPresent()) {
            Return current = existing.get();
            current.setStatus("RETURNED");
            current.setReturnDate(returnTimestamp);
            if (rentalReturn.getCondition() != null) {
                current.setCondition(rentalReturn.getCondition());
            }
            if (rentalReturn.getRemarks() != null) {
                current.setRemarks(rentalReturn.getRemarks());
            }
            if (rentalReturn.getReturnPhotos() != null) {
                current.setReturnPhotos(rentalReturn.getReturnPhotos());
            }
            saved = repo.save(current);
        } else {
            rentalReturn.setReturnDate(returnTimestamp);
            rentalReturn.setStatus("RETURNED");
            saved = repo.save(rentalReturn);
        }

        if (trustScoreService != null) {
            trustScoreService.recalculateAndSave(booking.getRenterId());
        }
        notifyReturnInitiated(booking);
        return saved;
    }

    private void notifyReturnInitiated(Booking booking) {
        if (notificationService == null) {
            return;
        }
        boolean isOvertime = booking.getOvertimeMinutes() != null && booking.getOvertimeMinutes() > 0;
        if (booking.getLenderId() != null) {
            String lenderMsg = isOvertime
                    ? "Borrower initiated an OVERTIME return (" + booking.getOvertimeMinutes() + " min late; fee ₹"
                            + booking.getOvertimeFee() + ") for booking #" + booking.getBookingId()
                            + ". Run AI Damage Inspection or verify return to settle escrow."
                    : "Borrower initiated return for booking #" + booking.getBookingId()
                            + ". Run AI Damage Inspection to release the deposit.";
            notificationService.create(
                    booking.getLenderId(),
                    isOvertime ? "OVERTIME_RETURN" : "RETURN",
                    isOvertime ? "Overtime Return Initiated" : "Return Initiated — Inspection Needed",
                    lenderMsg,
                    booking.getBookingId());
        }
        if (isOvertime && booking.getRenterId() != null) {
            notificationService.create(
                    booking.getRenterId(),
                    "OVERTIME_RETURN",
                    "Overtime Return Fee Recorded",
                    "Booking #" + booking.getBookingId() + " was returned " + booking.getOvertimeMinutes()
                            + " minutes after the 15-minute grace period. Overtime fee: ₹"
                            + booking.getOvertimeFee() + " (₹" + booking.getDeductedAmount()
                            + " scheduled for deduction from deposit).",
                    booking.getBookingId());
        }
    }

    public Return getById(Long returnId) {
        return repo.findById(returnId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Return record not found"));
    }

    public Return getByBooking(Long bookingId) {
        return repo.findByBookingId(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Return record not found for booking"));
    }
}

