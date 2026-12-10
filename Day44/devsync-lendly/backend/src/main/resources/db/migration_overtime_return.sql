-- =========================================================
-- Overtime (Late Return) Detection & Escrow Settlement
-- Adds returned_at, overtime_minutes, overtime_fee, overtime_balance_due to bookings
-- =========================================================

ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS overtime_minutes INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS overtime_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS overtime_balance_due NUMERIC(10,2) NOT NULL DEFAULT 0;
