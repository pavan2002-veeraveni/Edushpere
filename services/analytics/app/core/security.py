import hmac

from fastapi import Header, HTTPException, status

from app.core.config import get_settings


def verify_internal_token(
    x_internal_service_token: str | None = Header(default=None),
) -> str:
    """Verify service-to-service token using constant-time comparison."""
    settings = get_settings()
    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token.encode("utf-8"),
        settings.analytics_internal_token.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "UNAUTHORIZED_INTERNAL_CALL",
                "message": "Invalid or missing X-Internal-Service-Token.",
            },
        )
    return x_internal_service_token
