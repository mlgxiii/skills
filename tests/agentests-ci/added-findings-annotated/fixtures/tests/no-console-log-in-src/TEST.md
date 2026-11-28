# No console.log in source code

Code under `src/` does not call `console.log` or `console.debug`: use the project's logger. Leftover
debug output is the usual cause.

Exceptions: test files (`*.test.*`, `*.spec.*`), commented-out lines, and `console.warn` /
`console.error` for real errors. If the project logger itself lives under `src/`, exclude it in
`select.glob` (for example `src/**/!(logger).ts`).
