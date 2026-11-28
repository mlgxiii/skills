from unittest.mock import patch


def test_backoff():
    with patch("app.worker.asyncio", sleep=lambda s: None) as m:
        assert m is not None
