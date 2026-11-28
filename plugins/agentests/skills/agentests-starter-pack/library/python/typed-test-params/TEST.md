# Test functions and fixtures have typed parameters

Every parameter of a pytest test function (`def test_...`) or fixture (`@pytest.fixture`) has a type
annotation, except `self` and `cls`: `def test_create(client: TestClient, tmp_path: Path)`.

Applies to `test_*.py`, `*_test.py` and `conftest.py`. Adapted from the Prefect repository's
`tests-fully-typed` rule.
