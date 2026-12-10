package com.rentalplatform.backend.controller;

import java.io.IOException;
import java.util.Base64;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import com.rentalplatform.backend.entity.ItemImage;
import com.rentalplatform.backend.service.ItemImageService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/items")
@RequiredArgsConstructor
public class ItemImageController {

    private final ItemImageService service;

    public record AddItemImageRequest(String imageUrl, Boolean primary) {}

    @PostMapping(value = "/{itemId}/images", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ItemImage addImageFromBody(
            @PathVariable Long itemId,
            @RequestBody(required = false) AddItemImageRequest request) {
        if (request == null || request.imageUrl() == null || request.imageUrl().trim().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "imageUrl is required");
        }
        return service.addImage(itemId, request.imageUrl().trim(), Boolean.TRUE.equals(request.primary()));
    }

    @PostMapping(value = "/{itemId}/images", params = "imageUrl")
    public ItemImage addImage(
            @PathVariable Long itemId,
            @RequestParam String imageUrl,
            @RequestParam(defaultValue = "false") boolean primary) {
        if (imageUrl == null || imageUrl.trim().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "imageUrl is required");
        }
        return service.addImage(itemId, imageUrl.trim(), primary);
    }

    @PostMapping(value = "/{itemId}/images/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ItemImage uploadImageFile(
            @PathVariable Long itemId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "false") boolean primary) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Image file is required");
        }
        String contentType = file.getContentType();
        if (contentType == null || !contentType.startsWith("image/")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only image files are allowed");
        }
        String base64 = Base64.getEncoder().encodeToString(file.getBytes());
        String dataUrl = "data:" + contentType + ";base64," + base64;
        return service.addImage(itemId, dataUrl, primary);
    }

    @GetMapping("/{itemId}/images")
    public List<ItemImage> getImages(@PathVariable Long itemId) {
        return service.getImages(itemId);
    }

    @DeleteMapping("/images/{imageId}")
    public void deleteImage(@PathVariable Long imageId) {
        service.deleteImage(imageId);
    }
}
