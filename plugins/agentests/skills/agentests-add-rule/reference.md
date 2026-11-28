# add-rule reference

## How an assertion decides

An assertion runs `grep`, then `decide`, then `reason`. A file is flagged only when it fails every
stage it has. `grep` fails when the pattern matches. `decide` and `reason` take a statement that must
be true for the file to pass. Put `grep` first so the model sees only suspicious files.

## grep

- A JavaScript regex, run on the whole file with only the `g` flag.
- `^` and `$` anchor to the file. Use `(?:^|\n)` for the start of a line.
- `.` does not cross newlines. Use `[\s\S]` when it must.
- A plain pattern also matches comments and strings. Skip `//` comments with a lookbehind,
  `(?<!//[^\n]*)console\.log\(`, and `#` comments with `(?:^|\n)[^#\n]*pattern`. Add a `pass` eval
  with the word in a comment.
- A list of patterns flags the file when any of them matches.

## glob

- minimatch, dotfiles included. `.agents/`, `.git/` and `node_modules/` are ignored by default.
- Exclude inside a segment: `src/**/!(logger).ts`, `src/**/!(repositories)/*.ts`.
- A glob that starts with `!` is refused by `validate`.
- A select `grep` that compliant files can't match makes them skip instead of pass: your `pass` evals
  then fail.

## Evals

`evals/<case>/eval.yaml` holds `expect: fail|pass|skip`. Every other file in the folder sits at its
real path, as if the folder were the repository root.

## What keyless proves

| Test | fail eval | pass eval | skip eval |
| --- | --- | --- | --- |
| grep only | must fail | must pass | must skip |
| with decide or reason | must fail | pass, or fail (near miss for the model) | must skip |
