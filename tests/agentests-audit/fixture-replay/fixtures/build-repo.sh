#!/bin/sh
# Builds a small git repo with five first-parent commits by a person, Devin, and a person with Claude Code.
# Usage: sh build-repo.sh <dir>
set -e
d=$1; rm -rf "$d"; mkdir -p "$d/src" "$d/tests"; cd "$d"
git init -q
c() { GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL=a@example.com GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL=a@example.com git -c commit.gpgsign=false commit -q -m "$2"; }
printf '# Rules\n\n- Code under src/ never calls print(); use log() from src/logger.py.\n' > AGENTS.md
printf 'def log(msg):\n    pass\n' > src/logger.py
printf 'from logger import log\n\ndef main():\n    log("start")\n' > src/app.py
git add -A; c alice 'Initial commit'
printf 'def add(a, b):\n    return a + b\n' > src/util.py; git add -A; c alice 'Add util'
printf '    print("debug")\n' >> src/app.py; git add -A; c 'devin-ai-integration[bot]' 'Add debug output'
printf 'def test_add():\n    print("ok")\n' > tests/test_util.py; printf 'def sub(a, b):\n    return a - b\n' > src/b.py; git add -A
c bob 'Add sub

Co-Authored-By: Claude <noreply@anthropic.com>'
printf '\ndef mul(a, b):\n    print(a, b)\n    return a * b\n' >> src/util.py; git add -A; c alice 'Add mul'
