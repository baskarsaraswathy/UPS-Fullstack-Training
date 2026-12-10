package com.rentalplatform.backend.repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import com.rentalplatform.backend.entity.ItemImage;

public interface ItemImageRepository extends JpaRepository<ItemImage, Long> {

    List<ItemImage> findByItemItemId(Long itemId);

    List<ItemImage> findByItemItemIdOrderByIsPrimaryDescImageIdAsc(Long itemId);

    List<ItemImage> findByItemItemIdInOrderByIsPrimaryDescImageIdAsc(Collection<Long> itemIds);

    @Transactional
    void deleteByItemItemId(Long itemId);
}
