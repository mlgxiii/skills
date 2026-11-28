import pytest


@pytest.fixture
def user(db) -> User:
    return db.create_user()
