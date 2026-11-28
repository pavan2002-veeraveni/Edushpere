import time
import uuid

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.routes_analytics import router as analytics_router
from app.api.routes_grading import router as grading_router
from app.api.routes_health import increment_request_count
from app.api.routes_health import router as health_router
from app.api.routes_processors import router as processors_router
from app.core.config import get_settings
from app.core.logging import get_logger

settings = get_settings()
logger = get_logger("edusphere.analytics.app")

app = FastAPI(
    title="EduSphere Grading & Learning Analytics Service",
    version=settings.service_version,
    description="Stateless FastAPI computational microservice for deterministic grading, CSV/metadata processing, certificate preparation, and cohort/at-risk learning analytics.",
)


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    increment_request_count()
    correlation_id = request.headers.get("x-correlation-id") or str(uuid.uuid4())
    start = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000.0, 2)
    response.headers["X-Correlation-Id"] = correlation_id
    logger.info(
        f"{request.method} {request.url.path}",
        extra={
            "correlation_id": correlation_id,
            "extra_data": {
                "method": request.method,
                "path": request.url.path,
                "statusCode": response.status_code,
                "durationMs": duration_ms,
            },
        },
    )
    return response


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid request payload",
                "details": jsonable_encoder(exc.errors()),
            },
        },
    )


app.include_router(health_router)
app.include_router(grading_router)
app.include_router(processors_router)
app.include_router(analytics_router)
