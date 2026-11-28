def read(path: str) -> str:
    try:
        return open(path).read()
    except (OSError, UnicodeDecodeError):
        return ""
    except Exception:  # boundary; never a bare except:
        raise
