"""Shared access-control helpers for the two panels (super admin / industry)."""
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app import models

MANAGE_ROLES = (models.UserRole.ADMIN, models.UserRole.FACTORY_OWNER)


def resolve_factory(db: Session, user: models.User, factory_id: Optional[int]) -> models.Factory:
    """Super admin may target any factory (factory_id required); everyone else gets their own."""
    if user.role == models.UserRole.ADMIN:
        if not factory_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "factory_id is required for super admin")
        fid = factory_id
    else:
        if not user.factory_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account is not linked to an industry yet")
        fid = user.factory_id
    factory = db.get(models.Factory, fid)
    if not factory:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Factory not found")
    return factory


def require_manager(user: models.User):
    if user.role not in MANAGE_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the industry owner or super admin can do this")


def require_admin(user: models.User):
    if user.role != models.UserRole.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Super admin only")


def check_device_access(user: models.User, device: models.Device):
    if user.role != models.UserRole.ADMIN and device.factory_id != user.factory_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not authorized for this node")
