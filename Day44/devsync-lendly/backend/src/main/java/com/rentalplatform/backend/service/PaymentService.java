package com.rentalplatform.backend.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.json.JSONObject;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.razorpay.Order;
import com.razorpay.RazorpayClient;
import com.razorpay.RazorpayException;
import com.razorpay.Utils;
import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.PaymentRepository;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class PaymentService {
    private final PaymentRepository repo;
    private final BookingRepository bookingRepository;
    private final ItemRepository itemRepository;

    @Autowired(required = false)
    private NotificationService notificationService;

    @Value("${razorpay.key.id:${razorpay.key-id:}}")
    private String razorpayKeyId;

    @Value("${razorpay.key.secret:${razorpay.key-secret:}}")
    private String razorpayKeySecret;

    public Payment create(Payment payment){
        if (payment.getBookingId() == null) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST, "Booking is required");
        }

        Booking booking = bookingRepository.findById(payment.getBookingId())
            .orElseThrow(() -> new ResponseStatusException(
                HttpStatus.NOT_FOUND, "Booking not found"));

        if ("CONFIRMED".equals(booking.getStatus())) {
            Optional<Payment> existingPayment = repo.findByBookingId(payment.getBookingId())
                    .stream()
                    .findFirst();
            if (existingPayment.isPresent()) {
                return existingPayment.get();
            }
        }

        if ("REJECTED".equals(booking.getStatus()) || "CANCELLED".equals(booking.getStatus())) {
            throw new ResponseStatusException(
            HttpStatus.CONFLICT, "This booking cannot be paid");
        }

        if (payment.getPaymentMethod() == null || payment.getPaymentMethod().isBlank()) {
            payment.setPaymentMethod("DIRECT");
        }
        if (payment.getTransactionId() == null || payment.getTransactionId().isBlank()) {
            payment.setTransactionId("TXN-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        }
        if (payment.getPaymentType() == null || payment.getPaymentType().isBlank()) {
            payment.setPaymentType("ADVANCE");
        }
        if (payment.getAmount() == null) {
            Map<String, BigDecimal> quote = computeBreakdown(booking);
            payment.setAmount(quote.get("totalPayable"));
        }
        if (payment.getPaymentStatus() == null || payment.getPaymentStatus().isBlank()) {
            payment.setPaymentStatus("COMPLETED");
        }
        booking.setStatus("CONFIRMED");
        BigDecimal heldDeposit = booking.getSecurityDeposit() != null
                ? booking.getSecurityDeposit().max(BigDecimal.ZERO)
                : BigDecimal.ZERO;
        booking.setDepositStatus("HELD");
        booking.setHeldDepositAmount(heldDeposit);
        if (booking.getPickupQrToken() == null || booking.getPickupQrToken().isBlank()) {
            booking.setPickupQrToken("LENDLY-QR-" + booking.getBookingId() + "-"
                    + UUID.randomUUID().toString().substring(0, 12).toUpperCase());
        }
        bookingRepository.save(booking);

        if (notificationService != null) {
            if (booking.getLenderId() != null) {
                notificationService.create(
                        booking.getLenderId(),
                        "PAYMENT",
                        "Payment Confirmed — Ready for Handover",
                        "Borrower completed payment for booking #" + booking.getBookingId()
                                + ". Scan their pickup QR token at handover.",
                        booking.getBookingId());
            }
            if (booking.getRenterId() != null) {
                notificationService.create(
                        booking.getRenterId(),
                        "PAYMENT",
                        "Payment Successful",
                        "Booking #" + booking.getBookingId() + " is confirmed. Your Pickup QR code is ready in My Rentals.",
                        booking.getBookingId());
            }
        }

        if (booking.getItemId() != null) {
            itemRepository.findById(booking.getItemId()).ifPresent(item -> {
                int currentQty = item.getQuantity() != null ? item.getQuantity() : 1;
                int newQty = Math.max(0, currentQty - 1);
                item.setQuantity(newQty);
                // Keep availability open unless quantity reaches 0
                if (newQty <= 0) {
                    item.setAvailability(false);
                } else {
                    item.setAvailability(true);
                }
                itemRepository.save(item);
            });
        }

        try {
            return repo.save(payment);
        } catch (RuntimeException ignored) {
            return payment;
        }
    }

    public Map<String, Object> createRazorpayOrder(Long bookingId, Long amountInPaise) {
        if (bookingId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Booking / rental ID is required");
        }

        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        if ("CONFIRMED".equalsIgnoreCase(booking.getStatus()) || "PAID".equalsIgnoreCase(booking.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This booking has already been paid");
        }
        if ("REJECTED".equalsIgnoreCase(booking.getStatus()) || "CANCELLED".equalsIgnoreCase(booking.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This booking cannot be paid");
        }

        Map<String, BigDecimal> breakdown = computeBreakdown(booking);
        long resolvedAmountPaise = (amountInPaise != null && amountInPaise > 0)
                ? amountInPaise
                : breakdown.get("totalPayable").multiply(BigDecimal.valueOf(100)).longValue();

        if (resolvedAmountPaise <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order amount must be greater than zero");
        }

        String keyId = resolveKeyId();
        String keySecret = resolveKeySecret();
        if (!hasConfiguredCredentials(keyId, keySecret)) {
            Map<String, Object> devFallbackOrder = new HashMap<>();
            devFallbackOrder.put("orderId", "order_dev_" + bookingId + "_" + UUID.randomUUID().toString().substring(0, 8));
            devFallbackOrder.put("amount", resolvedAmountPaise);
            devFallbackOrder.put("currency", "INR");
            devFallbackOrder.put("keyId", "rzp_test_local_dev");
            devFallbackOrder.put("bookingId", bookingId);
            devFallbackOrder.put("breakdown", breakdown);
            devFallbackOrder.put("devFallback", true);
            return devFallbackOrder;
        }

        try {
            Order order = createOrderWithSdk(resolvedAmountPaise, bookingId, keyId, keySecret);
            Map<String, Object> response = new HashMap<>();
            response.put("orderId", order.get("id"));
            response.put("amount", order.get("amount"));
            response.put("currency", order.get("currency"));
            response.put("keyId", keyId);
            response.put("bookingId", bookingId);
            response.put("breakdown", breakdown);
            response.put("devFallback", false);
            return response;
        } catch (RazorpayException ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to create Razorpay order: " + ex.getMessage(),
                    ex);
        }
    }

    public Map<String, Object> verifyRazorpayPayment(
            Long bookingId,
            String orderId,
            String paymentId,
            String signature,
            BigDecimal amountInRupees) {
        if (bookingId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Booking / rental ID is required");
        }
        if (orderId == null || orderId.isBlank() || paymentId == null || paymentId.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "razorpay_order_id and razorpay_payment_id are required");
        }

        String trimmedOrderId = orderId.trim();
        String keyId = resolveKeyId();
        String keySecret = resolveKeySecret();
        boolean isDevFallbackOrder = trimmedOrderId.startsWith("order_dev_") || !hasConfiguredCredentials(keyId, keySecret);

        if (!isDevFallbackOrder) {
            if (signature == null || signature.isBlank()) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "razorpay_signature is required");
            }
            boolean validSignature = verifySignatureWithSdk(trimmedOrderId, paymentId.trim(), signature.trim(), keySecret);
            if (!validSignature) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid Razorpay payment signature");
            }
        }

        Payment payment = new Payment();
        payment.setBookingId(bookingId);
        payment.setPaymentMethod(isDevFallbackOrder ? "RAZORPAY_TEST_DEV" : "RAZORPAY");
        payment.setPaymentType("ADVANCE");
        payment.setPaymentStatus("PAID");
        payment.setTransactionId(paymentId.trim());
        if (amountInRupees != null && amountInRupees.compareTo(BigDecimal.ZERO) > 0) {
            payment.setAmount(amountInRupees);
        }

        Payment savedPayment = create(payment);
        Booking updatedBooking = bookingRepository.findById(bookingId).orElse(null);

        Map<String, Object> response = new HashMap<>();
        response.put("verified", true);
        response.put("devFallback", isDevFallbackOrder);
        response.put("bookingId", bookingId);
        response.put("bookingStatus", updatedBooking != null ? updatedBooking.getStatus() : "CONFIRMED");
        response.put("paymentStatus", "PAID");
        response.put("paymentId", savedPayment.getPaymentId());
        response.put("transactionId", savedPayment.getTransactionId());
        response.put("orderId", trimmedOrderId);
        response.put("pickupQrToken", updatedBooking != null ? updatedBooking.getPickupQrToken() : null);
        return response;
    }

    private boolean hasConfiguredCredentials(String keyId, String keySecret) {
        return !isPlaceholderOrBlank(keyId) && !isPlaceholderOrBlank(keySecret);
    }

    private static boolean isPlaceholderOrBlank(String value) {
        if (value == null || value.isBlank()) {
            return true;
        }
        String trimmed = value.trim();
        return trimmed.contains("YourTestKey") || trimmed.startsWith("YOUR_");
    }

    protected Order createOrderWithSdk(long amountInPaise, Long bookingId, String keyId, String keySecret)
            throws RazorpayException {
        try {
            RazorpayClient client = new RazorpayClient(keyId, keySecret);
            JSONObject orderRequest = new JSONObject();
            orderRequest.put("amount", amountInPaise);
            orderRequest.put("currency", "INR");
            orderRequest.put("receipt", "lendly_booking_" + bookingId);

            JSONObject notes = new JSONObject();
            notes.put("bookingId", String.valueOf(bookingId));
            orderRequest.put("notes", notes);

            return client.orders.create(orderRequest);
        } catch (RazorpayException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new RazorpayException(ex.getMessage(), ex);
        }
    }

    protected boolean verifySignatureWithSdk(String orderId, String paymentId, String signature, String keySecret) {
        try {
            JSONObject attributes = new JSONObject();
            attributes.put("razorpay_order_id", orderId);
            attributes.put("razorpay_payment_id", paymentId);
            attributes.put("razorpay_signature", signature);
            return Utils.verifyPaymentSignature(attributes, keySecret);
        } catch (Exception ex) {
            return false;
        }
    }

    protected String resolveKeyId() {
        if (razorpayKeyId != null && !razorpayKeyId.isBlank()) {
            return razorpayKeyId.trim();
        }
        String envVal = System.getenv("RAZORPAY_KEY_ID");
        return envVal != null ? envVal.trim() : "";
    }

    protected String resolveKeySecret() {
        if (razorpayKeySecret != null && !razorpayKeySecret.isBlank()) {
            return razorpayKeySecret.trim();
        }
        String envVal = System.getenv("RAZORPAY_KEY_SECRET");
        return envVal != null ? envVal.trim() : "";
    }

    public List<Payment> getByBooking(Long bookingId){
        return repo.findByBookingId(bookingId);
    }

    public Map<String, BigDecimal> getQuote(Long bookingId) {
        Booking booking = bookingRepository.findById(bookingId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Booking not found"));
        return computeBreakdown(booking);
    }

    public Map<String, BigDecimal> computeBreakdown(Booking booking) {
        long minutes = Duration.between(booking.getStartTime(), booking.getEndTime()).toMinutes();
        long hours = Math.max(1L, (long) Math.ceil(minutes / 60.0));

        BigDecimal hourlyRate = booking.getPrice() != null ? booking.getPrice() : BigDecimal.ZERO;
        BigDecimal subtotal = hourlyRate.multiply(BigDecimal.valueOf(hours));
        BigDecimal serviceFee = subtotal.multiply(new BigDecimal("0.05")).setScale(0, RoundingMode.HALF_UP);
        BigDecimal securityDeposit = booking.getSecurityDeposit() != null ? booking.getSecurityDeposit() : BigDecimal.ZERO;
        BigDecimal deliveryFee = "DELIVERY_PARTNER".equals(booking.getDeliveryMethod())
                ? new BigDecimal("50")
                : BigDecimal.ZERO;
        BigDecimal preProcessingTotal = subtotal.add(securityDeposit).add(serviceFee).add(deliveryFee);
        BigDecimal processingFee = preProcessingTotal.multiply(new BigDecimal("0.025"))
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal totalPayable = preProcessingTotal.add(processingFee);

        Map<String, BigDecimal> breakdown = new HashMap<>();
        breakdown.put("rentalHours", BigDecimal.valueOf(hours));
        breakdown.put("subtotal", subtotal);
        breakdown.put("securityDeposit", securityDeposit);
        breakdown.put("serviceFee", serviceFee);
        breakdown.put("deliveryFee", deliveryFee);
        breakdown.put("processingFee", processingFee);
        breakdown.put("totalPayable", totalPayable);
        return breakdown;
    }
}
