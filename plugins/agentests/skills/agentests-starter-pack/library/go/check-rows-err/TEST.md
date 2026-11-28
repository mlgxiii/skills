# Check rows.Err() after iterating rows

After iterating database rows with `for rows.Next()` (database/sql, pgx), check `rows.Err()` and
handle the error before treating the result as complete: `Next` returns false on a network or
decoding error as well as at the end.

Adapted from a rule in a public Go repository (pgx). The check looks for a `<x>.Err()` call anywhere
after the loop, on the same variable.
