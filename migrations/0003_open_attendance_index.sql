-- The Overview refreshes open shifts frequently. Index only open attendance records
-- so historical attendance does not need to be scanned and closed records add no entries.
CREATE INDEX records_open_attendance ON records
  (collection, json_extract(snapshot, '$.attendanceClockOpen'), record_date DESC, id)
WHERE collection = 'portal_attendance'
  AND json_extract(snapshot, '$.attendanceClockOpen') = 1;
