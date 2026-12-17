
-- neon/ci/07_test_booking_payment_reconciliation.sql
-- Tests expiry and reconciliation of initiated booking payments.

BEGIN;

SELECT plan(18);

-- ---------------------------------------------------------
-- 1. Fixtures
-- ---------------------------------------------------------

INSERT INTO vehicles (
  id,
  reg_number,
  active
) VALUES (
  '71000000-0000-0000-0000-000000000001',
  'RECON-TEST-001',
  true
);

INSERT INTO vehicle_sessions (
  id,
  vehicle_id,
  status,
  journey_pass_amount
) VALUES (
  '72000000-0000-0000-0000-000000000001',
  '71000000-0000-0000-0000-000000000001',
  'active',
  100
);

INSERT INTO bookings (
  id,
  vehicle_id,
  vehicle_session_id,
  status,
  fare
) VALUES
(
  '73000000-0000-0000-0000-000000000001',
  '71000000-0000-0000-0000-000000000001',
  '72000000-0000-0000-0000-000000000001',
  'pending',
  100
),
(
  '73000000-0000-0000-0000-000000000002',
  '71000000-0000-0000-0000-000000000001',
  '72000000-0000-0000-0000-000000000001',
  'pending',
  100
),
(
  '73000000-0000-0000-0000-000000000003',
  '71000000-0000-0000-0000-000000000001',
  '72000000-0000-0000-0000-000000000001',
  'pending',
  100
);

INSERT INTO booking_seats (
  booking_id,
  vehicle_session_id,
  seat_number,
  status,
  hold_expires_at
) VALUES
(
  '73000000-0000-0000-0000-000000000001',
  '72000000-0000-0000-0000-000000000001',
  1,
  'held',
  now() - interval '5 minutes'
),
(
  '73000000-0000-0000-0000-000000000002',
  '72000000-0000-0000-0000-000000000001',
  2,
  'held',
  now() - interval '5 minutes'
),
(
  '73000000-0000-0000-0000-000000000003',
  '72000000-0000-0000-0000-000000000001',
  3,
  'held',
  now() + interval '30 minutes'
);

INSERT INTO booking_payments (
  id,
  booking_id,
  checkout_request_id,
  merchant_request_id,
  amount,
  phone,
  initiation_started_at,
  status
) VALUES
(
  '74000000-0000-0000-0000-000000000001',
  '73000000-0000-0000-0000-000000000001',
  NULL,
  'RECON-MERCHANT-001',
  100,
  '254700000001',
  now() - interval '10 minutes',
  'pending'
),
(
  '74000000-0000-0000-0000-000000000002',
  '73000000-0000-0000-0000-000000000002',
  'RECON-CHECKOUT-002',
  'RECON-MERCHANT-002',
  100,
  '254700000002',
  now() - interval '10 minutes',
  'pending'
),
(
  '74000000-0000-0000-0000-000000000003',
  '73000000-0000-0000-0000-000000000003',
  NULL,
  'RECON-MERCHANT-003',
  100,
  '254700000003',
  now() - interval '10 minutes',
  'pending'
);

-- ---------------------------------------------------------
-- 2. Execute through the intended application role
-- ---------------------------------------------------------

SET ROLE app_backend;

SELECT is(
  public.expire_initiated_booking_payment_holds(100),
  2,
  'Expires exactly the two bookings with expired seat holds'
);

RESET ROLE;

-- ---------------------------------------------------------
-- 3. Missing CheckoutRequestID
-- ---------------------------------------------------------

SELECT is(
  (SELECT status FROM bookings
   WHERE id = '73000000-0000-0000-0000-000000000001'),
  'expired',
  'Booking with missing checkout ID is expired'
);

SELECT is(
  (SELECT status FROM booking_seats
   WHERE booking_id = '73000000-0000-0000-0000-000000000001'),
  'released',
  'Seat with missing checkout ID is released'
);

SELECT is(
  (SELECT status FROM booking_payments
   WHERE id = '74000000-0000-0000-0000-000000000001'),
  'pending',
  'Payment with missing checkout ID remains pending'
);

SELECT is(
  (SELECT count(*) FROM booking_payment_reconciliation
   WHERE payment_id = '74000000-0000-0000-0000-000000000001'),
  1::bigint,
  'Missing checkout ID creates one reconciliation record'
);

SELECT is(
  (SELECT reason FROM booking_payment_reconciliation
   WHERE payment_id = '74000000-0000-0000-0000-000000000001'),
  'checkout_id_missing',
  'Reconciliation record has the expected reason'
);

SELECT is(
  (
    SELECT (metadata->>'amount')::numeric
    FROM booking_payment_reconciliation
    WHERE payment_id = '74000000-0000-0000-0000-000000000001'
  ),
  100::numeric,
  'Reconciliation metadata preserves the payment amount'
);

SELECT is(
  (
    SELECT metadata->>'merchant_request_id'
    FROM booking_payment_reconciliation
    WHERE payment_id = '74000000-0000-0000-0000-000000000001'
  ),
  'RECON-MERCHANT-001',
  'Reconciliation metadata preserves the merchant request ID'
);

SELECT ok(
  (
    SELECT metadata ? 'hold_expired_at'
    FROM booking_payment_reconciliation
    WHERE payment_id = '74000000-0000-0000-0000-000000000001'
  ),
  'Reconciliation metadata records when the hold expired'
);

-- ---------------------------------------------------------
-- 4. Known CheckoutRequestID
-- ---------------------------------------------------------

SELECT is(
  (SELECT status FROM bookings
   WHERE id = '73000000-0000-0000-0000-000000000002'),
  'expired',
  'Booking with known checkout ID is expired'
);

SELECT is(
  (SELECT status FROM booking_seats
   WHERE booking_id = '73000000-0000-0000-0000-000000000002'),
  'released',
  'Seat with known checkout ID is released'
);

SELECT is(
  (SELECT status FROM booking_payments
   WHERE id = '74000000-0000-0000-0000-000000000002'),
  'pending',
  'Payment with known checkout ID remains pending'
);

SELECT is(
  (SELECT count(*) FROM booking_payment_reconciliation
   WHERE payment_id = '74000000-0000-0000-0000-000000000002'),
  0::bigint,
  'Known checkout ID does not create a reconciliation record'
);

-- ---------------------------------------------------------
-- 5. Unexpired hold
-- ---------------------------------------------------------

SELECT is(
  (SELECT status FROM bookings
   WHERE id = '73000000-0000-0000-0000-000000000003'),
  'pending',
  'Booking with an unexpired hold remains pending'
);

SELECT is(
  (SELECT status FROM booking_seats
   WHERE booking_id = '73000000-0000-0000-0000-000000000003'),
  'held',
  'Seat with an unexpired hold remains held'
);

SELECT is(
  (SELECT status FROM booking_payments
   WHERE id = '74000000-0000-0000-0000-000000000003'),
  'pending',
  'Payment with an unexpired hold remains pending'
);

SELECT is(
  (SELECT count(*) FROM booking_payment_reconciliation
   WHERE payment_id = '74000000-0000-0000-0000-000000000003'),
  0::bigint,
  'Unexpired hold does not create a reconciliation record'
);

-- ---------------------------------------------------------
-- 6. Idempotency
-- ---------------------------------------------------------

SET ROLE app_backend;

SELECT is(
  public.expire_initiated_booking_payment_holds(100),
  0,
  'Running expiry again does not process the same payments'
);

RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
