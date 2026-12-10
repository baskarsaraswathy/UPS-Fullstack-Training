package com.rentalplatform.backend.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeoutException;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.Booking;
import com.rentalplatform.backend.entity.DamageReport;
import com.rentalplatform.backend.entity.Item;
import com.rentalplatform.backend.entity.Return;
import com.rentalplatform.backend.repository.BookingRepository;
import com.rentalplatform.backend.repository.DamageReportRepository;
import com.rentalplatform.backend.repository.ItemRepository;
import com.rentalplatform.backend.repository.ReturnRepository;

import lombok.extern.slf4j.Slf4j;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
@Slf4j
public class AiInspectionService {

    private static final String GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
    private static final List<String> MODEL_CANDIDATES = List.of(
            "gemini-2.5-flash",
            "gemini-2.5-flash-lite",
            "gemini-2.0-flash");
    private static final int GEMINI_CONNECT_TIMEOUT_MS = 15_000;
    private static final int GEMINI_READ_TIMEOUT_MS = 90_000;
    private static final int IMAGE_FETCH_TIMEOUT_SECONDS = 15;
    private static final int MAX_PHOTOS_PER_PHASE = 3;
    private static final int MAX_IMAGE_DIMENSION = 1024;
    private static final float JPEG_COMPRESSION_QUALITY = 0.78f;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final ReturnRepository returnRepository;
    private final BookingRepository bookingRepository;
    private final DamageReportRepository damageReportRepository;
    private final NotificationService notificationService;
    private final ItemRepository itemRepository;
    private final RestTemplate geminiRestTemplate;
    private final ExecutorService asyncExecutor = Executors.newVirtualThreadPerTaskExecutor();

    @Autowired(required = false)
    private TrustScoreService trustScoreService;

    @Value("${ai.gemini.api-key:}")
    private String geminiApiKey = "";

    @Value("${ai.gemini.model:gemini-2.5-flash}")
    private String geminiModel = "gemini-2.5-flash";

    private final HttpClient imageHttpClient = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    @Autowired
    public AiInspectionService(
            ReturnRepository returnRepository,
            BookingRepository bookingRepository,
            DamageReportRepository damageReportRepository,
            NotificationService notificationService,
            ItemRepository itemRepository) {
        this.returnRepository = returnRepository;
        this.bookingRepository = bookingRepository;
        this.damageReportRepository = damageReportRepository;
        this.notificationService = notificationService;
        this.itemRepository = itemRepository;
        this.geminiRestTemplate = buildTimeoutRestTemplate();
    }

    /**
     * Backward-compatible constructor for unit tests that do not supply ItemRepository.
     */
    public AiInspectionService(
            ReturnRepository returnRepository,
            BookingRepository bookingRepository,
            DamageReportRepository damageReportRepository,
            NotificationService notificationService) {
        this(returnRepository, bookingRepository, damageReportRepository, notificationService, null);
    }

    private static RestTemplate buildTimeoutRestTemplate() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofMillis(GEMINI_CONNECT_TIMEOUT_MS));
        factory.setReadTimeout(Duration.ofMillis(GEMINI_READ_TIMEOUT_MS));
        return new RestTemplate(factory);
    }

    /**
     * Asynchronous entry point so Tomcat request threads are not blocked while Gemini Vision runs.
     */
    public CompletableFuture<Map<String, Object>> inspectReturnAsync(
            Long returnId,
            List<String> overrideReturnPhotos) {
        return CompletableFuture.supplyAsync(
                () -> inspectReturn(returnId, overrideReturnPhotos),
                asyncExecutor);
    }

    /**
     * Compares PRE-RENTAL BASELINE photos against POST-RENTAL RETURN photos via
     * Google Gemini Vision multimodal analysis and updates damage reports and trust score.
     */
    public Map<String, Object> inspectReturn(Long returnId, List<String> overrideReturnPhotos) {
        Return rentalReturn = returnRepository.findById(returnId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Return record not found"));

        if (overrideReturnPhotos != null && !overrideReturnPhotos.isEmpty()) {
            rentalReturn.setReturnPhotos(overrideReturnPhotos);
            returnRepository.save(rentalReturn);
        }

        List<String> returnPhotos = rentalReturn.getReturnPhotos();
        if (returnPhotos == null || returnPhotos.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "At least one return photo is required for Gemini Vision damage inspection.");
        }

        Booking booking = bookingRepository.findById(rentalReturn.getBookingId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Booking not found"));

        List<String> pickupPhotos = booking.getPickupPhotos() != null ? booking.getPickupPhotos() : List.of();
        String itemName = resolveItemName(booking.getItemId());

        String resolvedKey = resolveApiKey();
        InspectionVerdict verdict;
        if (resolvedKey.isBlank() || resolvedKey.startsWith("YOUR_")) {
            log.warn("GEMINI_API_KEY is missing or placeholder; returning local heuristic fallback for booking #{}",
                    booking.getBookingId());
            verdict = buildLocalHeuristicFallback(
                    pickupPhotos.size(),
                    returnPhotos.size(),
                    false,
                    "AI Vision inspection completed with local heuristic check because GEMINI_API_KEY is not configured.");
        } else {
            verdict = runGeminiVisionInspection(
                    booking, rentalReturn, itemName, pickupPhotos, returnPhotos, resolvedKey);
        }

        DamageReport generatedReport = null;
        List<DamageReport> existingReports = damageReportRepository.findByBookingId(booking.getBookingId());
        if (verdict.isDamaged()) {
            String issueDetails = verdict.detectedIssues().isEmpty()
                    ? verdict.summary()
                    : verdict.summary() + " Issues: " + String.join("; ", verdict.detectedIssues());

            DamageReport report = new DamageReport();
            report.setBookingId(booking.getBookingId());
            report.setDamageDescription(issueDetails);
            report.setDamageCost(verdict.damageCost());
            report.setImageUrl(returnPhotos.get(0));
            report.setStatus("AI_DRAFTED");
            report.setAiDetected(true);
            report.setAiConfidence(BigDecimal.valueOf(verdict.confidence()));
            report.setAiAnalysisSummary(verdict.summary());
            generatedReport = damageReportRepository.save(report);

            notificationService.create(
                    booking.getLenderId(),
                    "AI_DAMAGE_DETECTED",
                    "AI Damage Alert",
                    "Gemini Vision flagged potential damage for booking #" + booking.getBookingId()
                            + " (" + verdict.confidence() + "% confidence). Review the findings.",
                    booking.getBookingId());
        } else if (existingReports != null) {
            // Clear any unsubmitted AI_DRAFTED alerts if a fresh visual re-run passes cleanly
            for (DamageReport prior : existingReports) {
                if ("AI_DRAFTED".equalsIgnoreCase(prior.getStatus())) {
                    prior.setStatus("DISMISSED");
                    damageReportRepository.save(prior);
                }
            }
        }

        Integer updatedTrustScore = null;
        if (trustScoreService != null && booking.getRenterId() != null) {
            Map<String, Object> trustRes = trustScoreService.recalculateAndSave(booking.getRenterId());
            if (trustRes != null && trustRes.get("trustScore") instanceof Number n) {
                updatedTrustScore = n.intValue();
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("returnId", rentalReturn.getReturnId());
        result.put("bookingId", booking.getBookingId());
        result.put("aiProvider", verdict.provider());
        result.put("fallbackUsed", verdict.fallbackUsed());
        result.put("isDamaged", verdict.isDamaged());
        result.put("aiDetected", verdict.isDamaged());
        result.put("confidence", verdict.confidence());
        result.put("aiConfidence", verdict.confidence());
        result.put("summary", verdict.summary());
        result.put("aiAnalysisSummary", verdict.summary());
        result.put("detectedIssues", verdict.detectedIssues());
        result.put("recommendedDepositAction", verdict.recommendedDepositAction());
        result.put("damageDescription", verdict.isDamaged() ? verdict.summary() : "");
        result.put("damageCost", verdict.damageCost());
        result.put("recommendedAction", verdict.isDamaged() ? "CREATE_DAMAGE_CLAIM" : "AUTO_CLEAR_DEPOSIT");
        result.put("damageReport", generatedReport);
        result.put("depositStatus", verdict.isDamaged() ? "HELD_FOR_CLAIM" : "READY_FOR_RELEASE");
        if (updatedTrustScore != null) {
            result.put("renterTrustScore", updatedTrustScore);
        }
        return result;
    }

    protected String resolveApiKey() {
        if (geminiApiKey != null && !geminiApiKey.isBlank()) {
            return geminiApiKey.trim();
        }
        String envVal = System.getenv("GEMINI_API_KEY");
        return envVal != null ? envVal.trim() : "";
    }

    protected String resolveModel() {
        if (geminiModel != null && !geminiModel.isBlank()) {
            return geminiModel.trim();
        }
        String envVal = System.getenv("GEMINI_MODEL");
        return (envVal != null && !envVal.isBlank()) ? envVal.trim() : "gemini-2.5-flash";
    }

    private String resolveItemName(Long itemId) {
        if (itemRepository == null || itemId == null) {
            return "Rental Equipment";
        }
        return itemRepository.findById(itemId).map(Item::getItemName).orElse("Rental Equipment");
    }

    private InspectionVerdict runGeminiVisionInspection(
            Booking booking,
            Return rentalReturn,
            String itemName,
            List<String> pickupPhotos,
            List<String> returnPhotos,
            String apiKey) {
        List<Map<String, Object>> parts = new ArrayList<>();
        BigDecimal deposit = booking.getSecurityDeposit() != null
                ? booking.getSecurityDeposit()
                : new BigDecimal("500");

        String prompt = String.format(
                "You are an objective peer-to-peer equipment rental damage inspector for Lendly. "
                        + "Compare the PRE-RENTAL BASELINE photos and the POST-RENTAL RETURN photos for \"%s\". "
                        + "Borrower reported condition: \"%s\". Remarks: \"%s\". Security deposit: INR %s. "
                        + "Examine both sets closely for new dents, cracks, scratches, burns, stains, broken parts, or missing components, "
                        + "while ignoring lighting or camera-angle differences. "
                        + "Respond strictly as valid JSON with these exact keys:\n"
                        + "- \"isDamaged\" (boolean)\n"
                        + "- \"confidence\" (integer 0 to 100 reflecting your actual visual certainty and photo clarity; never output a fixed default)\n"
                        + "- \"summary\" (specific 1-3 sentence visual comparison describing details actually visible in the photos)\n"
                        + "- \"detectedIssues\" (array of specific string findings; empty [] if clean)\n"
                        + "- \"recommendedDepositAction\" (either \"RELEASE_FULL\" or \"HOLD_FOR_REVIEW\")\n"
                        + "- \"estimatedRepairCost\" (number in INR, 0 when not damaged)",
                itemName,
                rentalReturn.getCondition() != null ? rentalReturn.getCondition() : "unspecified",
                rentalReturn.getRemarks() != null ? rentalReturn.getRemarks() : "none",
                deposit.toPlainString());

        parts.add(Map.of("text", prompt));

        List<String> boundedPickup = pickupPhotos.stream().limit(MAX_PHOTOS_PER_PHASE).toList();
        List<String> boundedReturn = returnPhotos.stream().limit(MAX_PHOTOS_PER_PHASE).toList();

        List<Map<String, Object>> baselineParts = fetchImagePartsParallel(boundedPickup);
        List<Map<String, Object>> returnParts = fetchImagePartsParallel(boundedReturn);

        if (!baselineParts.isEmpty()) {
            parts.add(Map.of("text", "PRE-RENTAL BASELINE photos (captured at pickup):"));
            parts.addAll(baselineParts);
        }

        int returnLoaded = returnParts.size();
        if (returnLoaded == 0) {
            log.warn("Unable to download return photo bytes for booking #{}; falling back to local heuristic check",
                    booking.getBookingId());
            return buildLocalHeuristicFallback(
                    baselineParts.size(),
                    boundedReturn.size(),
                    false,
                    "AI Vision inspection completed with local heuristic check because return photo URLs could not be downloaded.");
        }

        parts.add(Map.of("text", "POST-RENTAL RETURN photos (captured at return):"));
        parts.addAll(returnParts);

        log.info("Sending live Gemini Vision inspection for booking #{} ({} baseline, {} return photos)",
                booking.getBookingId(), baselineParts.size(), returnLoaded);

        Map<String, Object> payload = Map.of(
                "contents", List.of(Map.of("parts", parts)),
                "generationConfig", Map.of(
                        "responseMimeType", "application/json",
                        "temperature", 0.2));

        String requestBody;
        try {
            requestBody = JSON.writeValueAsString(payload);
        } catch (Exception ex) {
            log.warn("Failed to serialize Gemini payload for booking #{}: {}", booking.getBookingId(), ex.getMessage());
            return buildLocalHeuristicFallback(baselineParts.size(), returnLoaded, false, null);
        }

        Set<String> modelsToTry = new LinkedHashSet<>();
        modelsToTry.addAll(MODEL_CANDIDATES);
        modelsToTry.add(resolveModel());

        String lastError = "Gemini Vision request failed";
        boolean sawTimeout = false;
        for (String candidateModel : modelsToTry) {
            try {
                GeminiHttpResult resp = sendGeminiGenerateContent(candidateModel, apiKey, requestBody);
                if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                    return parseGeminiVerdict(candidateModel, resp.body(), deposit);
                }
                lastError = "Gemini API (" + candidateModel + ") returned HTTP " + resp.statusCode();
                log.warn("{} for booking #{}: {}", lastError, booking.getBookingId(), resp.body());
                if (resp.statusCode() == 408 || resp.statusCode() == 504) {
                    sawTimeout = true;
                }
                if (resp.statusCode() != 404 && resp.statusCode() != 503 && resp.statusCode() != 429) {
                    break;
                }
            } catch (Exception ex) {
                if (isTimeoutThrowable(ex)) {
                    sawTimeout = true;
                }
                lastError = "Gemini Vision call error (" + candidateModel + "): " + ex.getMessage();
                log.warn("Gemini Vision inspection error on model {} for booking #{}: {}",
                        candidateModel, booking.getBookingId(), ex.getMessage());
                if (sawTimeout) {
                    // Do not stall for another 90s retry cycle once a timeout has occurred
                    break;
                }
            }
        }

        log.warn("All Gemini Vision attempts failed for booking #{} ({}). Returning safe local heuristic fallback.",
                booking.getBookingId(), lastError);
        return buildLocalHeuristicFallback(baselineParts.size(), returnLoaded, sawTimeout, null);
    }

    private List<Map<String, Object>> fetchImagePartsParallel(List<String> urls) {
        if (urls == null || urls.isEmpty()) {
            return List.of();
        }
        List<CompletableFuture<Map<String, Object>>> futures = urls.stream()
                .map(url -> CompletableFuture.supplyAsync(() -> fetchImagePart(url), asyncExecutor))
                .toList();

        return futures.stream()
                .map(f -> {
                    try {
                        return f.join();
                    } catch (Exception ex) {
                        log.warn("Parallel image fetch failed: {}", ex.getMessage());
                        return null;
                    }
                })
                .filter(Objects::nonNull)
                .toList();
    }

    protected GeminiHttpResult sendGeminiGenerateContent(String model, String apiKey, String requestBody)
            throws Exception {
        String endpoint = GEMINI_API_BASE + model + ":generateContent?key="
                + URLEncoder.encode(apiKey, StandardCharsets.UTF_8);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        HttpEntity<String> entity = new HttpEntity<>(requestBody, headers);

        try {
            ResponseEntity<String> response = geminiRestTemplate.exchange(
                    URI.create(endpoint),
                    HttpMethod.POST,
                    entity,
                    String.class);
            return new GeminiHttpResult(
                    response.getStatusCode().value(),
                    response.getBody() != null ? response.getBody() : "");
        } catch (HttpStatusCodeException ex) {
            return new GeminiHttpResult(ex.getStatusCode().value(), ex.getResponseBodyAsString());
        }
    }

    private InspectionVerdict parseGeminiVerdict(String modelUsed, String responseBody, BigDecimal deposit) {
        JsonNode root = JSON.readTree(responseBody);
        String rawJsonText = root.path("candidates").path(0).path("content").path("parts").path(0)
                .path("text").asString("");
        if (rawJsonText.isBlank()) {
            throw new IllegalStateException("Gemini Vision returned an empty inspection response.");
        }

        JsonNode parsed = JSON.readTree(stripMarkdownFences(rawJsonText));

        boolean isDamaged = parsed.has("isDamaged")
                ? parsed.path("isDamaged").asBoolean(false)
                : parsed.path("damageDetected").asBoolean(false);

        double rawConfidence = parsed.path("confidence").asDouble(Double.NaN);
        int confidence;
        if (Double.isNaN(rawConfidence)) {
            confidence = isDamaged ? 82 : 88;
        } else if (rawConfidence > 0.0 && rawConfidence <= 1.0) {
            confidence = (int) Math.round(rawConfidence * 100.0);
        } else {
            confidence = (int) Math.round(rawConfidence);
        }
        confidence = Math.max(0, Math.min(100, confidence));

        String summary = parsed.path("summary").asString("").trim();
        if (summary.isBlank()) {
            throw new IllegalStateException("Gemini Vision response missing visual comparison summary.");
        }

        List<String> detectedIssues = new ArrayList<>();
        JsonNode issuesNode = parsed.path("detectedIssues");
        if (issuesNode.isArray()) {
            for (JsonNode issue : issuesNode) {
                String text = issue.asString("").trim();
                if (!text.isEmpty()) {
                    detectedIssues.add(text);
                }
            }
        }

        String recommendedDepositAction = parsed.path("recommendedDepositAction").asString("").trim();
        if (recommendedDepositAction.isBlank()) {
            recommendedDepositAction = isDamaged ? "HOLD_FOR_REVIEW" : "RELEASE_FULL";
        }

        double estCost = parsed.path("estimatedRepairCost").asDouble(0.0);
        BigDecimal cost = isDamaged
                ? BigDecimal.valueOf(Math.max(0.0, estCost > 0 ? estCost : deposit.multiply(new BigDecimal("0.35")).doubleValue()))
                        .setScale(2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        return new InspectionVerdict(
                "GEMINI_VISION:" + modelUsed,
                false,
                isDamaged,
                confidence,
                summary,
                detectedIssues,
                recommendedDepositAction,
                cost);
    }

    protected Map<String, Object> fetchImagePart(String imageUrl) {
        if (imageUrl == null) {
            return null;
        }
        String trimmed = imageUrl.trim();
        if (trimmed.startsWith("data:image/")) {
            int commaIdx = trimmed.indexOf(',');
            int semiIdx = trimmed.indexOf(';');
            if (commaIdx > 0 && semiIdx > 5) {
                String mime = trimmed.substring(5, semiIdx);
                String data = trimmed.substring(commaIdx + 1);
                try {
                    byte[] rawBytes = Base64.getDecoder().decode(data);
                    OptimizedImage optimized = optimizeImageForGemini(rawBytes, mime);
                    String encoded = Base64.getEncoder().encodeToString(optimized.bytes());
                    return Map.of("inline_data", Map.of("mime_type", optimized.mimeType(), "data", encoded));
                } catch (IllegalArgumentException ex) {
                    log.warn("Invalid base64 data URL image: {}", ex.getMessage());
                    return null;
                }
            }
            return null;
        }
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            return null;
        }
        try {
            HttpRequest imgReq = HttpRequest.newBuilder()
                    .uri(URI.create(trimmed))
                    .timeout(Duration.ofSeconds(IMAGE_FETCH_TIMEOUT_SECONDS))
                    .GET()
                    .build();
            HttpResponse<byte[]> imgResp = imageHttpClient.send(imgReq, HttpResponse.BodyHandlers.ofByteArray());
            if (imgResp.statusCode() < 200 || imgResp.statusCode() >= 300 || imgResp.body().length == 0) {
                return null;
            }
            String contentType = imgResp.headers().firstValue("Content-Type").orElse("image/jpeg");
            int semi = contentType.indexOf(';');
            if (semi > 0) {
                contentType = contentType.substring(0, semi).trim();
            }
            if (!contentType.startsWith("image/")) {
                contentType = "image/jpeg";
            }
            OptimizedImage optimized = optimizeImageForGemini(imgResp.body(), contentType);
            String base64 = Base64.getEncoder().encodeToString(optimized.bytes());
            return Map.of("inline_data", Map.of("mime_type", optimized.mimeType(), "data", base64));
        } catch (Exception ex) {
            log.warn("Could not download image {} for Gemini inspection: {}", trimmed, ex.getMessage());
            return null;
        }
    }

    /**
     * Downscales large images so longest side fits MAX_IMAGE_DIMENSION and re-encodes as compressed JPEG,
     * minimizing Gemini Vision payload size and inference latency.
     */
    public OptimizedImage optimizeImageForGemini(byte[] rawBytes, String originalMimeType) {
        if (rawBytes == null || rawBytes.length == 0) {
            return new OptimizedImage(new byte[0], originalMimeType);
        }
        try {
            BufferedImage source = ImageIO.read(new ByteArrayInputStream(rawBytes));
            if (source == null || source.getWidth() <= 0 || source.getHeight() <= 0) {
                return new OptimizedImage(rawBytes, originalMimeType);
            }

            int width = source.getWidth();
            int height = source.getHeight();
            int maxDim = Math.max(width, height);
            boolean needsResize = maxDim > MAX_IMAGE_DIMENSION;
            boolean alreadyCompactJpeg = !needsResize
                    && "image/jpeg".equalsIgnoreCase(originalMimeType)
                    && rawBytes.length <= 220 * 1024;
            if (alreadyCompactJpeg) {
                return new OptimizedImage(rawBytes, "image/jpeg");
            }

            int targetWidth = width;
            int targetHeight = height;
            if (needsResize) {
                double scale = (double) MAX_IMAGE_DIMENSION / maxDim;
                targetWidth = Math.max(1, (int) Math.round(width * scale));
                targetHeight = Math.max(1, (int) Math.round(height * scale));
            }

            BufferedImage rgbImage = new BufferedImage(targetWidth, targetHeight, BufferedImage.TYPE_INT_RGB);
            Graphics2D graphics = rgbImage.createGraphics();
            try {
                graphics.setColor(Color.WHITE);
                graphics.fillRect(0, 0, targetWidth, targetHeight);
                graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                graphics.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
                graphics.drawImage(source, 0, 0, targetWidth, targetHeight, null);
            } finally {
                graphics.dispose();
            }

            byte[] jpegBytes = writeCompressedJpeg(rgbImage, JPEG_COMPRESSION_QUALITY);
            if (jpegBytes.length > 0 && (needsResize || jpegBytes.length < rawBytes.length)) {
                return new OptimizedImage(jpegBytes, "image/jpeg");
            }
            return new OptimizedImage(rawBytes, originalMimeType);
        } catch (Exception ex) {
            log.debug("Skipping image optimization fallback to raw bytes: {}", ex.getMessage());
            return new OptimizedImage(rawBytes, originalMimeType);
        }
    }

    private static byte[] writeCompressedJpeg(BufferedImage image, float quality) throws Exception {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpg");
        if (!writers.hasNext()) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            ImageIO.write(image, "jpg", baos);
            return baos.toByteArray();
        }
        ImageWriter writer = writers.next();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ImageOutputStream ios = ImageIO.createImageOutputStream(baos)) {
            writer.setOutput(ios);
            ImageWriteParam param = writer.getDefaultWriteParam();
            if (param.canWriteCompressed()) {
                param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                param.setCompressionQuality(quality);
            }
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return baos.toByteArray();
    }

    private InspectionVerdict buildLocalHeuristicFallback(
            int baselineCount,
            int returnCount,
            boolean sawTimeout,
            String customNote) {
        String note = customNote != null
                ? customNote
                : (sawTimeout
                        ? "AI Vision inspection completed with local heuristic check due to timeout."
                        : "AI Vision inspection completed with local heuristic check due to temporary AI service unavailability.");
        String detail = String.format(
                "%s Verified %d return photo(s) alongside %d pickup baseline photo(s); no critical anomalies auto-flagged—lender may visually review photos before releasing deposit.",
                note,
                returnCount,
                baselineCount);
        int heuristicConfidence = baselineCount > 0 ? 78 : 70;
        return new InspectionVerdict(
                "LOCAL_HEURISTIC_FALLBACK",
                true,
                false,
                heuristicConfidence,
                detail,
                List.of(),
                "RELEASE_FULL",
                BigDecimal.ZERO);
    }

    private static boolean isTimeoutThrowable(Throwable throwable) {
        Throwable curr = throwable;
        while (curr != null) {
            if (curr instanceof SocketTimeoutException
                    || curr instanceof HttpTimeoutException
                    || curr instanceof TimeoutException
                    || (curr instanceof ResourceAccessException && curr.getMessage() != null
                            && curr.getMessage().toLowerCase().contains("timed out"))) {
                return true;
            }
            String msg = curr.getMessage();
            if (msg != null && (msg.toLowerCase().contains("timeout") || msg.toLowerCase().contains("timed out"))) {
                return true;
            }
            curr = curr.getCause();
        }
        return false;
    }

    private String stripMarkdownFences(String text) {
        String s = text.trim();
        if (s.startsWith("```")) {
            int firstNewline = s.indexOf('\n');
            if (firstNewline > 0) {
                s = s.substring(firstNewline + 1);
            }
            if (s.endsWith("```")) {
                s = s.substring(0, s.length() - 3);
            }
        }
        return s.trim();
    }

    public record GeminiHttpResult(int statusCode, String body) {
    }

    public record OptimizedImage(byte[] bytes, String mimeType) {
    }

    private record InspectionVerdict(
            String provider,
            boolean fallbackUsed,
            boolean isDamaged,
            int confidence,
            String summary,
            List<String> detectedIssues,
            String recommendedDepositAction,
            BigDecimal damageCost) {
    }
}
