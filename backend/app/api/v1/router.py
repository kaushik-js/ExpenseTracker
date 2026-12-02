from fastapi import APIRouter

from app.api.v1.accounts import router as accounts_router
from app.api.v1.backup import router as backup_router
from app.api.v1.bin import router as bin_router
from app.api.v1.categories import router as categories_router
from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.migration import router as migration_router
from app.api.v1.persons import router as persons_router
from app.api.v1.profile import router as profile_router
from app.api.v1.settlements import router as settlements_router
from app.api.v1.sync import router as sync_router
from app.api.v1.transactions import router as transactions_router
from app.api.v1.transfers import router as transfers_router

api_router = APIRouter()

api_router.include_router(profile_router)
api_router.include_router(accounts_router)
api_router.include_router(categories_router)
api_router.include_router(persons_router)
api_router.include_router(transactions_router)
api_router.include_router(settlements_router)
api_router.include_router(transfers_router)
api_router.include_router(bin_router)
api_router.include_router(backup_router)
api_router.include_router(dashboard_router)
api_router.include_router(migration_router)
api_router.include_router(sync_router)
