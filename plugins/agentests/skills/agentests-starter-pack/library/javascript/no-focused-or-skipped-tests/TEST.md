# No .only or .skip left in tests

Test files never keep `.only` (which silently skips every other test) or `.skip` / `xit` /
`xdescribe` (which hides a failing test). Remove it before committing; if a test must stay
disabled, delete it and link the issue instead.

Applies to `*.test.*`, `*.spec.*` and files under `__tests__/`.
