-- claim_available still checks the token and request. Count successful inserts so
-- a duplicate ignored by ON CONFLICT stays idempotent even when the token is full.
CREATE TRIGGER claim_available_capacity
AFTER INSERT ON payment_claims
WHEN EXISTS (
  SELECT 1 FROM payment_claims
  WHERE user_id=NEW.user_id AND request_id=NEW.request_id AND token_id=NEW.token_id
  LIMIT 1 OFFSET 20
)
BEGIN
  SELECT RAISE(ABORT, 'CS_CLAIM_LIMIT');
END;
