# No naive datetime.now()

Python code never creates a naive datetime with `datetime.now()` (no time zone) or
`datetime.utcnow()` (deprecated, and naive). Pass a time zone: `datetime.now(timezone.utc)` or
`datetime.now(ZoneInfo("UTC"))`.

Exceptions: mentions in comments.
