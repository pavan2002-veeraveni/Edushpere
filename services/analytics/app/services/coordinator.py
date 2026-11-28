import time
from collections.abc import Callable

from app.core.logging import get_logger

logger = get_logger("edusphere.analytics.coordinator")


def run_timed[T](operation: str, correlation_id: str | None, fn: Callable[[], T]) -> T:
    start = time.perf_counter()
    result = fn()
    elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)
    logger.info(
        f"Completed {operation}",
        extra={
            "correlation_id": correlation_id,
            "extra_data": {"operation": operation, "durationMs": elapsed_ms},
        },
    )
    return result
