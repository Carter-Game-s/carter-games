# Case history pagination

Full administrators can review older case notes and timeline entries through independent Older, Newer and Latest controls. Each panel holds at most 50 rows; paging does not reload the case, alter metadata or reset the relationship graph. Appended notes remain independent records. New entries do not shift an older cursor boundary or cause duplicate rows.

Case detail retains its existing notes/timeline arrays and adds accurate nullable nextNotes/nextTimeline cursors, calculated by reading at most 51 indexed rows. Same-origin POST /api/player-chat with op=admin, action=case-history and value={id,kind:"notes"|"timeline",before?} returns items and next. The helper independently enforces full administrator authorization; existing role/action checks and per-actor administrative rate limits also apply. Only the requested case and selected history kind are read. Cursors must be positive safe-integer numbers. Every page access is audited without copying note text or timeline evidence into general access logs.

Existing case/history indexes are reused. No new schema, migration, dependency, port, environment variable or service. No stored history is deleted or rewritten. Retain the capability-enforcing rollback floor; the previous message-review release is compatible with stored data. Old code shows only the latest 50 rows again, while retaining older evidence in the database.

Tests and release status appear in IMPLEMENTATION-CHECKPOINT.md and the production PROGRESS.md. Broader case requirements such as multiple assignees, evidence unlinking, delegated grants, appeals and retention administration remain unfinished.
