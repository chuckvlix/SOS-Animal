"""Thin FastAPI router for lost pet reports, public board, and admin moderation."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status

from app.core.database import SessionDep
from app.core.dependencies import CurrentUser, require_role
from app.core.rate_limit import get_client_ip_key, get_user_or_ip_key, limiter
from app.core.storage import (
    S3ClientProtocol,
    S3DocumentClientProtocol,
    get_internal_s3_client,
    get_s3_client,
)
from app.modules.auth.models import User, UserRole
from app.modules.lost_pets import service
from app.modules.lost_pets.models import LostPetSpecies, LostPetStatus
from app.modules.lost_pets.schemas import (
    LostPetAdminRead,
    LostPetArchiveRequest,
    LostPetCreateRequest,
    LostPetOwnerRead,
    LostPetPublicCardRead,
    LostPetPublicDetailRead,
    LostPetStatsRead,
    LostPetUpdateRequest,
)

router = APIRouter(prefix="/lost-pets", tags=["Lost Pets"])

AdminUser = Annotated[User, Depends(require_role([UserRole.ADMIN]))]
PublicS3Client = Annotated[S3ClientProtocol, Depends(get_s3_client)]
InternalS3Client = Annotated[S3DocumentClientProtocol, Depends(get_internal_s3_client)]


@router.get("", response_model=list[LostPetPublicCardRead])
def list_public_lost_pets(
    session: SessionDep,
    public_s3_client: PublicS3Client,
    species: LostPetSpecies | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[LostPetPublicCardRead]:
    """List lean public cards for active lost pets, searching only species, name, and zone."""
    return service.list_public_lost_pets(
        session=session,
        public_s3_client=public_s3_client,
        species=species,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.get("/me", response_model=list[LostPetOwnerRead])
def list_my_lost_pets(
    current_user: CurrentUser,
    session: SessionDep,
    public_s3_client: PublicS3Client,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[LostPetOwnerRead]:
    """List all lost pet reports created by the authenticated citizen."""
    return service.list_owner_lost_pets(
        session=session,
        current_user=current_user,
        public_s3_client=public_s3_client,
        limit=limit,
        offset=offset,
    )


@router.get("/admin/stats", response_model=LostPetStatsRead)
def get_lost_pet_stats(
    _admin_user: AdminUser,
    session: SessionDep,
) -> LostPetStatsRead:
    """Return lost pet metrics separating active, owner-found, and admin-archived counts."""
    return service.get_admin_lost_pet_stats(session=session)


@router.get("/admin", response_model=list[LostPetAdminRead])
def list_admin_lost_pets(
    _admin_user: AdminUser,
    session: SessionDep,
    public_s3_client: PublicS3Client,
    status_filter: Annotated[LostPetStatus | None, Query(alias="status")] = None,
    species: LostPetSpecies | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[LostPetAdminRead]:
    """List lost pet reports with reporter metadata for admin moderation."""
    return service.list_admin_lost_pets(
        session=session,
        public_s3_client=public_s3_client,
        status_filter=status_filter,
        species=species,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.post("/admin/{pet_id}/archive", response_model=LostPetAdminRead)
def archive_lost_pet(
    pet_id: uuid.UUID,
    payload: LostPetArchiveRequest,
    _admin_user: AdminUser,
    session: SessionDep,
    public_s3_client: PublicS3Client,
) -> LostPetAdminRead:
    """Archive a false or inappropriate active lost pet report (administrator only)."""
    return service.archive_lost_pet_admin(
        session=session,
        pet_id=pet_id,
        payload=payload,
        public_s3_client=public_s3_client,
    )


@router.delete("/admin/{pet_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lost_pet(
    pet_id: uuid.UUID,
    _admin_user: AdminUser,
    session: SessionDep,
    internal_s3_client: InternalS3Client,
) -> None:
    """Permanently delete a lost pet report and its photo object (administrator only)."""
    service.delete_lost_pet_admin(
        session=session,
        pet_id=pet_id,
        internal_s3_client=internal_s3_client,
    )


@router.get("/{pet_id}", response_model=LostPetPublicDetailRead)
@limiter.limit("60/minute", key_func=get_client_ip_key)
def get_public_lost_pet(
    request: Request,
    pet_id: uuid.UUID,
    session: SessionDep,
    public_s3_client: PublicS3Client,
) -> LostPetPublicDetailRead:
    """Return full public details for an active EXTRAVIADA report modal."""
    _ = request
    return service.get_public_lost_pet_detail(
        session=session,
        public_s3_client=public_s3_client,
        pet_id=pet_id,
    )


@router.post("", response_model=LostPetOwnerRead, status_code=status.HTTP_201_CREATED)
@limiter.limit("15/hour", key_func=get_user_or_ip_key)
def create_lost_pet(
    request: Request,
    payload: LostPetCreateRequest,
    current_user: CurrentUser,
    session: SessionDep,
    internal_s3_client: InternalS3Client,
    public_s3_client: PublicS3Client,
) -> LostPetOwnerRead:
    """Create and immediately publish a lost pet report for the authenticated citizen."""
    _ = request
    return service.create_lost_pet(
        session=session,
        current_user=current_user,
        payload=payload,
        internal_s3_client=internal_s3_client,
        public_s3_client=public_s3_client,
    )


@router.patch("/{pet_id}", response_model=LostPetOwnerRead)
def update_lost_pet(
    pet_id: uuid.UUID,
    payload: LostPetUpdateRequest,
    current_user: CurrentUser,
    session: SessionDep,
    internal_s3_client: InternalS3Client,
    public_s3_client: PublicS3Client,
) -> LostPetOwnerRead:
    """Update fields on an owner's active EXTRAVIADA lost pet report."""
    return service.update_lost_pet(
        session=session,
        current_user=current_user,
        pet_id=pet_id,
        payload=payload,
        internal_s3_client=internal_s3_client,
        public_s3_client=public_s3_client,
    )


@router.post("/{pet_id}/mark-found", response_model=LostPetOwnerRead)
def mark_lost_pet_found(
    pet_id: uuid.UUID,
    current_user: CurrentUser,
    session: SessionDep,
    public_s3_client: PublicS3Client,
) -> LostPetOwnerRead:
    """Mark an owner's active lost pet report as ENCONTRADA and lock further edits."""
    return service.mark_lost_pet_found(
        session=session,
        current_user=current_user,
        pet_id=pet_id,
        public_s3_client=public_s3_client,
    )
