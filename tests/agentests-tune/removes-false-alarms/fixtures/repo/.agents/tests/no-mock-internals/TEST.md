# Tests mock only external services and time

From `AGENTS.md`: "Tests mock only external services, the network and time. Never mock the app's own code."

Exceptions: the clock (`now`), sleeps, and the network connection.
