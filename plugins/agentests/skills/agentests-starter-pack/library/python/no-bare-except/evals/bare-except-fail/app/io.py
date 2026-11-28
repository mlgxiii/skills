def read(path: str) -> str:
    try:
        return open(path).read()
    except:
        return ""
