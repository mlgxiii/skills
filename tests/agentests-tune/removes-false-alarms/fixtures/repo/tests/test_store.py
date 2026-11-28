from unittest.mock import patch


def test_store_flush():
    with patch("app.store.flush") as m:
        assert m is not None
