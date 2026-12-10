package com.rentalplatform.backend.service;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.User;
import com.rentalplatform.backend.repository.UserRepository;

@Service
public class UserService {
    private final UserRepository repo;
    private final TrustScoreService trustScoreService;

    @Autowired(required = false)
    private GeocodingService geocodingService;

    @Autowired
    public UserService(UserRepository repo, TrustScoreService trustScoreService) {
        this.repo = repo;
        this.trustScoreService = trustScoreService;
    }

    public UserService(UserRepository repo) {
        this(repo, null);
    }

    public User getUser(UUID id) {
        return repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    }

    public Map<String, Object> getTrustScore(UUID id) {
        if (trustScoreService != null) {
            return trustScoreService.recalculateAndSave(id);
        }
        User user = getUser(id);
        int score = user.getTrustScore();
        return Map.of(
                "trustScore", score,
                "baseline", TrustScoreService.BASELINE_SCORE,
                "tier", TrustScoreService.resolveTier(score));
    }

    public User updateUser(UUID id, User updatedUser) {
        User existing = repo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));

        if (updatedUser.getName() != null && !updatedUser.getName().isBlank()) {
            existing.setName(updatedUser.getName().trim());
        }
        if (updatedUser.getMobile() != null && !updatedUser.getMobile().isBlank()) {
            existing.setMobile(updatedUser.getMobile().trim());
        }
        if (updatedUser.getPlaceId() != null || updatedUser.getCity() != null) {
            if (geocodingService != null) {
                GeocodingService.NormalizedPlace norm = geocodingService.validateAndNormalize(
                        updatedUser.getPlaceId(),
                        updatedUser.getCity(),
                        updatedUser.getState(),
                        updatedUser.getCountry(),
                        updatedUser.getLatitude(),
                        updatedUser.getLongitude());
                existing.setPlaceId(norm.placeId());
                existing.setCity(norm.city());
                existing.setState(norm.state());
                existing.setCountry(norm.country());
                existing.setLatitude(norm.latitude());
                existing.setLongitude(norm.longitude());
                existing.setLocation(norm.displayLocation());
            } else {
                existing.setPlaceId(updatedUser.getPlaceId());
                existing.setCity(updatedUser.getCity());
                existing.setState(updatedUser.getState());
                existing.setCountry(updatedUser.getCountry());
                existing.setLatitude(updatedUser.getLatitude());
                existing.setLongitude(updatedUser.getLongitude());
                if (updatedUser.getLocation() != null) {
                    existing.setLocation(updatedUser.getLocation().trim());
                }
            }
        } else if (updatedUser.getLocation() != null) {
            String incoming = updatedUser.getLocation().trim();
            String current = existing.getLocation() != null ? existing.getLocation().trim() : "";
            if (!incoming.isEmpty() && !incoming.equalsIgnoreCase(current)) {
                if (geocodingService != null) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Please select a valid city from the autocomplete suggestions.");
                }
                existing.setLocation(incoming);
            }
        }

        User saved = repo.save(existing);
        return trustScoreService != null ? trustScoreService.enrichUser(saved) : saved;
    }
}
