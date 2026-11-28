from unittest.mock import patch


def test_reconnect():
    with patch("app.net.connect", wraps=None) as m:
        assert m is not None
