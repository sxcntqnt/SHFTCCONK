-- Tests successful M-Pesa settlement when bookings or seat holds are inactive.

BEGIN;

SELECT plan(15);

-- ---------------------------------------------------------
-- 1. Fixtures
-- ---------------------------------------------------------

INSERT INTO vehicles (id, reg_number, active)
VALUES (
  '81000000-0000-0000-0000-000000000001',
  'SETTLE-TEST-001',
  true
);

INSERT INTO vehicle_sessions (
  id, vehicle_id, status, journey_pass_amount
) VALUES (
  '82000000-0000-0000-0000-000000000001',
  '81000000-0000-0000-0000-000000000001',
  'active',
  100
);

INSERT INTO bookings (
  id, vehicle_id, vehicle_session_id, status, fare
) VALUES
(
  '83000000-0000-0000-0000-000000000001',
  '81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001',
  'expired',
  100
),
(
  '83000000-0000-0000-0000-000000000002',
  '81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001',
  'pending',
  100
),
(
  '83000000-0000-0000-0000-000000000003',
  '81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001',
  'pending',
  100
),
(
  '83000000-0000-0000-0000-000000000004',
  '81000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001',
  'pending',
  100
);

INSERT INTO booking_seats (
  booking_id, vehicle_session_id, seat_number, status, hold_expires_at
) VALUES
(
  '83000000-0000-0000-0000-000000000001',
  '82000000-0000-0000-0000-000000000001',
  1, 'released', now()
),
(
  '83000000-0000-0000-0000-000000000002',
  '82000000-0000-0000-0000-000000000001',
  2, 'held', now() - interval '5 minutes'
),
(
  '83000000-0000-0000-0000-000000000003',
  '82000000-0000-0000-0000-000000000001',
  3, 'held', now() + interval '30 minutes'
),
(
  '83000000-0000-0000-0000-000000000004',
  '82000000-0000-0000-0000-000000000001',
  4, 'held', now() - interval '5 minutes'
);

INSERT INTO booking_payments (
  id, booking_id, checkout_request_id, merchant_request_id,
  amount, phone, initiation_started_at, status
) VALUES
(
  '84000000-0000-0000-0000-000000000001',
  '83000000-0000-0000-0000-000000000001',
  'SETTLE-CHECKOUT-001', 'SETTLE-MERCHANT-001',
  100, '254700000001', now() - interval '10 minutes', 'pending'
),
(
  '84000000-0000-0000-0000-000000000002',
  '83000000-0000-0000-0000-000000000002',
  'SETTLE-CHECKOUT-002', 'SETTLE-MERCHANT-002',
  100, '254700000002', now() - interval '10 minutes', 'pending'
),
(
  '84000000-0000-0000-0000-000000000003',
  '83000000-0000-0000-0000-000000000003',
  'SETTLE-CHECKOUT-003', 'SETTLE-MERCHANT-003',
  100, '254700000003', now() - interval '10 minutes', 'pending'
),
(
  '84000000-0000-0000-0000-000000000004',
  '83000000-0000-0000-0000-000000000004',
  'SETTLE-CHECKOUT-004', 'SETTLE-MERCHANT-004',
  100, '254700000004', now() - interval '10 minutes', 'pending'
);

-- ---------------------------------------------------------
-- 2. Settlement calls
-- ---------------------------------------------------------

SET ROLE app_backend;

SELECT is(
  public.settle_booking_payment(
    'SETTLE-CHECKOUT-001', 0, 'Success', 100,
    'SETTLE-RECEIPT-001', '{}'::jsonb
  ),
  'reconciliation_required',
  'Successful payment for an expired booking requires reconciliation'
);

SELECT is(
  public.settle_booking_payment(
    'SETTLE-CHECKOUT-002', 0, 'Success', 100,
    'SETTLE-RECEIPT-002', '{}'::jsonb
  ),
  'reconciliation_required',
  'Successful payment after seat hold expiry requires reconciliation'
);

SELECT is(
  public.settle_booking_payment(
    'SETTLE-CHECKOUT-003', 0, 'Success', 100,
    'SETTLE-RECEIPT-003', '{}'::jsonb
  ),
  'completed',
  'Successful payment with valid seats completes normally'
);

SELECT is(
  public.settle_booking_payment(
    'SETTLE-CHECKOUT-004', 0, 'Success', 100,
    'SETTLE-RECEIPT-004', '{}'::jsonb
  ),
  'reconciliation_required',
  'Second expired-seat payment requires reconciliation'
);

-- Retry an already completed payment.
SELECT is(
  public.settle_booking_payment(
    'SETTLE-CHECKOUT-002', 0, 'Success', 100,
    'SETTLE-RECEIPT-002', '{}'::jsonb
  ),
  'already_completed',
  'Repeated callback does not settle the payment twice'
);

RESET ROLE;

-- ---------------------------------------------------------
-- 3. Reconciliation and booking state
-- ---------------------------------------------------------

SELECT is(
  (SELECT count(*) FROM booking_payment_reconciliation),
  3::bigint,
  'Only the three late successful payments enter reconciliation'
);

SELECT is(
  (SELECT reason FROM booking_payment_reconciliation
   WHERE payment_id = '84000000-0000-0000-0000-000000000001'),
  'payment_received_for_inactive_booking',
  'Expired booking has the expected reconciliation reason'
);

SELECT is(
  (SELECT metadata->>'booking_status'
   FROM booking_payment_reconciliation
   WHERE payment_id = '84000000-0000-0000-0000-000000000001'),
  'expired',
  'Expired booking status is captured in metadata'
);

SELECT is(
  (SELECT metadata->>'mpesa_receipt'
   FROM booking_payment_reconciliation
   WHERE payment_id = '84000000-0000-0000-0000-000000000002'),
  'SETTLE-RECEIPT-002',
  'M-Pesa receipt is captured in reconciliation metadata'
);

SELECT is(
  (SELECT status FROM booking_payments
   WHERE id = '84000000-0000-0000-0000-000000000001'),
  'completed',
  'Late payment remains completed'
);

SELECT is(
  (SELECT status FROM bookings
   WHERE id = '83000000-0000-0000-0000-000000000002'),
  'expired',
  'Booking with expired seat hold becomes expired'
);

SELECT is(
  (SELECT status FROM booking_seats
   WHERE booking_id = '83000000-0000-0000-0000-000000000002'),
  'released',
  'Expired seat is released'
);

SELECT is(
  (SELECT status FROM bookings
   WHERE id = '83000000-0000-0000-0000-000000000003'),
  'confirmed',
  'Booking with valid seats is confirmed'
);

SELECT is(
  (SELECT status FROM booking_seats
   WHERE booking_id = '83000000-0000-0000-0000-000000000003'),
  'confirmed',
  'Valid seat is confirmed'
);

SELECT is(
  (SELECT count(*) FROM booking_payment_reconciliation
   WHERE payment_id = '84000000-0000-0000-0000-000000000002'),
  1::bigint,
  'Repeated callback does not create duplicate reconciliation records'
);

SELECT * FROM finish();

ROLLBACK;
