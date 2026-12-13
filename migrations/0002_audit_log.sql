-- The Activity log gets its own small table. Audit entries used to live in "records" next to everything else, where each one
-- carried nine search indexes it never uses (about 830 bytes per entry). Here an entry costs roughly 120 bytes, newest-first
-- paging uses the row number, and nothing else is indexed. Entries older than 30 days are deleted automatically.
CREATE TABLE IF NOT EXISTS audit_log (
  id        INTEGER PRIMARY KEY,   -- row number: grows with time, so "newest first" needs no index
  at        TEXT    NOT NULL,      -- when it happened (ISO time)
  actor     TEXT    NOT NULL,      -- staff id of who did it
  action    TEXT    NOT NULL,      -- e.g. delete-employees, payslips:issued
  record_id TEXT    NOT NULL,      -- the record it was done to
  detail    TEXT                   -- short note: what changed, or what was deleted
);

-- Move the existing entries across, oldest first so the row numbers follow time. Safe to run again: it only moves what is still in "records".
INSERT INTO audit_log (at, actor, action, record_id)
SELECT json_extract(snapshot, '$.at'), COALESCE(json_extract(snapshot, '$.actor'), ''), json_extract(snapshot, '$.action'), COALESCE(json_extract(snapshot, '$.recordId'), '')
FROM records
WHERE collection = 'portalAudit' AND json_extract(snapshot, '$.at') IS NOT NULL AND json_extract(snapshot, '$.action') IS NOT NULL
ORDER BY sort_at, id;

DELETE FROM records WHERE collection = 'portalAudit';
