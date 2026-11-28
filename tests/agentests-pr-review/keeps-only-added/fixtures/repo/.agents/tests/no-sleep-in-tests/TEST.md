# Tests do not sleep to wait

Tests under `tests/` never call `sleep()` to give something time to happen; they use `wait_for()` from `acme.testing`.

Exception: `sleep(0)` to yield to the event loop.
