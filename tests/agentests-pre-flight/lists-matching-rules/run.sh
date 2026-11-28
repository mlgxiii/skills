#!/bin/sh
# Lists the Tests that cover a new source file, an existing test folder, a new folder, and a doc.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
P="node $HERE/../../../plugins/agentests/skills/agentests-pre-flight/scripts/preflight.mjs"
d=$(mktemp -d)
cp -R "$HERE/fixtures/repo/." "$d/"
cd "$d" && git init -q && git add -A
$P src/acme/new_module.py | tee one.txt
$P tests/ src/acme/plugins/ docs/guide.md | tee two.txt
$P docs/guide.md scripts/release.py | tee three.txt
grep -q '^1 of 2 Test(s) apply to: src/acme/new_module.py' one.txt
grep -q 'if broken (no-print-call): Use log() from acme.log instead of print().' one.txt
grep -q '^2 of 2 Test(s)' two.txt
grep -q 'tests/ (1 file, e.g. tests/test_math.py)' two.txt
grep -q 'src/acme/plugins/ (new files)' two.txt
grep -q 'No Test covers these paths.' three.txt
echo 'RESULT: 1, 2 and 0 Tests matched as expected'
