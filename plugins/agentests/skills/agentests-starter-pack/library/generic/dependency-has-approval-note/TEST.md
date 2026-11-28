# New dependencies carry an approval note

Each direct dependency in `requirements*.txt` and `go.mod` carries an approval note on its line:
`# approved: #123` (Python) or `// approved: #123` (Go), naming the issue or the person who approved
it. Transitive Go dependencies (`// indirect`) are exempt.

`package.json` cannot hold comments and is out of scope. Run with `--staged` or `--base` so only
files a change touches are checked, and annotate existing lines once when adopting the rule.
