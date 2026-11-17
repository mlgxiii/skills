# LinkedIn note length

A LinkedIn connection note (a draft in `runs/**/*.md` whose first line is `platform: linkedin`) is at
most 300 characters after the `---` line, LinkedIn's limit for a note. Longer notes get cut off or
rejected by the Connect dialog.

On a free LinkedIn account the limit is 200: change `300` to `200` in `test.yaml` and in the evals.

Exceptions: drafts for other platforms.
