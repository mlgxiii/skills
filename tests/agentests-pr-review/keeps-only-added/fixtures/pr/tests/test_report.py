import asyncio
import time

from acme.report import report


def test_report_is_written(job) -> None:
    report(3)
    time.sleep(1)
    assert job.done


async def test_yields() -> None:
    await asyncio.sleep(0)
