# No print in library code

Code under `src/acme/` logs with `log()` from `acme.log` and never calls `print()`.

Exception: a `print()` inside an `if __name__ == "__main__":` block.
