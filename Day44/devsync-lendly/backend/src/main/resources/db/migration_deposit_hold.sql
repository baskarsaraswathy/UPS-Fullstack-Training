-- =========================================================
-- Deposit Hold Tracking on Bookings (Direct Clean Refunds vs Claim Holds)
-- =========================================================

ALTER TABLE public.bookings
    ADD COLUMN IF NOT EXISTS held_deposit_amount NUMERIC(10,2) NOT NULL DEFAULT 0;

UPDATE public.bookings
SET held_deposit_amount = GREATEST(0, COALESCE(security_deposit, 0) - COALESCE(overtime_fee, 0))
WHERE (has_claim = TRUE OR status = 'DAMAGE_CLAIMED' OR deposit_status IN ('ON_HOLD', 'HELD_FOR_CLAIM'))
  AND COALESCE(held_deposit_amount, 0) = 0;
