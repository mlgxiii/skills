# Exported TypeScript API is not typed any

Exported functions, constants, types and classes in TypeScript never use `any` in the exported
line: callers lose all checking. Use `unknown`, a generic, or a real type.

Applies to `.ts` and `.tsx` files except tests and `.d.ts` files. Only the export line is checked; a
multi-line signature is caught only on its first line.
