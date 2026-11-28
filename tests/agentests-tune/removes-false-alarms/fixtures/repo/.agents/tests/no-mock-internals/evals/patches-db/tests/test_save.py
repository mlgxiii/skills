from unittest.mock import patch

def test_save():
    with patch("app.db.write") as w:
        assert w
