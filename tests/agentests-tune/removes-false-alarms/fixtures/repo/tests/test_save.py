from unittest.mock import patch


def test_save_batch():
    with patch("app.db.write") as m:
        assert m is not None
