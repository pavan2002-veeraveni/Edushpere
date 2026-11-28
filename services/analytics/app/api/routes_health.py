from fastapi import APIRouter, Response

from app.core.config import get_settings

router = APIRouter(tags=["Health"])
_REQUEST_COUNT = 0


def increment_request_count() -> None:
    global _REQUEST_COUNT
    _REQUEST_COUNT += 1


@router.get("/health")
def health() -> dict[str, str]:
    settings = get_settings()
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": settings.service_version,
    }


@router.get("/ready")
def ready() -> dict[str, str]:
    settings = get_settings()
    return {
        "status": "ready",
        "service": settings.service_name,
        "version": settings.service_version,
    }


@router.get("/metrics")
def metrics() -> Response:
    body = (
        "# HELP edusphere_analytics_requests_total Total HTTP requests handled by analytics service\n"
        "# TYPE edusphere_analytics_requests_total counter\n"
        f"edusphere_analytics_requests_total {_REQUEST_COUNT}\n"
    )
    return Response(content=body, media_type="text/plain; version=0.0.4")
