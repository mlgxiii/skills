# No bare except

Python code never uses a bare `except:`. It also catches `KeyboardInterrupt` and `SystemExit` and hides
the real error. Catch the exceptions you expect, or `except Exception:` at a boundary.
