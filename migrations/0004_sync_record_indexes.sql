-- Rebuild the searchable values from the authoritative snapshots for existing records.
UPDATE records
SET workflow_state = json_extract(snapshot, '$.state')
WHERE collection = 'portalEmployeeAccess'
  AND workflow_state IS NOT json_extract(snapshot, '$.state');

UPDATE records
SET record_date = json_extract(snapshot, '$.input.date')
WHERE collection = 'portal_agreements'
  AND record_date IS NOT json_extract(snapshot, '$.input.date');
