#!/bin/sh
# Builds a git repo whose first-parent commits cover each author type, a swapped violation and a message rule.
# Usage: sh build-repo.sh <dir>
set -e
d=$1; rm -rf "$d"; mkdir -p "$d/src"; cd "$d"
git init -q
c() { GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL=a@example.com GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL=a@example.com git -c commit.gpgsign=false commit -q -m "$2"; }
printf '# Rules\n\n- Code under src/ never calls print(); use log() from src/logger.py.\n- Commit messages carry no AI attribution lines.\n- Run the tests before you push.\n' > AGENTS.md
printf 'def log(msg):\n    pass\n' > src/logger.py
printf 'def main():\n    print("old")\n' > src/app.py
git add -A; c alice 'Initial commit'
# A release bot is a bot, not an agent: its print() is not checked.
printf 'VERSION = "1.0"\nprint(VERSION)\n' > src/version.py; git add -A; c 'openhands-release-bot[bot]' 'Release 1.0'
# Sentry's coding agent.
printf 'def a():\n    print("a")\n' > src/a.py; git add -A; c 'sentry-junior[bot]' 'Add a'
# A person with a Claude Code trailer: an agent PR, and a message-rule violation.
printf 'def b():\n    return 2\n' > src/b.py; git add -A
c carol 'Add b

Co-Authored-By: Claude <noreply@anthropic.com>'
# A swap: one print() removed, another added in the same file. The match count stays the same.
printf 'def main():\n    print("new")\n' > src/app.py; git add -A; c dave 'Change the greeting'
# Touches a file with a print() already in it, adds none.
printf '\ndef other():\n    return 1\n' >> src/app.py; git add -A; c erin 'Add other'
# A dependency bot with an agent trailer stays a bot.
printf 'print("dep")\n' > src/dep.py; git add -A
c 'renovate[bot]' 'Update deps

Co-authored-by: Claude <noreply@anthropic.com>'
# The repository's own agent, named with --agents.
printf 'def c():\n    return 3\n' > src/c.py; git add -A; c acme-coder 'Add c'
