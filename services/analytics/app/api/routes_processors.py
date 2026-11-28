from fastapi import APIRouter, Depends, Header

from app.core.security import verify_internal_token
from app.processors.csv_importer import validate_csv_import
from app.processors.metadata import prepare_certificate_data, process_assignment_metadata
from app.schemas.processors import (
    AssignmentMetadataRequest,
    AssignmentMetadataResponse,
    CertificatePrepRequest,
    CertificatePrepResponse,
    CSVImportValidateRequest,
    CSVImportValidateResponse,
)
from app.services.coordinator import run_timed

router = APIRouter(
    prefix="/internal/v1",
    tags=["Processors"],
    dependencies=[Depends(verify_internal_token)],
)


@router.post("/imports/csv/validate", response_model=CSVImportValidateResponse)
def validate_csv_endpoint(
    payload: CSVImportValidateRequest,
    x_correlation_id: str | None = Header(default=None),
) -> CSVImportValidateResponse:
    return run_timed(
        "validate_csv_import",
        x_correlation_id,
        lambda: validate_csv_import(payload),
    )


@router.post("/assignments/metadata", response_model=AssignmentMetadataResponse)
def assignment_metadata_endpoint(
    payload: AssignmentMetadataRequest,
    x_correlation_id: str | None = Header(default=None),
) -> AssignmentMetadataResponse:
    return run_timed(
        "process_assignment_metadata",
        x_correlation_id,
        lambda: process_assignment_metadata(payload),
    )


@router.post("/certificates/prepare", response_model=CertificatePrepResponse)
def prepare_certificate_endpoint(
    payload: CertificatePrepRequest,
    x_correlation_id: str | None = Header(default=None),
) -> CertificatePrepResponse:
    return run_timed(
        "prepare_certificate_data",
        x_correlation_id,
        lambda: prepare_certificate_data(payload),
    )
