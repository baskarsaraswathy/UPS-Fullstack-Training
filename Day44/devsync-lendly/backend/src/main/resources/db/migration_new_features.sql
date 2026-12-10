-- Migration for Lendly (NeighborKit) New Features:
-- Module 5 (QR Handover Verification) & Module 6 (Return & AI Damage Inspection)

ALTER TABLE bookings
    ADD COLUMN IF NOT EXISTS pickup_qr_token VARCHAR(255),
    ADD COLUMN IF NOT EXISTS pickup_time TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pickup_photos TEXT[];

ALTER TABLE returns
    ADD COLUMN IF NOT EXISTS return_photos TEXT[];

ALTER TABLE damage_reports
    ADD COLUMN IF NOT EXISTS ai_detected BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ai_confidence NUMERIC(5, 2),
    ADD COLUMN IF NOT EXISTS ai_analysis_summary TEXT;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS trust_score INTEGER NOT NULL DEFAULT 85
        CHECK (trust_score >= 0 AND trust_score <= 100);

ALTER TABLE public.items
    ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE;

-- Ensure item_images.item_id cascades on item deletion
ALTER TABLE public.item_images
    DROP CONSTRAINT IF EXISTS item_images_item_id_fkey,
    ADD CONSTRAINT item_images_item_id_fkey
        FOREIGN KEY (item_id) REFERENCES public.items(item_id) ON DELETE CASCADE;

-- Public storage bucket + access policies for item, handover, and return evidence photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('item-images', 'item-images', true, 10485760, ARRAY['image/jpeg','image/png','image/webp','image/gif'])
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "item_images_public_read" ON storage.objects;
CREATE POLICY "item_images_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'item-images');

DROP POLICY IF EXISTS "item_images_auth_insert" ON storage.objects;
CREATE POLICY "item_images_auth_insert" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'item-images');

DROP POLICY IF EXISTS "item_images_auth_update" ON storage.objects;
CREATE POLICY "item_images_auth_update" ON storage.objects FOR UPDATE USING (bucket_id = 'item-images');
