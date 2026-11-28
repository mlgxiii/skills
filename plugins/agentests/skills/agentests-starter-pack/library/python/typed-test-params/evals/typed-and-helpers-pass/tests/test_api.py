import pytest


def helper(x):
    return x


class TestApi:
    def test_get(self, client: TestClient, ids: dict[str, list[int]] = {}) -> None:
        assert helper(client)


@pytest.fixture
def user(db: Database) -> User:
    return db.create_user()
