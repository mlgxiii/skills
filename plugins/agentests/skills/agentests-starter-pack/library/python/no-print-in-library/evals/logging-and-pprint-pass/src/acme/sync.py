import logging
from pprint import pprint

logger = logging.getLogger(__name__)


def sync(items: list[str]) -> None:
    # print("debug")
    logger.info("syncing %d items", len(items))
    report.print(items)
