package com.rentalplatform.backend;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;

import org.json.JSONObject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import com.razorpay.Order;
import com.rentalplatform.backend.controller.DamageReportController;
import com.rentalplatform.backend.controller.ItemImageController;
import com.rentalplatform.backend.entity.AdminAuditLog;
import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.ItemImage;
import com.rentalplatform.backend.entity.Payment;
import com.rentalplatform.backend.entity.Payout;
import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.entity.Review;
import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.AdminAuditLogRepository;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ItemImageRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.PaymentRepository;
import com.rentalplatform.backend.repository.PayoutRepository;
import com.rentalplatform.backend.repository.ReturnRepository;
import com.rentalplatform.backend.repository.ReviewRepository;
import com.rentalplatform.backend.repository.UserRepository;
import com.rentalplatform.backend.service.AdminService;
import com.rentalplatform.backend.service.AiInspectionService;
import com.rentalplatform.backend.service.BookingService;
import com.rentalplatform.backend.service.DamageReportService;
import com.rentalplatform.backend.service.ItemImageService;
import com.rentalplatform.backend.service.ItemService;
import com.rentalplatform.backend.service.NotificationService;
import com.rentalplatform.backend.service.PaymentService;
import com.rentalplatform.backend.service.PayoutService;
import com.rentalplatform.backend.service.ReturnService;
import com.rentalplatform.backend.service.ReviewService;
import com.rentalplatform.backend.service.TrustScoreService;
import com.rentalplatform.backend.service.UserService;

@ExtendWith(MockitoExtension.class)
class BackendWorkflowTests {

    @Mock private UserRepository userRepository;
    @Mock private ItemRepository itemRepository;
    @Mock private BookingRepository bookingRepository;
    @Mock private PaymentRepository paymentRepository;
    @Mock private ReturnRepository returnRepository;
    @Mock private DamageReportRepository damageReportRepository;
    @Mock private ReviewRepository reviewRepository;
    @Mock private ItemImageRepository itemImageRepository;
    @Mock private PayoutRepository payoutRepository;
    @Mock private AdminAuditLogRepository adminAuditLogRepository;
    @Mock private NotificationService notificationService;

    @Test
    void process1_userProfileUpdatePreservesRating() {
        UserService userService = new UserService(userRepository);
        UUID userId = UUID.randomUUID();
        User existing = new User();
        existing.setUserId(userId);
        existing.setName("Old Name");
        existing.setMobile("9999999999");
        existing.setLocation("Old City");
        existing.setRating(new BigDecimal("4.80"));

        when(userRepository.findById(userId)).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        User patch = new User();
        patch.setName("  New Name  ");
        patch.setLocation("Chennai");
        patch.setRating(new BigDecimal("1.00")); // should not overwrite rating

        User updated = userService.updateUser(userId, patch);
        assertEquals("New Name", updated.getName());
        assertEquals("Chennai", updated.getLocation());
        assertEquals(new BigDecimal("4.80"), updated.getRating());
    }

    @Test
    void process2_itemCatalogQuantityAndCategoryFilter() {
        ItemService itemService = new ItemService(itemRepository);

        Item item = new Item();
        item.setItemId(10L);
        item.setCatID(2L);
        item.setItemName("Bosch Drill");
        item.setQuantity(2);
        item.setAvailability(true);

        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));
        when(itemRepository.findById(10L)).thenReturn(Optional.of(item));
        when(itemRepository.findByCatIDAndAvailabilityTrue(2L)).thenReturn(List.of(item));

        Item created = itemService.create(item);
        assertTrue(created.getAvailability());
        assertEquals(1, itemService.getByCategory(2L).size());

        Item update = new Item();
        update.setQuantity(0);
        Item depleted = itemService.update(10L, update);
        assertEquals(0, depleted.getQuantity());
        assertFalse(depleted.getAvailability());
    }

    @Test
    void process3_bookingPreventsSelfBookingOverlapAndAutoRejectsCompeting() {
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);

        UUID ownerId = UUID.randomUUID();
        UUID renter1 = UUID.randomUUID();
        UUID renter2 = UUID.randomUUID();

        Item item = new Item();
        item.setItemId(1L);
        item.setOwnerId(ownerId);
        item.setItemName("DSLR Camera");
        item.setQuantity(1);
        item.setAvailability(true);
        item.setRentalPrice(new BigDecimal("200"));
        item.setSecurityDeposit(new BigDecimal("1000"));

        when(itemRepository.findById(1L)).thenReturn(Optional.of(item));

        // Self-booking rejected
        Booking selfBooking = new Booking();
        selfBooking.setItemId(1L);
        selfBooking.setRenterId(ownerId);
        selfBooking.setStartTime(Instant.now());
        selfBooking.setEndTime(Instant.now().plus(2, ChronoUnit.HOURS));
        assertThrows(ResponseStatusException.class, () -> bookingService.createBooking(selfBooking));

        // Overlap rejected
        Booking overlapBooking = new Booking();
        overlapBooking.setItemId(1L);
        overlapBooking.setRenterId(renter1);
        overlapBooking.setStartTime(Instant.now());
        overlapBooking.setEndTime(Instant.now().plus(2, ChronoUnit.HOURS));
        when(bookingRepository.countOverlappingBookings(any(), any(), any())).thenReturn(1L);
        assertThrows(ResponseStatusException.class, () -> bookingService.createBooking(overlapBooking));

        // Approve auto-rejects competing pending booking
        Booking b1 = new Booking();
        b1.setBookingId(100L);
        b1.setItemId(1L);
        b1.setRenterId(renter1);
        b1.setLenderId(ownerId);
        b1.setStatus("REQUESTED");

        Booking competing = new Booking();
        competing.setBookingId(101L);
        competing.setItemId(1L);
        competing.setRenterId(renter2);
        competing.setLenderId(ownerId);
        competing.setStatus("REQUESTED");

        when(bookingRepository.findById(100L)).thenReturn(Optional.of(b1));
        when(bookingRepository.findByItemIdAndStatusAndBookingIdNot(1L, "REQUESTED", 100L))
                .thenReturn(List.of(competing));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));

        Booking approved = bookingService.updateStatus(100L, "APPROVED");
        assertEquals("APPROVED", approved.getStatus());
        assertEquals("REJECTED", competing.getStatus());
        assertNotNull(competing.getRejectionReason());
        verify(notificationService, times(2)).create(any(), any(), any(), any(), any());

        // Custom rejection reason is stored when lender rejects a request
        Booking bReject = new Booking();
        bReject.setBookingId(102L);
        bReject.setItemId(1L);
        bReject.setRenterId(renter2);
        bReject.setStatus("REQUESTED");
        when(bookingRepository.findById(102L)).thenReturn(Optional.of(bReject));
        Booking rejected = bookingService.updateStatus(102L, "REJECTED", "Item under maintenance");
        assertEquals("REJECTED", rejected.getStatus());
        assertEquals("Item under maintenance", rejected.getRejectionReason());
    }

    @Test
    void process4_paymentPricingQuoteAndQrTokenGeneration() {
        PaymentService paymentService = new PaymentService(paymentRepository, bookingRepository, itemRepository);

        Instant start = Instant.parse("2026-12-01T10:00:00Z");
        Instant end = Instant.parse("2026-12-01T13:00:00Z"); // 3 hours

        Booking booking = new Booking();
        booking.setBookingId(200L);
        booking.setItemId(5L);
        booking.setStartTime(start);
        booking.setEndTime(end);
        booking.setPrice(new BigDecimal("100")); // subtotal = 300
        booking.setSecurityDeposit(new BigDecimal("500"));
        booking.setDeliveryMethod("DELIVERY_PARTNER"); // +50
        booking.setStatus("APPROVED");

        Item item = new Item();
        item.setItemId(5L);
        item.setQuantity(1);
        item.setAvailability(true);

        when(bookingRepository.findById(200L)).thenReturn(Optional.of(booking));
        when(itemRepository.findById(5L)).thenReturn(Optional.of(item));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        // 300 subtotal + 15 (5% service fee) + 500 deposit + 50 delivery = 865; +2.5% processing (21.63) = 886.63
        Map<String, BigDecimal> quote = paymentService.getQuote(200L);
        assertEquals(new BigDecimal("300"), quote.get("subtotal"));
        assertEquals(new BigDecimal("15"), quote.get("serviceFee"));
        assertEquals(new BigDecimal("50"), quote.get("deliveryFee"));
        assertEquals(new BigDecimal("21.63"), quote.get("processingFee"));
        assertEquals(new BigDecimal("886.63"), quote.get("totalPayable"));

        Payment paymentReq = new Payment();
        paymentReq.setBookingId(200L);
        Payment saved = paymentService.create(paymentReq);

        assertEquals(new BigDecimal("886.63"), saved.getAmount());
        assertEquals("COMPLETED", saved.getPaymentStatus());
        assertEquals("CONFIRMED", booking.getStatus());
        assertNotNull(booking.getPickupQrToken());
        assertTrue(booking.getPickupQrToken().startsWith("LENDLY-QR-200-"));
        assertEquals(0, item.getQuantity());
        assertFalse(item.getAvailability());
    }

    @Test
    void process5_qrHandoverVerificationLifecycle() {
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);

        UUID renterId = UUID.randomUUID();
        Booking booking = new Booking();
        booking.setBookingId(300L);
        booking.setItemId(9L);
        booking.setRenterId(renterId);
        booking.setStatus("CONFIRMED");
        booking.setPickupQrToken("LENDLY-QR-300-ABC123");

        when(bookingRepository.findById(300L)).thenReturn(Optional.of(booking));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));

        // Wrong token fails
        assertThrows(ResponseStatusException.class, () ->
                bookingService.verifyPickupHandover(300L, "WRONG-TOKEN", List.of("p1.jpg", "p2.jpg")));

        // Fewer than 2 photos fails
        assertThrows(ResponseStatusException.class, () ->
                bookingService.verifyPickupHandover(300L, "LENDLY-QR-300-ABC123", List.of("only1.jpg")));

        // Valid verification flips to IN_USE
        Booking verified = bookingService.verifyPickupHandover(
                300L, "LENDLY-QR-300-ABC123", List.of("base1.jpg", "base2.jpg"));

        assertEquals("IN_USE", verified.getStatus());
        assertNotNull(verified.getPickupTime());
        assertEquals(2, verified.getPickupPhotos().size());
        verify(notificationService).create(eq(renterId), eq("ITEM_HANDED_OVER"), any(), any(), eq(300L));
    }

    @Test
    void process6_returnAiDamageInspectionAndDepositRelease() {
        ReturnService returnService = new ReturnService(returnRepository, bookingRepository);
        AiInspectionService aiService = new AiInspectionService(
                returnRepository, bookingRepository, damageReportRepository, notificationService, itemRepository) {
            private int callCount = 0;

            @Override
            protected String resolveApiKey() {
                return "test-gemini-key";
            }

            @Override
            protected Map<String, Object> fetchImagePart(String imageUrl) {
                return Map.of("inline_data", Map.of("mime_type", "image/jpeg", "data", "AQID"));
            }

            @Override
            protected GeminiHttpResult sendGeminiGenerateContent(String model, String apiKey, String requestBody) {
                callCount++;
                if (callCount == 1) {
                    return new GeminiHttpResult(200, """
                            {"candidates":[{"content":{"parts":[{"text":"{\\"isDamaged\\":false,\\"confidence\\":88,\\"summary\\":\\"Both return photos show intact housing and lens with no new surface marks compared to pickup baseline.\\",\\"detectedIssues\\":[],\\"recommendedDepositAction\\":\\"RELEASE_FULL\\",\\"estimatedRepairCost\\":0}"}]}}]}
                            """);
                }
                return new GeminiHttpResult(200, """
                        {"candidates":[{"content":{"parts":[{"text":"{\\"isDamaged\\":true,\\"confidence\\":93,\\"summary\\":\\"New 4cm crack and scuff visible on upper casing compared to pre-rental baseline.\\",\\"detectedIssues\\":[\\"Upper casing crack\\",\\"Corner scuff\\"],\\"recommendedDepositAction\\":\\"HOLD_FOR_REVIEW\\",\\"estimatedRepairCost\\":500}"}]}}]}
                        """);
            }
        };
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);

        UUID renterId = UUID.randomUUID();
        UUID lenderId = UUID.randomUUID();

        Booking booking = new Booking();
        booking.setBookingId(400L);
        booking.setItemId(12L);
        booking.setRenterId(renterId);
        booking.setLenderId(lenderId);
        booking.setStatus("IN_USE");
        booking.setSecurityDeposit(new BigDecimal("1000"));
        booking.setPickupPhotos(List.of("https://example.com/pickup1.jpg", "https://example.com/pickup2.jpg"));

        Item item = new Item();
        item.setItemId(12L);
        item.setQuantity(0);
        item.setAvailability(false);

        when(bookingRepository.findById(400L)).thenReturn(Optional.of(booking));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(returnRepository.findByBookingId(400L)).thenReturn(Optional.empty());
        when(returnRepository.save(any(Return.class))).thenAnswer(inv -> {
            Return r = inv.getArgument(0);
            r.setReturnId(50L);
            return r;
        });

        Return ret = new Return();
        ret.setBookingId(400L);
        ret.setCondition("Good");
        ret.setReturnPhotos(List.of("https://example.com/ret1.jpg", "https://example.com/ret2.jpg"));
        Return savedReturn = returnService.create(ret);
        assertEquals("RETURNED", booking.getStatus());

        // Clean AI inspection -> READY_FOR_RELEASE with dynamic Gemini score (88%)
        when(returnRepository.findById(50L)).thenReturn(Optional.of(savedReturn));
        Map<String, Object> cleanResult = aiService.inspectReturn(50L, null);
        assertEquals(false, cleanResult.get("isDamaged"));
        assertEquals(false, cleanResult.get("aiDetected"));
        assertEquals(88, cleanResult.get("confidence"));
        assertEquals("RELEASE_FULL", cleanResult.get("recommendedDepositAction"));
        assertEquals("READY_FOR_RELEASE", cleanResult.get("depositStatus"));

        // Complete return with no damage -> auto REFUND created and item relisted
        when(damageReportRepository.findByBookingId(400L)).thenReturn(List.of());
        when(paymentRepository.findByBookingId(400L)).thenReturn(List.of());
        when(itemRepository.findById(12L)).thenReturn(Optional.of(item));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        Booking completed = bookingService.completeReturn(400L, true);
        assertEquals("COMPLETED", completed.getStatus());
        assertTrue(item.getAvailability());
        assertEquals(1, item.getQuantity());

        ArgumentCaptor<Payment> refundCaptor = ArgumentCaptor.forClass(Payment.class);
        verify(paymentRepository).save(refundCaptor.capture());
        assertEquals("REFUND", refundCaptor.getValue().getPaymentType());
        assertEquals(new BigDecimal("1000"), refundCaptor.getValue().getAmount());

        // Damaged return inspection from Gemini Vision -> auto-drafts DamageReport with detectedIssues
        when(damageReportRepository.save(any(DamageReport.class))).thenAnswer(inv -> inv.getArgument(0));
        Map<String, Object> damagedResult = aiService.inspectReturn(50L, null);
        assertEquals(true, damagedResult.get("isDamaged"));
        assertEquals(true, damagedResult.get("aiDetected"));
        assertEquals(93, damagedResult.get("confidence"));
        assertEquals("HOLD_FOR_REVIEW", damagedResult.get("recommendedDepositAction"));
        assertEquals("HELD_FOR_CLAIM", damagedResult.get("depositStatus"));
        assertEquals("CREATE_DAMAGE_CLAIM", damagedResult.get("recommendedAction"));
        assertEquals(List.of("Upper casing crack", "Corner scuff"), damagedResult.get("detectedIssues"));
        assertEquals(new BigDecimal("500.00"), damagedResult.get("damageCost"));
        DamageReport draft = (DamageReport) damagedResult.get("damageReport");
        assertNotNull(draft);
        assertTrue(draft.getAiDetected());
        assertEquals("AI_DRAFTED", draft.getStatus());
    }

    @Test
    void process7_mutualReviewAndReputationRecalculation() {
        ReviewService reviewService = new ReviewService(reviewRepository, bookingRepository, userRepository);

        UUID renterId = UUID.randomUUID();
        UUID lenderId = UUID.randomUUID();

        Booking booking = new Booking();
        booking.setBookingId(500L);
        booking.setRenterId(renterId);
        booking.setLenderId(lenderId);
        booking.setStatus("COMPLETED");

        User lender = new User();
        lender.setUserId(lenderId);
        lender.setRating(BigDecimal.ZERO);

        Review r1 = new Review();
        r1.setBookingId(500L);
        r1.setReviewerId(renterId);
        r1.setRevieweeId(lenderId);
        r1.setRating(new BigDecimal("5.0"));

        Review prior = new Review();
        prior.setRating(new BigDecimal("4.0"));

        when(bookingRepository.findById(500L)).thenReturn(Optional.of(booking));
        when(reviewRepository.findByBookingIdAndReviewerId(500L, renterId)).thenReturn(Optional.empty());
        when(reviewRepository.save(any(Review.class))).thenAnswer(inv -> inv.getArgument(0));
        when(reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(lenderId)).thenReturn(List.of(r1, prior));
        when(userRepository.findById(lenderId)).thenReturn(Optional.of(lender));

        reviewService.createReview(r1);
        assertEquals(new BigDecimal("4.50"), lender.getRating());
    }

    @Test
    void process8_itemImageControllerAcceptsJsonBodyAndMultipartUpload() throws Exception {
        ItemImageService imageService = new ItemImageService(itemImageRepository, itemRepository);
        ItemImageController controller = new ItemImageController(imageService);

        Item item = new Item();
        item.setItemId(99L);
        when(itemRepository.findById(99L)).thenReturn(Optional.of(item));
        when(itemImageRepository.save(any(ItemImage.class))).thenAnswer(inv -> inv.getArgument(0));

        String largeDataUrl = "data:image/jpeg;base64," + "A".repeat(20000);
        ItemImage fromBody = controller.addImageFromBody(99L, new ItemImageController.AddItemImageRequest(largeDataUrl, true));
        assertEquals(largeDataUrl, fromBody.getImageUrl());
        assertTrue(fromBody.getIsPrimary());

        MockMultipartFile file = new MockMultipartFile("file", "drill.jpg", "image/jpeg", new byte[] {1, 2, 3, 4});
        ItemImage fromMultipart = controller.uploadImageFile(99L, file, false);
        assertTrue(fromMultipart.getImageUrl().startsWith("data:image/jpeg;base64,"));
        assertFalse(fromMultipart.getIsPrimary());

        assertThrows(ResponseStatusException.class, () -> controller.addImageFromBody(99L, new ItemImageController.AddItemImageRequest("  ", false)));
    }

    @Test
    void process9_razorpayOrderCreationAndSignatureVerification() throws Exception {
        String testKeyId = "rzp_test_sample123";
        String testSecret = "secret_test_456";

        PaymentService razorpayService = new PaymentService(paymentRepository, bookingRepository, itemRepository) {
            @Override
            protected String resolveKeyId() {
                return testKeyId;
            }

            @Override
            protected String resolveKeySecret() {
                return testSecret;
            }

            @Override
            protected Order createOrderWithSdk(long amountInPaise, Long bookingId, String keyId, String keySecret) {
                try {
                    JSONObject json = new JSONObject();
                    json.put("id", "order_test_" + bookingId);
                    json.put("amount", amountInPaise);
                    json.put("currency", "INR");
                    return new Order(json);
                } catch (Exception ex) {
                    throw new RuntimeException(ex);
                }
            }
        };

        Booking booking = new Booking();
        booking.setBookingId(700L);
        booking.setItemId(12L);
        booking.setStatus("APPROVED");
        booking.setPrice(new BigDecimal("542"));
        booking.setSecurityDeposit(BigDecimal.ZERO);
        booking.setStartTime(Instant.parse("2026-12-06T10:00:00Z"));
        booking.setEndTime(Instant.parse("2026-12-06T11:00:00Z"));

        Item item = new Item();
        item.setItemId(12L);
        item.setQuantity(1);
        item.setAvailability(true);

        when(bookingRepository.findById(700L)).thenReturn(Optional.of(booking));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(itemRepository.findById(12L)).thenReturn(Optional.of(item));
        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> {
            Payment p = inv.getArgument(0);
            p.setPaymentId(88L);
            return p;
        });

        Map<String, Object> order = razorpayService.createRazorpayOrder(700L, 54200L);
        assertEquals("order_test_700", order.get("orderId"));
        assertEquals(54200L, ((Number) order.get("amount")).longValue());
        assertEquals(testKeyId, order.get("keyId"));
        assertFalse(order.containsKey("keySecret"));
        assertNotNull(order.get("breakdown"));

        // Invalid signature must be rejected
        assertThrows(ResponseStatusException.class, () ->
                razorpayService.verifyRazorpayPayment(700L, "order_test_700", "pay_test_1", "bad_signature", new BigDecimal("542")));

        // Valid HMAC-SHA256 signature computed with testSecret
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(testSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] hmacBytes = mac.doFinal("order_test_700|pay_test_1".getBytes(StandardCharsets.UTF_8));
        String validSignature = HexFormat.of().formatHex(hmacBytes);

        Map<String, Object> verified = razorpayService.verifyRazorpayPayment(
                700L, "order_test_700", "pay_test_1", validSignature, new BigDecimal("542"));
        assertEquals(true, verified.get("verified"));
        assertEquals("CONFIRMED", verified.get("bookingStatus"));
        assertEquals("PAID", verified.get("paymentStatus"));
        assertEquals("pay_test_1", verified.get("transactionId"));
        assertEquals("CONFIRMED", booking.getStatus());
        assertNotNull(booking.getPickupQrToken());
        assertFalse(item.getAvailability());
    }

    @Test
    void process10_itemEnrichmentStrictRazorpayAndLiveFilteringQuote() {
        ItemService enrichedItemService = new ItemService(itemRepository, itemImageRepository, userRepository);
        Item kettle = new Item();
        kettle.setItemId(15L);
        kettle.setItemName("Prestige Kettle");
        kettle.setLocation("Chennai");
        kettle.setRentalPrice(new BigDecimal("100"));
        kettle.setSecurityDeposit(new BigDecimal("500"));
        kettle.setQuantity(1);
        kettle.setAvailability(true);

        ItemImage primaryImg = new ItemImage();
        primaryImg.setImageId(19L);
        primaryImg.setImageUrl("https://example.com/kettle-1.jpg");
        primaryImg.setIsPrimary(true);

        ItemImage secondaryImg = new ItemImage();
        secondaryImg.setImageId(20L);
        secondaryImg.setImageUrl("https://example.com/kettle-2.jpg");
        secondaryImg.setIsPrimary(false);

        when(itemRepository.findById(15L)).thenReturn(Optional.of(kettle));
        when(itemImageRepository.findByItemItemIdOrderByIsPrimaryDescImageIdAsc(15L))
                .thenReturn(List.of(primaryImg, secondaryImg));

        Item fetched = enrichedItemService.get(15L);
        assertEquals("https://example.com/kettle-1.jpg", fetched.getImageUrl());
        assertEquals(List.of("https://example.com/kettle-1.jpg", "https://example.com/kettle-2.jpg"), fetched.getImageUrls());
        assertEquals(2, fetched.getImages().size());
        assertTrue(fetched.getImages().get(0).getIsPrimary());

        // Dynamic trust-based quote calculation (trustScore >= 90 gives 20% deposit discount)
        UUID trustedRenterId = UUID.randomUUID();
        User trustedRenter = new User();
        trustedRenter.setUserId(trustedRenterId);
        trustedRenter.setTrustScore(94);
        when(userRepository.findById(trustedRenterId)).thenReturn(Optional.of(trustedRenter));

        Map<String, Object> quote = enrichedItemService.calculateQuote(15L, 2, "SELF_PICKUP", trustedRenterId);
        assertEquals(new BigDecimal("200"), quote.get("baseRent"));
        assertEquals(20, quote.get("depositDiscountPercent"));
        assertEquals(new BigDecimal("400"), quote.get("securityDeposit")); // 500 - 20%
        assertEquals(new BigDecimal("10"), quote.get("platformFee"));
        assertEquals(new BigDecimal("610"), quote.get("totalPayable"));

        // Local dev fallback when Razorpay keys are unconfigured or placeholders (never throws 503)
        PaymentService unconfiguredService = new PaymentService(paymentRepository, bookingRepository, itemRepository) {
            @Override
            protected String resolveKeyId() {
                return "rzp_test_YourTestKeyIdHere";
            }

            @Override
            protected String resolveKeySecret() {
                return "YourTestKeySecretHere";
            }
        };

        Booking booking = new Booking();
        booking.setBookingId(701L);
        booking.setItemId(15L);
        booking.setStatus("APPROVED");
        booking.setPrice(new BigDecimal("553"));
        booking.setSecurityDeposit(BigDecimal.ZERO);
        booking.setStartTime(Instant.parse("2026-12-06T10:00:00Z"));
        booking.setEndTime(Instant.parse("2026-12-06T11:00:00Z"));
        when(bookingRepository.findById(701L)).thenReturn(Optional.of(booking));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(itemRepository.findById(15L)).thenReturn(Optional.of(kettle));
        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> {
            Payment p = inv.getArgument(0);
            p.setPaymentId(91L);
            return p;
        });

        Map<String, Object> devOrder = unconfiguredService.createRazorpayOrder(701L, 55300L);
        assertEquals(true, devOrder.get("devFallback"));
        assertTrue(String.valueOf(devOrder.get("orderId")).startsWith("order_dev_701_"));

        Map<String, Object> devVerified = unconfiguredService.verifyRazorpayPayment(
                701L,
                String.valueOf(devOrder.get("orderId")),
                "pay_dev_123",
                "dev_local_signature",
                new BigDecimal("553"));
        assertEquals(true, devVerified.get("verified"));
        assertEquals(true, devVerified.get("devFallback"));
        assertEquals("CONFIRMED", booking.getStatus());
    }

    @Test
    void process11_trustScoreCalculationAndOwnerEnrichment() {
        TrustScoreService trustService = new TrustScoreService(
                userRepository,
                bookingRepository,
                returnRepository,
                damageReportRepository,
                reviewRepository);

        UUID reliableUserId = UUID.randomUUID();
        User reliableUser = new User();
        reliableUser.setUserId(reliableUserId);
        reliableUser.setName("Arun");
        reliableUser.setTrustScore(85);

        Booking completedOnTime = new Booking();
        completedOnTime.setBookingId(800L);
        completedOnTime.setRenterId(reliableUserId);
        completedOnTime.setStatus("COMPLETED");
        completedOnTime.setEndTime(Instant.parse("2026-12-06T12:00:00Z"));

        Return timelyReturn = new Return();
        timelyReturn.setBookingId(800L);
        timelyReturn.setReturnDate(Instant.parse("2026-12-06T11:50:00Z"));

        Review goodReview = new Review();
        goodReview.setRating(new BigDecimal("5.0"));

        when(bookingRepository.findByRenterIdOrderByBookingIdDesc(reliableUserId)).thenReturn(List.of(completedOnTime));
        when(bookingRepository.findByLenderIdOrderByCreatedAtDesc(reliableUserId)).thenReturn(List.of());
        when(damageReportRepository.findByBookingIdIn(List.of(800L))).thenReturn(List.of());
        when(returnRepository.findByBookingIdIn(List.of(800L))).thenReturn(List.of(timelyReturn));
        when(reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(reliableUserId)).thenReturn(List.of(goodReview));
        when(userRepository.findById(reliableUserId)).thenReturn(Optional.of(reliableUser));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> positiveResult = trustService.recalculateAndSave(reliableUserId);
        // 85 baseline + 3 completed + 2 on-time + 2 positive review = 92
        assertEquals(92, positiveResult.get("trustScore"));
        assertEquals(92, reliableUser.getTrustScore());

        // Late + AI-damaged return + 1-star review lowers score
        UUID riskyUserId = UUID.randomUUID();
        User riskyUser = new User();
        riskyUser.setUserId(riskyUserId);
        riskyUser.setTrustScore(85);

        Booking lateDamagedBooking = new Booking();
        lateDamagedBooking.setBookingId(801L);
        lateDamagedBooking.setRenterId(riskyUserId);
        lateDamagedBooking.setStatus("RETURNED");
        lateDamagedBooking.setEndTime(Instant.parse("2026-12-06T12:00:00Z"));

        Return lateReturn = new Return();
        lateReturn.setBookingId(801L);
        lateReturn.setReturnDate(Instant.parse("2026-12-06T14:00:00Z"));

        DamageReport aiDamage = new DamageReport();
        aiDamage.setBookingId(801L);
        aiDamage.setStatus("AI_DRAFTED");
        aiDamage.setAiDetected(true);

        Review badReview = new Review();
        badReview.setRating(new BigDecimal("1.0"));

        when(bookingRepository.findByRenterIdOrderByBookingIdDesc(riskyUserId)).thenReturn(List.of(lateDamagedBooking));
        when(bookingRepository.findByLenderIdOrderByCreatedAtDesc(riskyUserId)).thenReturn(List.of());
        when(damageReportRepository.findByBookingIdIn(List.of(801L))).thenReturn(List.of(aiDamage));
        when(returnRepository.findByBookingIdIn(List.of(801L))).thenReturn(List.of(lateReturn));
        when(reviewRepository.findByRevieweeIdOrderByCreatedAtDesc(riskyUserId)).thenReturn(List.of(badReview));
        when(userRepository.findById(riskyUserId)).thenReturn(Optional.of(riskyUser));

        Map<String, Object> penaltyResult = trustService.recalculateAndSave(riskyUserId);
        // 85 baseline - 5 late - 10 damage - 4 low review = 66
        assertEquals(66, penaltyResult.get("trustScore"));
        assertEquals(66, riskyUser.getTrustScore());

        // Product details owner enrichment exposes owner trustScore
        ItemService ownerEnrichedItems = new ItemService(itemRepository, itemImageRepository, userRepository, trustService);
        Item drill = new Item();
        drill.setItemId(25L);
        drill.setOwnerId(reliableUserId);
        when(itemRepository.findById(25L)).thenReturn(Optional.of(drill));
        when(itemImageRepository.findByItemItemIdOrderByIsPrimaryDescImageIdAsc(25L)).thenReturn(List.of());
        when(userRepository.findById(reliableUserId)).thenReturn(Optional.of(reliableUser));

        Item enriched = ownerEnrichedItems.get(25L);
        assertNotNull(enriched.getOwner());
        assertEquals(92, enriched.getOwner().get("trustScore"));
    }

    @Test
    void process12_lenderBookingsIncludeRenterNameAndPhone() {
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);
        ReflectionTestUtils.setField(bookingService, "userRepository", userRepository);

        UUID lenderId = UUID.randomUUID();
        UUID renterId = UUID.randomUUID();

        Booking booking = new Booking();
        booking.setBookingId(900L);
        booking.setLenderId(lenderId);
        booking.setRenterId(renterId);
        booking.setStatus("REQUESTED");

        User renter = new User();
        renter.setUserId(renterId);
        renter.setName("SANJAY");
        renter.setMobile("7894561596");
        renter.setLocation("Chennai");
        renter.setTrustScore(95);

        User lender = new User();
        lender.setUserId(lenderId);
        lender.setName("SAN KING");

        when(bookingRepository.findByLenderIdOrderByCreatedAtDesc(lenderId)).thenReturn(List.of(booking));
        when(userRepository.findAllById(any())).thenReturn(List.of(renter, lender));

        List<Booking> result = bookingService.getByLender(lenderId);
        assertEquals(1, result.size());
        assertEquals("SANJAY", result.get(0).getRenterName());
        assertEquals("7894561596", result.get(0).getRenterPhone());
        assertEquals("Chennai", result.get(0).getRenterLocation());
        assertEquals(95, result.get(0).getRenterTrustScore());
        assertEquals("SAN KING", result.get(0).getLenderName());
    }

    @Test
    void process13_itemDeleteHandlesActiveBookingsHistoryAndCascadeImages() {
        ItemService itemService = new ItemService(itemRepository, itemImageRepository);
        ReflectionTestUtils.setField(itemService, "bookingRepository", bookingRepository);

        Item activeItem = new Item();
        activeItem.setItemId(5L);
        activeItem.setItemName("Digitek 500BH Camera Tripod");

        Booking activeBooking = new Booking();
        activeBooking.setBookingId(1L);
        activeBooking.setItemId(5L);
        activeBooking.setStatus("REQUESTED");

        when(itemRepository.findById(5L)).thenReturn(Optional.of(activeItem));
        when(bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(5L))).thenReturn(List.of(activeBooking));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> itemService.delete(5L));
        assertEquals(400, ex.getStatusCode().value());
        assertTrue(ex.getReason().contains("active or pending rental bookings"));
        verify(itemRepository, never()).deleteById(any());

        // Completed history only -> soft delete preserves booking/trust history
        Item historyItem = new Item();
        historyItem.setItemId(9L);
        historyItem.setItemName("Driller");
        historyItem.setAvailability(true);
        historyItem.setQuantity(1);

        Booking completed = new Booking();
        completed.setBookingId(4L);
        completed.setItemId(9L);
        completed.setStatus("COMPLETED");

        when(itemRepository.findById(9L)).thenReturn(Optional.of(historyItem));
        when(bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(9L))).thenReturn(List.of(completed));
        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> archivedRes = itemService.delete(9L);
        assertEquals(true, archivedRes.get("deleted"));
        assertEquals(true, archivedRes.get("archived"));
        assertTrue(historyItem.getIsDeleted());
        assertFalse(historyItem.getAvailability());
        verify(itemRepository, never()).deleteById(9L);

        // Zero bookings -> cleans up item_images and hard deletes item
        Item unusedItem = new Item();
        unusedItem.setItemId(12L);
        unusedItem.setItemName("Spare Cable");

        when(itemRepository.findById(12L)).thenReturn(Optional.of(unusedItem));
        when(bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(12L))).thenReturn(List.of());

        Map<String, Object> hardDeleteRes = itemService.delete(12L);
        assertEquals(true, hardDeleteRes.get("deleted"));
        assertEquals(false, hardDeleteRes.get("archived"));
        verify(itemImageRepository).deleteByItemItemId(12L);
        verify(itemRepository).deleteById(12L);
    }

    @Test
    void process14_aiInspectionTimeoutFallbackAndImageDownscaling() throws Exception {
        AtomicInteger timeoutCalls = new AtomicInteger();
        AiInspectionService aiService = new AiInspectionService(
                returnRepository, bookingRepository, damageReportRepository, notificationService, itemRepository) {
            @Override
            protected String resolveApiKey() {
                return "test-gemini-key";
            }

            @Override
            protected Map<String, Object> fetchImagePart(String imageUrl) {
                return Map.of("inline_data", Map.of("mime_type", "image/jpeg", "data", "AQID"));
            }

            @Override
            protected GeminiHttpResult sendGeminiGenerateContent(String model, String apiKey, String requestBody)
                    throws Exception {
                timeoutCalls.incrementAndGet();
                throw new SocketTimeoutException("Read timed out after 90000ms");
            }
        };

        Booking booking = new Booking();
        booking.setBookingId(910L);
        booking.setItemId(14L);
        booking.setRenterId(UUID.randomUUID());
        booking.setLenderId(UUID.randomUUID());
        booking.setSecurityDeposit(new BigDecimal("1000"));
        booking.setPickupPhotos(List.of("https://example.com/pickup.jpg"));

        Return ret = new Return();
        ret.setReturnId(91L);
        ret.setBookingId(910L);
        ret.setCondition("Good");
        ret.setReturnPhotos(List.of("https://example.com/return.jpg"));

        when(returnRepository.findById(91L)).thenReturn(Optional.of(ret));
        when(bookingRepository.findById(910L)).thenReturn(Optional.of(booking));
        when(damageReportRepository.findByBookingId(910L)).thenReturn(List.of());

        Map<String, Object> fallback = aiService.inspectReturnAsync(91L, null).get();
        assertEquals(1, timeoutCalls.get());
        assertEquals("LOCAL_HEURISTIC_FALLBACK", fallback.get("aiProvider"));
        assertEquals(true, fallback.get("fallbackUsed"));
        assertEquals(false, fallback.get("isDamaged"));
        assertEquals("READY_FOR_RELEASE", fallback.get("depositStatus"));
        assertTrue(String.valueOf(fallback.get("summary"))
                .contains("AI Vision inspection completed with local heuristic check due to timeout"));

        // Verify large 2400x1600 PNG is downscaled <= 1024px and JPEG-compressed
        BufferedImage oversized = new BufferedImage(2400, 1600, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
        ImageIO.write(oversized, "png", rawOut);
        AiInspectionService helper = new AiInspectionService(
                returnRepository, bookingRepository, damageReportRepository, notificationService, itemRepository);
        AiInspectionService.OptimizedImage optimized = helper.optimizeImageForGemini(rawOut.toByteArray(), "image/png");
        BufferedImage resized = ImageIO.read(new ByteArrayInputStream(optimized.bytes()));
        assertNotNull(resized);
        assertEquals("image/jpeg", optimized.mimeType());
        assertTrue(Math.max(resized.getWidth(), resized.getHeight()) <= 1024);
    }

    @Test
    void process15_timeSlotOverlapBlocksDoubleBookingAndAutoRejectsOnlyOverlappingPending() {
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);

        UUID ownerId = UUID.randomUUID();
        UUID renter1 = UUID.randomUUID();
        UUID renter2 = UUID.randomUUID();
        UUID renter3 = UUID.randomUUID();

        Item kettle = new Item();
        kettle.setItemId(77L);
        kettle.setOwnerId(ownerId);
        kettle.setItemName("Prestige 1.0L Stainless Steel Electric Kettle");
        kettle.setQuantity(1);
        kettle.setAvailability(true);
        kettle.setRentalPrice(new BigDecimal("100"));
        kettle.setSecurityDeposit(new BigDecimal("300"));

        Instant slotStart = Instant.parse("2026-12-07T11:30:00Z"); // 17:00 IST
        Instant slotEnd = Instant.parse("2026-12-07T13:30:00Z");   // 19:00 IST

        when(itemRepository.findById(77L)).thenReturn(Optional.of(kettle));

        // 1. Confirmed/active overlap returns 400 Bad Request
        Booking blocked = new Booking();
        blocked.setItemId(77L);
        blocked.setRenterId(renter1);
        blocked.setStartTime(slotStart);
        blocked.setEndTime(slotEnd);
        when(bookingRepository.countOverlappingBookings(77L, slotStart, slotEnd)).thenReturn(1L);

        ResponseStatusException activeConflictEx = assertThrows(
                ResponseStatusException.class,
                () -> bookingService.createBooking(blocked));
        assertEquals(400, activeConflictEx.getStatusCode().value());
        assertTrue(activeConflictEx.getReason().contains("already booked for the selected time slot"));

        // 2. Same renter duplicate pending request for overlapping window returns 400 Bad Request
        when(bookingRepository.countOverlappingBookings(77L, slotStart, slotEnd)).thenReturn(0L);
        when(bookingRepository.countOverlappingRenterPendingBookings(77L, renter1, slotStart, slotEnd)).thenReturn(1L);

        ResponseStatusException dupPendingEx = assertThrows(
                ResponseStatusException.class,
                () -> bookingService.createBooking(blocked));
        assertEquals(400, dupPendingEx.getStatusCode().value());
        assertTrue(dupPendingEx.getReason().contains("already have a pending request"));

        // 3. Approving Booking #12 auto-rejects overlapping Booking #11 with slot time notification,
        //    while preserving non-overlapping Booking #13 for another time window
        Booking approving = new Booking();
        approving.setBookingId(12L);
        approving.setItemId(77L);
        approving.setRenterId(renter1);
        approving.setLenderId(ownerId);
        approving.setStartTime(slotStart);
        approving.setEndTime(slotEnd);
        approving.setStatus("REQUESTED");

        Booking overlappingPending = new Booking();
        overlappingPending.setBookingId(11L);
        overlappingPending.setItemId(77L);
        overlappingPending.setRenterId(renter2);
        overlappingPending.setLenderId(ownerId);
        overlappingPending.setStartTime(slotStart);
        overlappingPending.setEndTime(slotEnd);
        overlappingPending.setStatus("REQUESTED");

        Booking nonOverlappingPending = new Booking();
        nonOverlappingPending.setBookingId(13L);
        nonOverlappingPending.setItemId(77L);
        nonOverlappingPending.setRenterId(renter3);
        nonOverlappingPending.setLenderId(ownerId);
        nonOverlappingPending.setStartTime(Instant.parse("2026-12-08T05:30:00Z"));
        nonOverlappingPending.setEndTime(Instant.parse("2026-12-08T07:30:00Z"));
        nonOverlappingPending.setStatus("REQUESTED");

        when(bookingRepository.findById(12L)).thenReturn(Optional.of(approving));
        when(bookingRepository.findByItemIdAndStatusAndBookingIdNot(77L, "REQUESTED", 12L))
                .thenReturn(List.of(overlappingPending, nonOverlappingPending));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));

        Booking approved = bookingService.updateStatus(12L, "APPROVED");
        assertEquals("APPROVED", approved.getStatus());
        assertEquals("REJECTED", overlappingPending.getStatus());
        assertTrue(overlappingPending.getRejectionReason().contains("17:00"));
        assertTrue(overlappingPending.getRejectionReason().contains("19:00"));
        assertEquals("REQUESTED", nonOverlappingPending.getStatus());
        assertNull(nonOverlappingPending.getRejectionReason());
    }

    @Test
    void process15_damageClaimLifecycleGuardsAndWithdraw() {
        DamageReportService claimService = new DamageReportService(damageReportRepository);
        ReflectionTestUtils.setField(claimService, "bookingRepository", bookingRepository);
        ReflectionTestUtils.setField(claimService, "itemRepository", itemRepository);
        ReflectionTestUtils.setField(claimService, "notificationService", notificationService);

        UUID lenderId = UUID.randomUUID();
        UUID renterId = UUID.randomUUID();
        UUID strangerId = UUID.randomUUID();

        Item item = new Item();
        item.setItemId(50L);
        item.setItemName("Mirrorless Camera");
        item.setAvailability(true);

        Booking booking = new Booking();
        booking.setBookingId(501L);
        booking.setItemId(50L);
        booking.setLenderId(lenderId);
        booking.setRenterId(renterId);
        booking.setStatus("RETURNED");
        booking.setSecurityDeposit(new BigDecimal("1000"));

        DamageReport req = new DamageReport();
        req.setBookingId(501L);
        req.setDamageDescription("Lens scratch");
        req.setClaimedAmount(new BigDecimal("400"));

        when(bookingRepository.findById(501L)).thenReturn(Optional.of(booking));

        // 1. Non-lender cannot file claim
        ResponseStatusException nonLenderEx = assertThrows(
                ResponseStatusException.class,
                () -> claimService.create(req, strangerId));
        assertEquals(403, nonLenderEx.getStatusCode().value());

        // 2. Lender creates claim -> PENDING, booking DAMAGE_CLAIMED, item unavailable
        when(damageReportRepository.findByBookingId(501L)).thenReturn(List.of());
        when(damageReportRepository.save(any(DamageReport.class))).thenAnswer(inv -> {
            DamageReport d = inv.getArgument(0);
            d.setDamageId(900L);
            return d;
        });
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(itemRepository.findById(50L)).thenReturn(Optional.of(item));
        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));

        DamageReport created = claimService.create(req, lenderId);
        assertEquals("PENDING", created.getStatus());
        assertEquals("DAMAGE_CLAIMED", booking.getStatus());
        assertTrue(Boolean.TRUE.equals(booking.getHasClaim()));
        assertFalse(Boolean.TRUE.equals(item.getAvailability()));

        // 3. Duplicate active claim rejected with 409
        ResponseStatusException dupEx = assertThrows(
                ResponseStatusException.class,
                () -> claimService.create(req, lenderId));
        assertEquals(409, dupEx.getStatusCode().value());

        // 4. Withdraw succeeds while PENDING -> restores booking COMPLETED & deposit REFUNDED
        when(damageReportRepository.findById(900L)).thenReturn(Optional.of(created));
        DamageReport withdrawn = claimService.withdrawClaim(900L, lenderId);
        assertEquals("WITHDRAWN", withdrawn.getStatus());
        assertEquals("COMPLETED", booking.getStatus());
        assertEquals("REFUNDED", booking.getDepositStatus());
        assertFalse(Boolean.TRUE.equals(booking.getHasClaim()));

        // 5. Borrower response allowed only for renter; moves PENDING -> UNDER_REVIEW and blocks withdraw
        created.setStatus("PENDING");
        ResponseStatusException badResponder = assertThrows(
                ResponseStatusException.class,
                () -> claimService.submitBorrowerResponse(900L, lenderId, "Not me", List.of()));
        assertEquals(403, badResponder.getStatusCode().value());

        DamageReport responded = claimService.submitBorrowerResponse(
                900L, renterId, "Scratch was pre-existing", List.of("https://img.test/1.jpg"));
        assertEquals("Scratch was pre-existing", responded.getBorrowerResponse());
        assertNotNull(responded.getBorrowerRespondedAt());
        assertEquals("UNDER_REVIEW", responded.getStatus());

        ResponseStatusException withdrawErr = assertThrows(
                ResponseStatusException.class,
                () -> claimService.withdrawClaim(900L, lenderId));
        assertEquals(409, withdrawErr.getStatusCode().value());
    }

    @Test
    void process16_adminResolutionPayoutsAndServerGuards() {
        PayoutService payoutService = new PayoutService(payoutRepository, paymentRepository);
        ReflectionTestUtils.setField(payoutService, "notificationService", notificationService);
        AdminService adminService = new AdminService(
                damageReportRepository,
                bookingRepository,
                itemRepository,
                userRepository,
                returnRepository,
                payoutRepository,
                paymentRepository,
                adminAuditLogRepository,
                payoutService,
                notificationService);

        UUID lenderId = UUID.randomUUID();
        UUID renterId = UUID.randomUUID();
        UUID adminId = UUID.randomUUID();

        Item item = new Item();
        item.setItemId(60L);
        item.setItemName("DJI Drone");
        item.setSecurityDeposit(new BigDecimal("1000"));
        item.setAvailability(false);

        Booking booking = new Booking();
        booking.setBookingId(601L);
        booking.setItemId(60L);
        booking.setLenderId(lenderId);
        booking.setRenterId(renterId);
        booking.setStatus("DAMAGE_CLAIMED");
        booking.setHasClaim(true);
        booking.setPrice(new BigDecimal("500"));
        booking.setSecurityDeposit(new BigDecimal("1000"));

        DamageReport claim = new DamageReport();
        claim.setDamageId(950L);
        claim.setBookingId(601L);
        claim.setStatus("UNDER_REVIEW");
        claim.setClaimedAmount(new BigDecimal("400"));

        when(damageReportRepository.findById(950L)).thenReturn(Optional.of(claim));
        when(bookingRepository.findById(601L)).thenReturn(Optional.of(booking));
        when(itemRepository.findById(60L)).thenReturn(Optional.of(item));

        // 1. Approved amount > deposit rejected with 400
        ResponseStatusException overDeposit = assertThrows(
                ResponseStatusException.class,
                () -> adminService.resolveClaim(950L, adminId, "APPROVED", new BigDecimal("1500"), "Too high", true));
        assertEquals(400, overDeposit.getStatusCode().value());

        // 2. Partial approval updates booking deposit tracking, creates payouts, writes audit log
        when(damageReportRepository.save(any(DamageReport.class))).thenAnswer(inv -> inv.getArgument(0));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(bookingRepository.findByItemId(60L)).thenReturn(List.of(booking));
        when(itemRepository.save(any(Item.class))).thenAnswer(inv -> inv.getArgument(0));
        when(payoutRepository.findByBookingIdAndType(any(), any())).thenReturn(Optional.empty());
        when(payoutRepository.save(any(Payout.class))).thenAnswer(inv -> {
            Payout p = inv.getArgument(0);
            if (p.getPayoutId() == null) p.setPayoutId(1L);
            return p;
        });
        when(adminAuditLogRepository.save(any(AdminAuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> resolved = adminService.resolveClaim(
                950L, adminId, "PARTIALLY_APPROVED", new BigDecimal("350"), "Minor scuff repair", true);
        assertEquals("PARTIALLY_APPROVED", claim.getStatus());
        assertEquals("RETURNED", booking.getStatus());
        assertEquals("PARTIALLY_DEDUCTED", booking.getDepositStatus());
        assertEquals(new BigDecimal("350"), booking.getDeductedAmount());
        assertEquals(new BigDecimal("650"), booking.getRefundedAmount());
        assertTrue(Boolean.TRUE.equals(item.getAvailability()));
        verify(payoutRepository, times(3)).save(any(Payout.class)); // RENT_PAYOUT + DAMAGE_PAYOUT + DEPOSIT_REFUND
        verify(adminAuditLogRepository, times(1)).save(any(AdminAuditLog.class));
        assertNotNull(resolved.get("claim"));

        // 3. Mark payout sent mirrors Payment(DAMAGE) and sets SENT
        Payout damagePayout = new Payout();
        damagePayout.setPayoutId(77L);
        damagePayout.setBookingId(601L);
        damagePayout.setRecipientId(lenderId);
        damagePayout.setType("LENDER_DAMAGE");
        damagePayout.setAmount(new BigDecimal("350"));
        damagePayout.setStatus("PENDING");

        when(payoutRepository.findById(77L)).thenReturn(Optional.of(damagePayout));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        Payout sent = adminService.markPayoutSent(77L, adminId, "UTR9988", "Paid via IMPS");
        assertEquals("SENT", sent.getStatus());
        assertEquals("UTR9988", sent.getReferenceNo());
        ArgumentCaptor<Payment> paymentCap = ArgumentCaptor.forClass(Payment.class);
        verify(paymentRepository).save(paymentCap.capture());
        assertEquals("DAMAGE", paymentCap.getValue().getPaymentType());
        assertEquals("COMPLETED", paymentCap.getValue().getPaymentStatus());

        // 4. BookingService.completeReturn blocks bookings with open claims
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);
        ReflectionTestUtils.setField(bookingService, "payoutService", payoutService);
        ReflectionTestUtils.setField(bookingService, "payoutRepository", payoutRepository);
        ReflectionTestUtils.setField(bookingService, "reviewRepository", reviewRepository);
        Booking disputedBooking = new Booking();
        disputedBooking.setBookingId(602L);
        disputedBooking.setStatus("DAMAGE_CLAIMED");
        disputedBooking.setHasClaim(true);
        when(bookingRepository.findById(602L)).thenReturn(Optional.of(disputedBooking));
        ResponseStatusException returnBlocked = assertThrows(
                ResponseStatusException.class,
                () -> bookingService.completeReturn(602L, true));
        assertEquals(409, returnBlocked.getStatusCode().value());

        // 5. ItemService.update blocks relisting while item has open DAMAGE_CLAIMED booking
        ItemService itemService = new ItemService(itemRepository);
        ReflectionTestUtils.setField(itemService, "bookingRepository", bookingRepository);
        Item disputedItem = new Item();
        disputedItem.setItemId(61L);
        disputedItem.setAvailability(false);
        Item patch = new Item();
        patch.setAvailability(true);
        when(itemRepository.findById(61L)).thenReturn(Optional.of(disputedItem));
        when(bookingRepository.findByItemIdInOrderByCreatedAtDesc(List.of(61L))).thenReturn(List.of(disputedBooking));
        ResponseStatusException relistBlocked = assertThrows(
                ResponseStatusException.class,
                () -> itemService.update(61L, patch));
        assertEquals(409, relistBlocked.getStatusCode().value());
    }

    @Test
    void process18_borrowerDamageClaimResponseAliasesAndFiles() throws Exception {
        DamageReportService damageService = new DamageReportService(damageReportRepository);
        ReflectionTestUtils.setField(damageService, "bookingRepository", bookingRepository);
        ReflectionTestUtils.setField(damageService, "notificationService", notificationService);
        ReflectionTestUtils.setField(damageService, "itemRepository", itemRepository);
        DamageReportController controller = new DamageReportController(damageService);

        UUID renterId = UUID.randomUUID();
        UUID lenderId = UUID.randomUUID();

        Booking booking = new Booking();
        booking.setBookingId(701L);
        booking.setRenterId(renterId);
        booking.setLenderId(lenderId);

        DamageReport pendingClaim = new DamageReport();
        pendingClaim.setDamageId(31L);
        pendingClaim.setBookingId(701L);
        pendingClaim.setStatus("PENDING");

        when(damageReportRepository.findById(31L)).thenReturn(Optional.of(pendingClaim));
        when(bookingRepository.findById(701L)).thenReturn(Optional.of(booking));
        when(damageReportRepository.save(any(DamageReport.class))).thenAnswer(inv -> inv.getArgument(0));

        // Supports borrowerResponse / borrowerPhotos alias payload and transitions PENDING -> UNDER_REVIEW
        DamageReport updated = controller.submitBorrowerResponse(
                31L,
                Map.of(
                        "borrowerResponse", "Scratch was already present on the lid before pickup.",
                        "borrowerPhotos", List.of("https://example.com/ev1.jpg", "https://example.com/ev2.jpg")),
                null);
        assertEquals("UNDER_REVIEW", updated.getStatus());
        assertEquals("Scratch was already present on the lid before pickup.", updated.getBorrowerResponse());
        assertEquals(List.of("https://example.com/ev1.jpg", "https://example.com/ev2.jpg"), updated.getBorrowerPhotos());

        // Supports multipart upload with responseText + 2 image files
        pendingClaim.setStatus("PENDING");
        MockMultipartFile f1 = new MockMultipartFile("files", "p1.jpg", "image/jpeg", new byte[] {1, 2, 3});
        MockMultipartFile f2 = new MockMultipartFile("files", "p2.jpg", "image/jpeg", new byte[] {4, 5, 6});
        DamageReport multipartUpdated = controller.submitBorrowerResponseMultipart(
                31L, null, null, "Attached two pickup comparison photos.", null, null, List.of(f1, f2), null);
        assertEquals("UNDER_REVIEW", multipartUpdated.getStatus());
        assertEquals("Attached two pickup comparison photos.", multipartUpdated.getBorrowerResponse());
        assertEquals(2, multipartUpdated.getBorrowerPhotos().size());
        assertTrue(multipartUpdated.getBorrowerPhotos().get(0).startsWith("data:image/jpeg;base64,"));
    }

    @Test
    void process19_overtimeReturnDetectionDepositDeductionAndPayoutSettlement() {
        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);
        PayoutService payoutService = new PayoutService(payoutRepository, paymentRepository);
        ReflectionTestUtils.setField(bookingService, "payoutService", payoutService);
        ReflectionTestUtils.setField(bookingService, "payoutRepository", payoutRepository);
        ReflectionTestUtils.setField(bookingService, "reviewRepository", reviewRepository);

        ReturnService returnService = new ReturnService(returnRepository, bookingRepository);
        ReflectionTestUtils.setField(returnService, "bookingService", bookingService);
        ReflectionTestUtils.setField(returnService, "notificationService", notificationService);

        TrustScoreService trustService = new TrustScoreService(
                userRepository, bookingRepository, returnRepository, damageReportRepository, reviewRepository);
        ReflectionTestUtils.setField(returnService, "trustScoreService", trustService);

        UUID lenderId = UUID.randomUUID();
        UUID renterId = UUID.randomUUID();

        Item drill = new Item();
        drill.setItemId(88L);
        drill.setOwnerId(lenderId);
        drill.setRentalPrice(new BigDecimal("100.00"));
        drill.setSecurityDeposit(new BigDecimal("500.00"));
        drill.setQuantity(1);
        when(itemRepository.findById(88L)).thenReturn(Optional.of(drill));

        Instant start = Instant.parse("2026-12-08T10:00:00Z");
        Instant end = Instant.parse("2026-12-08T12:00:00Z");

        // 1. Within 15-minute grace period -> no overtime charge
        Booking graceBooking = new Booking();
        graceBooking.setBookingId(801L);
        graceBooking.setItemId(88L);
        graceBooking.setLenderId(lenderId);
        graceBooking.setRenterId(renterId);
        graceBooking.setStartTime(start);
        graceBooking.setEndTime(end);
        graceBooking.setPrice(new BigDecimal("100.00"));
        graceBooking.setSecurityDeposit(new BigDecimal("500.00"));
        graceBooking.setStatus("ACTIVE");

        when(bookingRepository.findById(801L)).thenReturn(Optional.of(graceBooking));
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(returnRepository.findByBookingId(801L)).thenReturn(Optional.empty());
        when(returnRepository.save(any(Return.class))).thenAnswer(inv -> inv.getArgument(0));
        when(damageReportRepository.findByBookingId(801L)).thenReturn(List.of());
        when(payoutRepository.save(any(Payout.class))).thenAnswer(inv -> inv.getArgument(0));

        Return graceReturn = new Return();
        graceReturn.setBookingId(801L);
        graceReturn.setReturnDate(end.plus(15, ChronoUnit.MINUTES));
        returnService.create(graceReturn);

        assertEquals(0, graceBooking.getOvertimeMinutes());
        assertEquals(0, BigDecimal.ZERO.compareTo(graceBooking.getOvertimeFee()));
        assertEquals(0, BigDecimal.ZERO.compareTo(graceBooking.getOvertimeBalanceDue()));

        Booking settledGrace = bookingService.completeReturn(801L, true);
        assertEquals("REFUNDED", settledGrace.getDepositStatus());
        assertEquals(0, new BigDecimal("500.00").compareTo(settledGrace.getRefundedAmount()));

        // 2. Overtime 75 minutes late -> 2 billed hours * 100 = 200 deducted from 500 deposit, 300 refunded
        Booking lateBooking = new Booking();
        lateBooking.setBookingId(802L);
        lateBooking.setItemId(88L);
        lateBooking.setLenderId(lenderId);
        lateBooking.setRenterId(renterId);
        lateBooking.setStartTime(start);
        lateBooking.setEndTime(end);
        lateBooking.setPrice(new BigDecimal("200.00"));
        lateBooking.setSecurityDeposit(new BigDecimal("500.00"));
        lateBooking.setStatus("ACTIVE");

        Return lateReturn = new Return();
        lateReturn.setBookingId(802L);
        lateReturn.setReturnDate(end.plus(75, ChronoUnit.MINUTES));

        when(bookingRepository.findById(802L)).thenReturn(Optional.of(lateBooking));
        when(returnRepository.findByBookingId(802L)).thenReturn(Optional.empty(), Optional.of(lateReturn));
        when(damageReportRepository.findByBookingId(802L)).thenReturn(List.of());

        User renter = new User();
        renter.setUserId(renterId);
        renter.setTrustScore(90);
        when(userRepository.findById(renterId)).thenReturn(Optional.of(renter));
        when(bookingRepository.findByRenterIdOrderByBookingIdDesc(renterId)).thenReturn(List.of(lateBooking));
        when(returnRepository.findByBookingIdIn(List.of(802L))).thenReturn(List.of(lateReturn));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        returnService.create(lateReturn);

        assertEquals(75, lateBooking.getOvertimeMinutes());
        assertEquals(0, new BigDecimal("200.00").compareTo(lateBooking.getOvertimeFee()));
        assertEquals(0, BigDecimal.ZERO.compareTo(lateBooking.getOvertimeBalanceDue()));
        assertEquals(0, new BigDecimal("200.00").compareTo(lateBooking.getDeductedAmount()));
        assertEquals(0, new BigDecimal("300.00").compareTo(lateBooking.getRefundedAmount()));
        // Base 85 - 5 late return penalty = 80
        assertEquals(80, renter.getTrustScore());

        Booking settledLate = bookingService.completeReturn(802L, true);
        assertEquals("COMPLETED", settledLate.getStatus());
        assertEquals("PARTIALLY_DEDUCTED", settledLate.getDepositStatus());
        assertEquals(0, new BigDecimal("200.00").compareTo(settledLate.getDeductedAmount()));
        assertEquals(0, new BigDecimal("300.00").compareTo(settledLate.getRefundedAmount()));

        ArgumentCaptor<Payout> payoutCaptor = ArgumentCaptor.forClass(Payout.class);
        verify(payoutRepository, atLeast(2)).save(payoutCaptor.capture());
        List<Payout> savedPayouts = payoutCaptor.getAllValues();
        assertTrue(savedPayouts.stream().anyMatch(p ->
                "LENDER_RENT".equals(p.getType()) && new BigDecimal("400.00").compareTo(p.getAmount()) == 0));
        assertTrue(savedPayouts.stream().anyMatch(p ->
                "BORROWER_DEPOSIT_REFUND".equals(p.getType()) && new BigDecimal("300.00").compareTo(p.getAmount()) == 0));

        // 3. Excess overtime fee exceeding deposit records balance due and forfeits deposit
        Booking heavyOvertimeBooking = new Booking();
        heavyOvertimeBooking.setBookingId(803L);
        heavyOvertimeBooking.setItemId(88L);
        heavyOvertimeBooking.setLenderId(lenderId);
        heavyOvertimeBooking.setRenterId(renterId);
        heavyOvertimeBooking.setStartTime(start);
        heavyOvertimeBooking.setEndTime(end);
        heavyOvertimeBooking.setPrice(new BigDecimal("100.00"));
        heavyOvertimeBooking.setSecurityDeposit(new BigDecimal("250.00"));
        heavyOvertimeBooking.setReturnedAt(end.plus(190, ChronoUnit.MINUTES)); // 4 hrs * 100 = 400
        when(bookingRepository.findById(803L)).thenReturn(Optional.of(heavyOvertimeBooking));
        when(returnRepository.findByBookingId(803L)).thenReturn(Optional.empty());
        when(damageReportRepository.findByBookingId(803L)).thenReturn(List.of());

        Booking settledHeavy = bookingService.completeReturn(803L, true);
        assertEquals(190, settledHeavy.getOvertimeMinutes());
        assertEquals(0, new BigDecimal("400.00").compareTo(settledHeavy.getOvertimeFee()));
        assertEquals(0, new BigDecimal("250.00").compareTo(settledHeavy.getDeductedAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(settledHeavy.getRefundedAmount()));
        assertEquals(0, new BigDecimal("150.00").compareTo(settledHeavy.getOvertimeBalanceDue()));
        assertEquals("FORWARDED_TO_LENDER", settledHeavy.getDepositStatus());
    }

    @Test
    void process20_directCleanRefundAndDamageClaimHoldAndAdminSettlement() {
        PayoutService payoutService = new PayoutService(payoutRepository, paymentRepository);
        ReflectionTestUtils.setField(payoutService, "damageReportRepository", damageReportRepository);
        ReflectionTestUtils.setField(payoutService, "notificationService", notificationService);

        BookingService bookingService = new BookingService(
                bookingRepository, itemRepository, returnRepository,
                damageReportRepository, paymentRepository, notificationService);
        ReflectionTestUtils.setField(bookingService, "payoutService", payoutService);
        ReflectionTestUtils.setField(bookingService, "payoutRepository", payoutRepository);
        ReflectionTestUtils.setField(bookingService, "reviewRepository", reviewRepository);

        DamageReportService damageService = new DamageReportService(damageReportRepository);
        ReflectionTestUtils.setField(damageService, "bookingRepository", bookingRepository);
        ReflectionTestUtils.setField(damageService, "itemRepository", itemRepository);
        ReflectionTestUtils.setField(damageService, "payoutService", payoutService);
        ReflectionTestUtils.setField(damageService, "notificationService", notificationService);

        AdminService adminService = new AdminService(
                damageReportRepository,
                bookingRepository,
                itemRepository,
                userRepository,
                returnRepository,
                payoutRepository,
                paymentRepository,
                adminAuditLogRepository,
                payoutService,
                notificationService);

        UUID lenderId = UUID.randomUUID();
        UUID renterId = UUID.randomUUID();
        UUID adminId = UUID.randomUUID();

        // 1. Clean return directly initiates BORROWER_DEPOSIT_REFUND (SENT) without pre-refund admin approval
        Booking cleanBooking = new Booking();
        cleanBooking.setBookingId(901L);
        cleanBooking.setItemId(91L);
        cleanBooking.setLenderId(lenderId);
        cleanBooking.setRenterId(renterId);
        cleanBooking.setPrice(new BigDecimal("200.00"));
        cleanBooking.setSecurityDeposit(new BigDecimal("600.00"));
        cleanBooking.setHeldDepositAmount(new BigDecimal("600.00"));
        cleanBooking.setEndTime(Instant.now().plus(1, ChronoUnit.HOURS));
        cleanBooking.setStatus("RETURNED");

        when(bookingRepository.findById(901L)).thenReturn(Optional.of(cleanBooking));
        when(damageReportRepository.findByBookingId(901L)).thenReturn(List.of());
        when(returnRepository.findByBookingId(901L)).thenReturn(Optional.empty());
        when(bookingRepository.save(any(Booking.class))).thenAnswer(inv -> inv.getArgument(0));
        when(payoutRepository.findByBookingIdAndType(any(), any())).thenReturn(Optional.empty());
        when(payoutRepository.save(any(Payout.class))).thenAnswer(inv -> inv.getArgument(0));
        when(paymentRepository.findByBookingId(901L)).thenReturn(List.of());
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> inv.getArgument(0));

        Booking settledClean = bookingService.completeReturn(901L, true);
        assertEquals("COMPLETED", settledClean.getStatus());
        assertEquals("REFUNDED", settledClean.getDepositStatus());
        assertEquals(0, BigDecimal.ZERO.compareTo(settledClean.getHeldDepositAmount()));

        ArgumentCaptor<Payout> cleanPayoutCap = ArgumentCaptor.forClass(Payout.class);
        verify(payoutRepository, atLeast(2)).save(cleanPayoutCap.capture());
        assertTrue(cleanPayoutCap.getAllValues().stream().anyMatch(p ->
                Long.valueOf(901L).equals(p.getBookingId())
                        && "BORROWER_DEPOSIT_REFUND".equals(p.getType())
                        && "SENT".equals(p.getStatus())
                        && "AUTO-RFD-901".equals(p.getReferenceNo())
                        && new BigDecimal("600.00").compareTo(p.getAmount()) == 0));

        // 2. Owner raises damage claim -> sets ON_HOLD, records heldDepositAmount, and blocks release
        Booking claimBooking = new Booking();
        claimBooking.setBookingId(902L);
        claimBooking.setItemId(92L);
        claimBooking.setLenderId(lenderId);
        claimBooking.setRenterId(renterId);
        claimBooking.setPrice(new BigDecimal("250.00"));
        claimBooking.setSecurityDeposit(new BigDecimal("800.00"));
        claimBooking.setHeldDepositAmount(new BigDecimal("800.00"));
        claimBooking.setStatus("RETURNED");

        DamageReport claimReq = new DamageReport();
        claimReq.setBookingId(902L);
        claimReq.setDamageDescription("Cracked casing");
        claimReq.setClaimedAmount(new BigDecimal("500.00"));

        when(bookingRepository.findById(902L)).thenReturn(Optional.of(claimBooking));
        when(damageReportRepository.findByBookingId(902L)).thenReturn(List.of());
        when(damageReportRepository.save(any(DamageReport.class))).thenAnswer(inv -> {
            DamageReport d = inv.getArgument(0);
            if (d.getDamageId() == null) d.setDamageId(991L);
            return d;
        });

        DamageReport openedClaim = damageService.create(claimReq, lenderId);
        assertEquals("PENDING", openedClaim.getStatus());
        assertEquals("DAMAGE_CLAIMED", claimBooking.getStatus());
        assertEquals("ON_HOLD", claimBooking.getDepositStatus());
        assertEquals(0, new BigDecimal("800.00").compareTo(claimBooking.getHeldDepositAmount()));
        assertTrue(Boolean.TRUE.equals(claimBooking.getHasClaim()));

        ResponseStatusException blockedCleanRelease = assertThrows(
                ResponseStatusException.class,
                () -> payoutService.createCleanReturnPayouts(claimBooking));
        assertEquals(409, blockedCleanRelease.getStatusCode().value());

        // 3. Admin rejects claim -> clears hold and directly releases full held deposit refund
        when(damageReportRepository.findById(991L)).thenReturn(Optional.of(openedClaim));
        when(itemRepository.findById(92L)).thenReturn(Optional.empty());
        when(adminAuditLogRepository.save(any(AdminAuditLog.class))).thenAnswer(inv -> inv.getArgument(0));
        openedClaim.setStatus("PENDING");
        when(damageReportRepository.findByBookingId(902L)).thenReturn(List.of(openedClaim));

        adminService.resolveClaim(991L, adminId, "REJECTED", BigDecimal.ZERO, "No damage found", true);
        assertEquals("REJECTED", openedClaim.getStatus());
        assertFalse(Boolean.TRUE.equals(claimBooking.getHasClaim()));
        assertEquals("REFUNDED", claimBooking.getDepositStatus());
        assertEquals(0, BigDecimal.ZERO.compareTo(claimBooking.getHeldDepositAmount()));
        assertEquals(0, new BigDecimal("800.00").compareTo(claimBooking.getRefundedAmount()));
    }

    @Test
    void process21_adminListClaimsAndPayoutsBatchQueriesWithoutNPlusOne() {
        PayoutService payoutService = new PayoutService(payoutRepository, paymentRepository);
        AdminService adminService = new AdminService(
                damageReportRepository,
                bookingRepository,
                itemRepository,
                userRepository,
                returnRepository,
                payoutRepository,
                paymentRepository,
                adminAuditLogRepository,
                payoutService,
                notificationService);

        UUID lenderId = UUID.randomUUID();
        UUID renter1 = UUID.randomUUID();
        UUID renter2 = UUID.randomUUID();

        User lender = new User();
        lender.setUserId(lenderId);
        lender.setName("Lender One");

        User b1User = new User();
        b1User.setUserId(renter1);
        b1User.setName("Borrower A");

        User b2User = new User();
        b2User.setUserId(renter2);
        b2User.setName("Borrower B");

        Item item1 = new Item();
        item1.setItemId(10L);
        item1.setItemName("Canon EOS Camera");
        item1.setSecurityDeposit(new BigDecimal("1000"));

        Booking booking1 = new Booking();
        booking1.setBookingId(1001L);
        booking1.setItemId(10L);
        booking1.setLenderId(lenderId);
        booking1.setRenterId(renter1);
        booking1.setSecurityDeposit(new BigDecimal("1000"));
        booking1.setHeldDepositAmount(new BigDecimal("1000"));

        Booking booking2 = new Booking();
        booking2.setBookingId(1002L);
        booking2.setItemId(10L);
        booking2.setLenderId(lenderId);
        booking2.setRenterId(renter2);
        booking2.setSecurityDeposit(new BigDecimal("1000"));
        booking2.setHeldDepositAmount(new BigDecimal("1000"));

        DamageReport claim1 = new DamageReport();
        claim1.setDamageId(501L);
        claim1.setBookingId(1001L);
        claim1.setStatus("PENDING");

        DamageReport claim2 = new DamageReport();
        claim2.setDamageId(502L);
        claim2.setBookingId(1002L);
        claim2.setStatus("UNDER_REVIEW");

        when(damageReportRepository.findAllByOrderByReportedAtDesc()).thenReturn(List.of(claim1, claim2));
        when(bookingRepository.findAllById(any())).thenReturn(List.of(booking1, booking2));
        when(itemRepository.findAllById(any())).thenReturn(List.of(item1));
        when(userRepository.findAllById(any())).thenReturn(List.of(lender, b1User, b2User));
        when(returnRepository.findByBookingIdIn(any())).thenReturn(List.of());

        List<Map<String, Object>> claims = adminService.listClaims("ALL");
        assertEquals(2, claims.size());
        assertEquals("Lender One", claims.get(0).get("ownerName"));
        assertEquals("Borrower A", claims.get(0).get("borrowerName"));
        assertEquals("Borrower B", claims.get(1).get("borrowerName"));

        // Verify batch loading (single findAllById call each, never per-claim findById)
        verify(bookingRepository, times(1)).findAllById(any());
        verify(itemRepository, times(1)).findAllById(any());
        verify(userRepository, times(1)).findAllById(any());
        verify(returnRepository, times(1)).findByBookingIdIn(any());
        verify(bookingRepository, never()).findById(any());
        verify(itemRepository, never()).findById(any());
        verify(userRepository, never()).findById(any());
        verify(returnRepository, never()).findByBookingId(any());

        // Verify listPayouts also batch-loads without per-row findById
        Payout p1 = new Payout();
        p1.setPayoutId(1L);
        p1.setBookingId(1001L);
        p1.setRecipientId(renter1);
        p1.setType("BORROWER_DEPOSIT_REFUND");
        p1.setAmount(new BigDecimal("1000"));
        p1.setStatus("SENT");

        Payout p2 = new Payout();
        p2.setPayoutId(2L);
        p2.setBookingId(1002L);
        p2.setRecipientId(lenderId);
        p2.setType("LENDER_RENT");
        p2.setAmount(new BigDecimal("300"));
        p2.setStatus("PENDING");

        when(payoutRepository.findAllByOrderByCreatedAtDesc()).thenReturn(List.of(p1, p2));
        List<Map<String, Object>> payouts = adminService.listPayouts("ALL");
        assertEquals(2, payouts.size());
        assertEquals("Borrower A", payouts.get(0).get("recipientName"));
        assertEquals("Canon EOS Camera", payouts.get(0).get("itemName"));
        verify(bookingRepository, times(2)).findAllById(any());
        verify(itemRepository, times(2)).findAllById(any());
        verify(userRepository, times(2)).findAllById(any());
        verify(bookingRepository, never()).findById(any());
    }
}
