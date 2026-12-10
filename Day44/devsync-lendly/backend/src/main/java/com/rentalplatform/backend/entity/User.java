package com.rentalplatform.backend.entity;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name="users")
@Data
@NoArgsConstructor
public class User {
    @Id
    @Column(name="user_id")
    private UUID userId;

    private String name;

    private String mobile;

    private String location;

    @Column(name="place_id")
    private String placeId;

    private String city;

    private String state;

    private String country;

    private Double latitude;

    private Double longitude;

    private BigDecimal rating;

    @Column(name="trust_score")
    private Integer trustScore = 85;

    @Column(name="role")
    private String role = "USER";

    @Transient
    private Map<String, Object> trustBreakdown;

    public Integer getTrustScore() {
        return trustScore != null ? trustScore : 85;
    }
}
