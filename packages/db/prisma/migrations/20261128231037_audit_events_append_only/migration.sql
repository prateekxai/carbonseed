-- Custom migration: database-level rules Prisma cannot express.
--
-- audit_events is append-only. Each row is linked to the previous row in its chain
-- (prevHash -> hash, SHA-256), so any change would break the chain; this trigger makes
-- the database refuse UPDATE, DELETE and TRUNCATE outright, for every role that
-- connects through the application.

CREATE OR REPLACE FUNCTION audit_events_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS audit_events_no_update_delete ON "audit_events";
CREATE TRIGGER audit_events_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION audit_events_block_mutation();

DROP TRIGGER IF EXISTS audit_events_no_truncate ON "audit_events";
CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON "audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_block_mutation();

-- Hash format sanity checks (64 lowercase hex chars).
ALTER TABLE "audit_events"
  ADD CONSTRAINT audit_events_hash_format CHECK ("hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT audit_events_prev_hash_format CHECK ("prevHash" ~ '^[0-9a-f]{64}$');

-- Corrections are append-only too: originals are never updated.
CREATE OR REPLACE FUNCTION corrections_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'corrections is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS corrections_no_update_delete ON "corrections";
CREATE TRIGGER corrections_no_update_delete
  BEFORE UPDATE OR DELETE ON "corrections"
  FOR EACH ROW EXECUTE FUNCTION corrections_block_mutation();
