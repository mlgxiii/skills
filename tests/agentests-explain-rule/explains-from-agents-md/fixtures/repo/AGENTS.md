# Agent rules for acme

- Code under src/acme/ logs with log() from acme.log, never print(); print is fine only in an `if __name__ == "__main__":` block.
- Tests never sleep to wait for something to happen: use wait_for() from acme.testing. sleep(0) to yield is fine.
- Keep functions short.
