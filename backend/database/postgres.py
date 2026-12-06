"""
PostgreSQL database implementation for SaaS platform.
Full implementation of all DatabaseBase operations.
"""
import os
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any
import uuid

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import select, update, delete, and_, func

from database.base import DatabaseBase
from database.models_postgres import (
    Base, UserPG, Subscription, Payment, UsageTracking,
    ToolConfigPG, CollectionPG, FolderPG, SavedItemPG, FavoritePG,
)


class PostgresDatabase(DatabaseBase):
    def __init__(self):
        self.database_url = os.environ.get(
            "DATABASE_URL",
            "postgresql+asyncpg://devvy:devvy@localhost:5432/devvy_saas"
        )
        self.engine = None
        self.session_factory = None

    async def connect(self):
        self.engine = create_async_engine(self.database_url, echo=False, pool_size=20)
        self.session_factory = async_sessionmaker(self.engine, class_=AsyncSession, expire_on_commit=False)
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def disconnect(self):
        if self.engine:
            await self.engine.dispose()

    def _session(self):
        return self.session_factory()

    # ---- User operations ----

    async def create_user(self, user_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            user = UserPG(
                id=user_data.get("id", str(uuid.uuid4())),
                email=user_data["email"],
                name=user_data.get("name", ""),
                hashed_password=user_data["hashed_password"],
                role=user_data.get("role", "user"),
                site_id=user_data.get("site_id", ""),
            )
            session.add(user)
            await session.commit()
            await session.refresh(user)
            return self._user_to_dict(user)

    async def get_user_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(UserPG).where(UserPG.email == email))
            user = result.scalar_one_or_none()
            return self._user_to_dict(user) if user else None

    async def get_user_by_id(self, user_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(UserPG).where(UserPG.id == user_id))
            user = result.scalar_one_or_none()
            return self._user_to_dict(user) if user else None

    async def update_user(self, user_id: str, update_data: Dict[str, Any]) -> bool:
        async with self._session() as session:
            await session.execute(update(UserPG).where(UserPG.id == user_id).values(**update_data))
            await session.commit()
            return True

    # ---- Organization (not used in SaaS, but required by base) ----

    async def create_organization(self, org_data):
        return org_data

    async def get_organization(self, org_id):
        return None

    async def get_organizations(self):
        return []

    # ---- Tool Config ----

    async def get_tool_configs(self) -> List[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(ToolConfigPG))
            return [{"tool_id": t.tool_id, "tool_name": t.tool_name, "is_premium": t.is_premium, "description": t.description} for t in result.scalars().all()]

    async def get_tool_config(self, tool_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(ToolConfigPG).where(ToolConfigPG.tool_id == tool_id))
            t = result.scalar_one_or_none()
            if not t:
                return None
            return {"tool_id": t.tool_id, "tool_name": t.tool_name, "is_premium": t.is_premium, "description": t.description}

    async def upsert_tool_config(self, tool_id: str, config_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            result = await session.execute(select(ToolConfigPG).where(ToolConfigPG.tool_id == tool_id))
            config = result.scalar_one_or_none()
            data = {k: v for k, v in config_data.items() if k != "tool_id"}
            if config:
                for key, value in data.items():
                    if hasattr(config, key):
                        setattr(config, key, value)
            else:
                config = ToolConfigPG(tool_id=tool_id, **data)
                session.add(config)
            await session.commit()
            return {"tool_id": config.tool_id, "tool_name": config.tool_name, "is_premium": config.is_premium}

    # ---- Collections ----

    async def create_collection(self, user_id: str, collection_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            c = CollectionPG(
                id=collection_data.get("id", str(uuid.uuid4())),
                user_id=user_id,
                name=collection_data["name"],
                description=collection_data.get("description", ""),
            )
            session.add(c)
            await session.commit()
            await session.refresh(c)
            return self._model_dict(c, ["id", "user_id", "name", "description", "created_at"])

    async def get_collections(self, user_id: str) -> List[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(
                select(CollectionPG).where(CollectionPG.user_id == user_id).order_by(CollectionPG.created_at.desc())
            )
            return [self._model_dict(c, ["id", "user_id", "name", "description", "created_at"]) for c in result.scalars().all()]

    async def update_collection(self, collection_id: str, user_id: str, update_data: Dict[str, Any]) -> bool:
        async with self._session() as session:
            await session.execute(
                update(CollectionPG).where(and_(CollectionPG.id == collection_id, CollectionPG.user_id == user_id)).values(**update_data)
            )
            await session.commit()
            return True

    async def delete_collection(self, collection_id: str, user_id: str) -> bool:
        async with self._session() as session:
            await session.execute(delete(SavedItemPG).where(and_(SavedItemPG.collection_id == collection_id, SavedItemPG.user_id == user_id)))
            await session.execute(delete(FolderPG).where(and_(FolderPG.collection_id == collection_id, FolderPG.user_id == user_id)))
            await session.execute(delete(CollectionPG).where(and_(CollectionPG.id == collection_id, CollectionPG.user_id == user_id)))
            await session.commit()
            return True

    # ---- Folders ----

    async def create_folder(self, folder_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            f = FolderPG(
                id=folder_data.get("id", str(uuid.uuid4())),
                user_id=folder_data["user_id"],
                collection_id=folder_data["collection_id"],
                parent_folder_id=folder_data.get("parent_folder_id"),
                name=folder_data["name"],
            )
            session.add(f)
            await session.commit()
            await session.refresh(f)
            return self._model_dict(f, ["id", "user_id", "collection_id", "parent_folder_id", "name", "created_at"])

    async def get_folders(self, collection_id: str, user_id: str) -> List[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(
                select(FolderPG).where(and_(FolderPG.collection_id == collection_id, FolderPG.user_id == user_id))
            )
            return [self._model_dict(f, ["id", "user_id", "collection_id", "parent_folder_id", "name", "created_at"]) for f in result.scalars().all()]

    async def update_folder(self, folder_id: str, user_id: str, update_data: Dict[str, Any]) -> bool:
        async with self._session() as session:
            await session.execute(update(FolderPG).where(and_(FolderPG.id == folder_id, FolderPG.user_id == user_id)).values(**update_data))
            await session.commit()
            return True

    async def delete_folder(self, folder_id: str, user_id: str) -> bool:
        async with self._session() as session:
            await session.execute(delete(SavedItemPG).where(and_(SavedItemPG.folder_id == folder_id, SavedItemPG.user_id == user_id)))
            await session.execute(delete(FolderPG).where(and_(FolderPG.id == folder_id, FolderPG.user_id == user_id)))
            await session.commit()
            return True

    async def get_folder(self, folder_id: str, user_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(FolderPG).where(and_(FolderPG.id == folder_id, FolderPG.user_id == user_id)))
            f = result.scalar_one_or_none()
            return self._model_dict(f, ["id", "user_id", "collection_id", "parent_folder_id", "name", "created_at"]) if f else None

    # ---- Saved Items ----

    async def create_saved_item(self, item_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            item = SavedItemPG(
                id=item_data.get("id", str(uuid.uuid4())),
                user_id=item_data["user_id"],
                collection_id=item_data["collection_id"],
                folder_id=item_data.get("folder_id"),
                name=item_data["name"],
                description=item_data.get("description", ""),
                tool_id=item_data["tool_id"],
                tool_data=item_data.get("tool_data", {}),
            )
            session.add(item)
            await session.commit()
            await session.refresh(item)
            return self._model_dict(item, ["id", "user_id", "collection_id", "folder_id", "name", "description", "tool_id", "tool_data", "created_at"])

    async def get_saved_items(self, collection_id: str, user_id: str) -> List[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(
                select(SavedItemPG).where(and_(SavedItemPG.collection_id == collection_id, SavedItemPG.user_id == user_id))
            )
            return [self._model_dict(i, ["id", "user_id", "collection_id", "folder_id", "name", "description", "tool_id", "tool_data", "created_at"]) for i in result.scalars().all()]

    async def get_saved_item(self, item_id: str, user_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(SavedItemPG).where(and_(SavedItemPG.id == item_id, SavedItemPG.user_id == user_id)))
            i = result.scalar_one_or_none()
            return self._model_dict(i, ["id", "user_id", "collection_id", "folder_id", "name", "description", "tool_id", "tool_data", "created_at"]) if i else None

    async def delete_saved_items_by_folder(self, folder_id: str, user_id: str) -> int:
        async with self._session() as session:
            result = await session.execute(delete(SavedItemPG).where(and_(SavedItemPG.folder_id == folder_id, SavedItemPG.user_id == user_id)))
            await session.commit()
            return result.rowcount

    async def delete_saved_items_by_collection(self, collection_id: str, user_id: str) -> int:
        async with self._session() as session:
            result = await session.execute(delete(SavedItemPG).where(and_(SavedItemPG.collection_id == collection_id, SavedItemPG.user_id == user_id)))
            await session.commit()
            return result.rowcount

    # ---- Favorites ----

    async def add_favorite(self, user_id: str, tool_id: str) -> Dict[str, Any]:
        async with self._session() as session:
            # Check if already favorited
            existing = await session.execute(
                select(FavoritePG).where(and_(FavoritePG.user_id == user_id, FavoritePG.tool_id == tool_id))
            )
            if existing.scalar_one_or_none():
                return {"user_id": user_id, "tool_id": tool_id}
            fav = FavoritePG(id=str(uuid.uuid4()), user_id=user_id, tool_id=tool_id)
            session.add(fav)
            await session.commit()
            return {"user_id": user_id, "tool_id": tool_id}

    async def remove_favorite(self, user_id: str, tool_id: str) -> bool:
        async with self._session() as session:
            await session.execute(delete(FavoritePG).where(and_(FavoritePG.user_id == user_id, FavoritePG.tool_id == tool_id)))
            await session.commit()
            return True

    async def get_favorites(self, user_id: str) -> List[str]:
        async with self._session() as session:
            result = await session.execute(select(FavoritePG.tool_id).where(FavoritePG.user_id == user_id))
            return [row[0] for row in result.all()]

    # ---- Subscription operations ----

    async def create_subscription(self, sub_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            sub = Subscription(id=sub_data.get("id", str(uuid.uuid4())), **{k: v for k, v in sub_data.items() if k != "id"})
            session.add(sub)
            await session.commit()
            await session.refresh(sub)
            return self._sub_to_dict(sub)

    async def get_active_subscription(self, user_id: str, site_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(
                select(Subscription).where(and_(Subscription.user_id == user_id, Subscription.site_id == site_id, Subscription.status == "active")).order_by(Subscription.created_at.desc())
            )
            sub = result.scalar_one_or_none()
            return self._sub_to_dict(sub) if sub else None

    async def update_subscription(self, sub_id: str, update_data: Dict[str, Any]) -> bool:
        async with self._session() as session:
            await session.execute(update(Subscription).where(Subscription.id == sub_id).values(**update_data))
            await session.commit()
            return True

    async def get_user_subscriptions(self, user_id: str) -> List[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(Subscription).where(Subscription.user_id == user_id).order_by(Subscription.created_at.desc()))
            return [self._sub_to_dict(s) for s in result.scalars().all()]

    # ---- Payment operations ----

    async def create_payment(self, payment_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            payment = Payment(id=payment_data.get("id", str(uuid.uuid4())), **{k: v for k, v in payment_data.items() if k != "id"})
            session.add(payment)
            await session.commit()
            await session.refresh(payment)
            return self._payment_to_dict(payment)

    async def get_payment_by_order_id(self, order_id: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(Payment).where(Payment.razorpay_order_id == order_id))
            p = result.scalar_one_or_none()
            return self._payment_to_dict(p) if p else None

    async def update_payment(self, payment_id: str, update_data: Dict[str, Any]) -> bool:
        async with self._session() as session:
            await session.execute(update(Payment).where(Payment.id == payment_id).values(**update_data))
            await session.commit()
            return True

    async def get_user_payments(self, user_id: str, site_id: str = None) -> List[Dict[str, Any]]:
        async with self._session() as session:
            query = select(Payment).where(Payment.user_id == user_id)
            if site_id:
                query = query.where(Payment.site_id == site_id)
            result = await session.execute(query.order_by(Payment.created_at.desc()))
            return [self._payment_to_dict(p) for p in result.scalars().all()]

    # ---- Usage tracking ----

    async def track_usage(self, usage_data: Dict[str, Any]) -> Dict[str, Any]:
        async with self._session() as session:
            usage = UsageTracking(id=str(uuid.uuid4()), **usage_data)
            session.add(usage)
            await session.commit()
            return {"id": usage.id}

    async def get_usage_count(self, user_id: str, tool_id: str, site_id: str, date: datetime = None) -> int:
        async with self._session() as session:
            if date is None:
                date = datetime.now(timezone.utc)
            start = date.replace(hour=0, minute=0, second=0, microsecond=0)
            end = start + timedelta(days=1)
            result = await session.execute(
                select(func.coalesce(func.sum(UsageTracking.count), 0)).where(
                    and_(UsageTracking.user_id == user_id, UsageTracking.tool_id == tool_id, UsageTracking.site_id == site_id, UsageTracking.date >= start, UsageTracking.date < end)
                )
            )
            return result.scalar() or 0

    # ---- Password reset ----

    async def set_reset_token(self, email: str, token: str, expires: datetime) -> bool:
        async with self._session() as session:
            result = await session.execute(update(UserPG).where(UserPG.email == email).values(reset_token=token, reset_token_expires=expires))
            await session.commit()
            return result.rowcount > 0

    async def get_user_by_reset_token(self, token: str) -> Optional[Dict[str, Any]]:
        async with self._session() as session:
            result = await session.execute(select(UserPG).where(and_(UserPG.reset_token == token, UserPG.reset_token_expires > datetime.now(timezone.utc))))
            user = result.scalar_one_or_none()
            return self._user_to_dict(user) if user else None

    # ---- Helpers ----

    @staticmethod
    def _model_dict(obj, fields):
        if not obj:
            return None
        d = {}
        for f in fields:
            val = getattr(obj, f, None)
            if isinstance(val, datetime):
                val = val.isoformat()
            d[f] = val
        return d

    @staticmethod
    def _user_to_dict(user):
        if not user:
            return None
        return {
            "id": user.id, "email": user.email, "name": user.name, "role": user.role,
            "is_active": user.is_active, "email_verified": user.email_verified,
            "site_id": user.site_id, "subscription_tier": user.subscription_tier,
            "subscription_expires_at": user.subscription_expires_at.isoformat() if user.subscription_expires_at else None,
            "created_at": user.created_at.isoformat() if user.created_at else None,
            "hashed_password": user.hashed_password,
        }

    @staticmethod
    def _sub_to_dict(sub):
        if not sub:
            return None
        return {
            "id": sub.id, "user_id": sub.user_id, "site_id": sub.site_id, "plan_id": sub.plan_id,
            "status": sub.status, "razorpay_subscription_id": sub.razorpay_subscription_id,
            "amount": sub.amount, "currency": sub.currency, "interval": sub.interval,
            "period_start": sub.period_start.isoformat() if sub.period_start else None,
            "period_end": sub.period_end.isoformat() if sub.period_end else None,
            "cancelled_at": sub.cancelled_at.isoformat() if sub.cancelled_at else None,
            "created_at": sub.created_at.isoformat() if sub.created_at else None,
        }

    @staticmethod
    def _payment_to_dict(payment):
        if not payment:
            return None
        return {
            "id": payment.id, "user_id": payment.user_id, "subscription_id": payment.subscription_id,
            "site_id": payment.site_id, "amount": payment.amount, "currency": payment.currency,
            "status": payment.status, "razorpay_order_id": payment.razorpay_order_id,
            "razorpay_payment_id": payment.razorpay_payment_id, "method": payment.method,
            "description": payment.description,
            "created_at": payment.created_at.isoformat() if payment.created_at else None,
        }
