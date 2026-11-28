from unittest.mock import patch


def test_get():
    with patch("httpx.get") as m:
        assert m is not None
