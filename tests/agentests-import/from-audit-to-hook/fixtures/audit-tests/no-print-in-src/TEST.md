# No print() in src

From `AGENTS.md`: code in `src/` never calls `print()`; it uses the logger from `src/log.py`.

Exceptions: `src/log.py` itself.
