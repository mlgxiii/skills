# No console.log outside the logger

Application code under `src/` logs through `log()` from `src/lib/logger.ts`, never `console.log`.

Exceptions: the logger itself.
