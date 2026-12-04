// Synthetic tables for the D1 contract tests. The application migrations do not use these.
export const schema = [
  `CREATE TABLE probe_credits (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    remaining INTEGER NOT NULL CHECK (typeof(remaining) = 'integer' AND remaining >= 0),
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE probe_requests (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    remaining INTEGER NOT NULL CHECK (typeof(remaining) = 'integer' AND remaining >= 0),
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE probe_allocations (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    credit_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),
    PRIMARY KEY (user_id, id),
    FOREIGN KEY (user_id, credit_id) REFERENCES probe_credits (user_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (user_id, request_id) REFERENCES probe_requests (user_id, id) ON DELETE RESTRICT
  )`,
  `CREATE TABLE probe_audit (
    user_id TEXT NOT NULL,
    allocation_id TEXT NOT NULL,
    PRIMARY KEY (user_id, allocation_id),
    FOREIGN KEY (user_id, allocation_id) REFERENCES probe_allocations (user_id, id) ON DELETE RESTRICT
  )`,
  `CREATE TRIGGER probe_apply_allocation
    AFTER INSERT ON probe_allocations
    BEGIN
      UPDATE probe_credits
      SET remaining = remaining - NEW.amount
      WHERE user_id = NEW.user_id AND id = NEW.credit_id AND remaining >= NEW.amount;
      SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT, 'credit unavailable') END;

      UPDATE probe_requests
      SET remaining = remaining - NEW.amount
      WHERE user_id = NEW.user_id AND id = NEW.request_id AND remaining >= NEW.amount;
      SELECT CASE WHEN changes() <> 1 THEN RAISE(ABORT, 'request unavailable') END;

      INSERT INTO probe_audit (user_id, allocation_id) VALUES (NEW.user_id, NEW.id);
    END`,
];
