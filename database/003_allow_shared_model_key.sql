-- KHVR-3: several catalog entries may use the same approved 3D model (needed for NFR-03, which tests a
-- catalog of 10 entries built from the same approved models). furniture_id stays the unique key of an entry.
-- This is a NEW migration on purpose: 001_schema.sql is never edited after it has been applied anywhere.
ALTER TABLE furniture DROP CONSTRAINT furniture_model_key_key;
CREATE INDEX furniture_model_key_idx ON furniture (model_key);
