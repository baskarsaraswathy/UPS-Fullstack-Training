package com.rentalplatform.backend.service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.boot.json.JsonParser;
import org.springframework.boot.json.JsonParserFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class GeocodingService {

    private static final long CACHE_TTL_MS = 24L * 60L * 60L * 1000L; // 24 hours
    private static final long UPSTREAM_MIN_INTERVAL_MS = 1050L; // Nominatim 1 req/sec policy
    private static final int CLIENT_MAX_PER_MIN = 30;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    private final JsonParser jsonParser = JsonParserFactory.getJsonParser();

    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final Map<String, Deque<Long>> clientRequests = new ConcurrentHashMap<>();
    private long lastUpstreamCallMs = 0L;

    public List<Map<String, Object>> searchCities(String rawQuery, String clientKey) {
        String q = rawQuery != null ? rawQuery.trim() : "";
        if (q.length() < 2) {
            return List.of();
        }

        String normalized = q.toLowerCase(Locale.ROOT);
        CacheEntry cached = cache.get(normalized);
        long now = System.currentTimeMillis();
        if (cached != null && (now - cached.timestampMs) < CACHE_TTL_MS) {
            return cached.results;
        }

        enforceClientRateLimit(clientKey != null ? clientKey : "anonymous", now);
        List<Map<String, Object>> results = fetchFromNominatim(q);
        cache.put(normalized, new CacheEntry(results, System.currentTimeMillis()));
        return results;
    }

    public NormalizedPlace validateAndNormalize(
            String placeId,
            String city,
            String state,
            String country,
            Double latitude,
            Double longitude) {
        String cleanPlaceId = placeId != null ? placeId.trim() : "";
        String cleanCity = city != null ? city.trim() : "";
        String cleanState = state != null ? state.trim() : "";
        String cleanCountry = country != null ? country.trim() : "";

        if (cleanPlaceId.isEmpty() || cleanCity.isEmpty() || cleanCountry.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Please select a valid city from the autocomplete suggestions.");
        }
        if (latitude == null || longitude == null
                || !Double.isFinite(latitude) || !Double.isFinite(longitude)
                || latitude < -90.0 || latitude > 90.0
                || longitude < -180.0 || longitude > 180.0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Selected city has invalid geographic coordinates.");
        }

        StringBuilder display = new StringBuilder(cleanCity);
        if (!cleanState.isEmpty() && !cleanState.equalsIgnoreCase(cleanCity)) {
            display.append(", ").append(cleanState);
        }
        display.append(", ").append(cleanCountry);

        return new NormalizedPlace(
                cleanPlaceId,
                cleanCity,
                cleanState,
                cleanCountry,
                latitude,
                longitude,
                display.toString());
    }

    private void enforceClientRateLimit(String clientKey, long now) {
        Deque<Long> timestamps = clientRequests.computeIfAbsent(clientKey, k -> new ArrayDeque<>());
        synchronized (timestamps) {
            while (!timestamps.isEmpty() && (now - timestamps.peekFirst()) > 60_000L) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= CLIENT_MAX_PER_MIN) {
                throw new ResponseStatusException(
                        HttpStatus.TOO_MANY_REQUESTS,
                        "Too many location searches. Please wait a moment and try again.");
            }
            timestamps.addLast(now);
        }
    }

    private synchronized List<Map<String, Object>> fetchFromNominatim(String query) {
        try {
            long now = System.currentTimeMillis();
            long waitMs = UPSTREAM_MIN_INTERVAL_MS - (now - lastUpstreamCallMs);
            if (waitMs > 0) {
                Thread.sleep(waitMs);
            }
            lastUpstreamCallMs = System.currentTimeMillis();

            String encoded = URLEncoder.encode(query, StandardCharsets.UTF_8);
            String url = "https://nominatim.openstreetmap.org/search?q=" + encoded
                    + "&format=jsonv2&addressdetails=1&limit=7&featuretype=city";

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(8))
                    .header("User-Agent", "Lendly-NeighborKit/1.0 (https://lendly.app)")
                    .header("Accept", "application/json")
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 429) {
                throw new ResponseStatusException(
                        HttpStatus.TOO_MANY_REQUESTS,
                        "Location service is busy. Please try again in a second.");
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "Location service returned an unexpected status.");
            }

            List<Object> root = jsonParser.parseList(response.body());
            if (root == null || root.isEmpty()) {
                return List.of();
            }

            List<Map<String, Object>> out = new ArrayList<>();
            Map<String, Boolean> seenLabels = new LinkedHashMap<>();

            for (Object entry : root) {
                if (!(entry instanceof Map<?, ?> node)) continue;
                Object addrObj = node.get("address");
                Map<?, ?> addr = addrObj instanceof Map<?, ?> m ? m : Map.of();
                String city = firstNonBlank(
                        asString(addr.get("city")),
                        asString(addr.get("town")),
                        asString(addr.get("village")),
                        asString(addr.get("municipality")),
                        asString(addr.get("county")),
                        asString(node.get("name")));
                String state = firstNonBlank(
                        asString(addr.get("state")),
                        asString(addr.get("region")),
                        asString(addr.get("state_district")));
                String country = asString(addr.get("country"));
                String placeId = asString(node.get("place_id"));
                double lat = asDouble(node.get("lat"));
                double lon = asDouble(node.get("lon"));

                if (placeId.isEmpty() || city.isEmpty() || country.isEmpty()
                        || Double.isNaN(lat) || Double.isNaN(lon)) {
                    continue;
                }

                StringBuilder label = new StringBuilder(city);
                if (!state.isEmpty() && !state.equalsIgnoreCase(city)) {
                    label.append(", ").append(state);
                }
                label.append(", ").append(country);
                String displayLabel = label.toString();

                if (seenLabels.containsKey(displayLabel.toLowerCase(Locale.ROOT))) {
                    continue;
                }
                seenLabels.put(displayLabel.toLowerCase(Locale.ROOT), Boolean.TRUE);

                Map<String, Object> item = new LinkedHashMap<>();
                item.put("placeId", placeId);
                item.put("city", city);
                item.put("state", state);
                item.put("country", country);
                item.put("latitude", lat);
                item.put("longitude", lon);
                item.put("label", displayLabel);
                out.add(item);
            }

            return out;
        } catch (ResponseStatusException ex) {
            throw ex;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Location search interrupted.");
        } catch (Exception ex) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "Unable to reach location service right now.");
        }
    }

    private static String asString(Object val) {
        return val != null ? String.valueOf(val).trim() : "";
    }

    private static double asDouble(Object val) {
        if (val instanceof Number n) return n.doubleValue();
        if (val == null) return Double.NaN;
        try {
            return Double.parseDouble(String.valueOf(val).trim());
        } catch (NumberFormatException ex) {
            return Double.NaN;
        }
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.trim().isEmpty()) {
                return v.trim();
            }
        }
        return "";
    }

    private record CacheEntry(List<Map<String, Object>> results, long timestampMs) {}

    public record NormalizedPlace(
            String placeId,
            String city,
            String state,
            String country,
            Double latitude,
            Double longitude,
            String displayLocation) {}
}
