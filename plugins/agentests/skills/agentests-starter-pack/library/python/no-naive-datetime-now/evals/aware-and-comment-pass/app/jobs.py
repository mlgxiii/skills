from datetime import datetime, timezone


def stamp() -> datetime:
    # not datetime.now(): that would be naive
    return datetime.now(timezone.utc)
