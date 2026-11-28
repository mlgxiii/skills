# No print() in library code

Library code does not call `print()`: it uses `logging` (or the project logger), so callers control
output. Command-line entry points may print.

Exempt: tests (`tests/`, `test_*.py`, `conftest.py`), `scripts/`, `examples/`, `docs/` and `__main__.py`.
A CLI module elsewhere (for example `cli.py`) should be excluded in `select.glob`.
