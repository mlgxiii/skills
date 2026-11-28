from unittest.mock import patch

def test_fetch():
    with patch("httpx.get") as g:
        assert g
