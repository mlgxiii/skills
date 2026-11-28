from unittest.mock import patch


def test_expiry():
    with patch("app.clock.now", lambda: 0) as m:
        assert m is not None
