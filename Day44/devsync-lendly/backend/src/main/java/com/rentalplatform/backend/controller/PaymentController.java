package com.rentalplatform.backend.controller;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.service.PaymentService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/payments")
@RequiredArgsConstructor
public class PaymentController {
    private final PaymentService service;

    public record CreateOrderRequest(
            @JsonAlias("rentalId") Long bookingId,
            Long amount) {}

    public record VerifyPaymentRequest(
            @JsonAlias("rentalId") Long bookingId,
            @JsonAlias("razorpayOrderId") String razorpay_order_id,
            @JsonAlias("razorpayPaymentId") String razorpay_payment_id,
            @JsonAlias("razorpaySignature") String razorpay_signature,
            BigDecimal amount) {}

    @PostMapping
    public Payment createPayment(@RequestBody Payment payment) {
        return service.create(payment);
    }

    @PostMapping("/create-order")
    public Map<String, Object> createOrder(@RequestBody CreateOrderRequest request) {
        Long bookingId = request != null ? request.bookingId() : null;
        Long amount = request != null ? request.amount() : null;
        return service.createRazorpayOrder(bookingId, amount);
    }

    @PostMapping("/verify")
    public Map<String, Object> verifyPayment(@RequestBody VerifyPaymentRequest request) {
        if (request == null) {
            return service.verifyRazorpayPayment(null, null, null, null, null);
        }
        return service.verifyRazorpayPayment(
                request.bookingId(),
                request.razorpay_order_id(),
                request.razorpay_payment_id(),
                request.razorpay_signature(),
                request.amount());
    }

    @GetMapping("/booking/{bookingId}")
    public List<Payment> getBooking(@PathVariable Long bookingId) {
        return service.getByBooking(bookingId);
    }

    @GetMapping("/quote/{bookingId}")
    public Map<String, BigDecimal> getQuote(@PathVariable Long bookingId) {
        return service.getQuote(bookingId);
    }
}
