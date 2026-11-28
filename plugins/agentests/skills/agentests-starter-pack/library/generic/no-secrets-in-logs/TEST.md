# No secrets or API keys in logs

Log and print calls never write a secret: an API key, access token, password, client secret or
authorization header. Logging that a secret was loaded or rotated is fine; logging its value is not.

Applies to source files in any language. Exceptions: a value that is masked before it is logged
(`mask(token)`, `token[:4] + "..."`), which the model stage clears.
