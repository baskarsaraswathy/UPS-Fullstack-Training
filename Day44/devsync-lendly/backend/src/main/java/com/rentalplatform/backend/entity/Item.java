package com.rentalplatform.backend.entity;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name="items")
@Data
@NoArgsConstructor
public class Item {
    @Id
    @GeneratedValue(strategy=GenerationType.IDENTITY)
    @Column(name="item_id")
    private Long itemId;
    @Column(name="owner_id")
    private UUID ownerId;
    @Column(name="cat_id")
    private Long catID;
    private String itemName;
    private String description;
    private String location;
    @Column(name="place_id")
    private String placeId;
    private String city;
    private String state;
    private String country;
    private Double latitude;
    private Double longitude;
    private String condition;
    private Boolean availability;
    @Column(name="is_deleted", nullable=false)
    private Boolean isDeleted = false;
    private BigDecimal rentalPrice;
    private BigDecimal securityDeposit;
    @Column(name="quantity")
    private Integer quantity = 1;

    @Transient
    private String imageUrl;

    @Transient
    private List<String> imageUrls;

    @Transient
    private List<ItemImage> images;

    @Transient
    private Map<String, Object> owner;

    @Transient
    private String category;

    public Integer getQuantity() {
        return quantity != null ? quantity : 1;
    }

    public Boolean getIsDeleted() {
        return Boolean.TRUE.equals(isDeleted);
    }
}
