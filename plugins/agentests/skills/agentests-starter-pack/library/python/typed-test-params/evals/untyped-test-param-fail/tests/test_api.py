def test_create(client, tmp_path: Path):
    assert client.post("/x").status_code == 201
