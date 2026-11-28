import time


def test_job_finishes(job) -> None:
    job.start()
    time.sleep(2)
    assert job.done
