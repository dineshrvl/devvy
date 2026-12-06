"""
PostgreSQL models for SaaS platform.
Extends the existing SQLAlchemy model pattern with subscription, payment, and usage tracking.
"""
from sqlalchemy import (
    Column, String, Boolean, Integer, Float, DateTime, Text, JSON, ForeignKey,
    Index, UniqueConstraint
)
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.sql import func
import uuid

Base = declarative_base()


def gen_uuid():
    return str(uuid.uuid4())


class UserPG(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=gen_uuid)
    email = Column(String, unique=True, nullable=False, index=True)
    name = Column(String, default="")
    hashed_password = Column(String, nullable=False)
    role = Column(String, default="user")
    is_active = Column(Boolean, default=True)
    email_verified = Column(Boolean, default=False)
    site_id = Column(String, default="")
    subscription_tier = Column(String, default="free")  # free, pro
    subscription_expires_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())

    # Password reset
    reset_token = Column(String, nullable=True)
    reset_token_expires = Column(DateTime, nullable=True)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    site_id = Column(String, nullable=False, index=True)
    plan_id = Column(String, nullable=False)  # e.g., "pro-monthly", "pro-yearly"
    status = Column(String, default="active")  # active, cancelled, expired, past_due
    razorpay_subscription_id = Column(String, nullable=True, index=True)
    razorpay_plan_id = Column(String, nullable=True)
    amount = Column(Integer, default=0)  # in paise
    currency = Column(String, default="INR")
    interval = Column(String, default="month")  # month, year
    period_start = Column(DateTime, nullable=True)
    period_end = Column(DateTime, nullable=True)
    cancelled_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, server_default=func.now())
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("ix_subscriptions_user_site", "user_id", "site_id"),
    )


class Payment(Base):
    __tablename__ = "payments"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    subscription_id = Column(String, ForeignKey("subscriptions.id"), nullable=True)
    site_id = Column(String, nullable=False)
    amount = Column(Integer, nullable=False)  # in paise
    currency = Column(String, default="INR")
    status = Column(String, default="pending")  # pending, captured, failed, refunded
    razorpay_order_id = Column(String, nullable=True, index=True)
    razorpay_payment_id = Column(String, nullable=True, unique=True)
    razorpay_signature = Column(String, nullable=True)
    method = Column(String, nullable=True)  # card, upi, netbanking, wallet
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, server_default=func.now())


class UsageTracking(Base):
    __tablename__ = "usage_tracking"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, nullable=True, index=True)  # nullable for anonymous
    session_id = Column(String, nullable=True, index=True)
    site_id = Column(String, nullable=False)
    tool_id = Column(String, nullable=False)
    action = Column(String, default="use")  # use, copy, download, export
    date = Column(DateTime, server_default=func.now())
    count = Column(Integer, default=1)

    __table_args__ = (
        Index("ix_usage_user_tool_date", "user_id", "tool_id", "date"),
    )


class ToolConfigPG(Base):
    __tablename__ = "tool_configs"

    tool_id = Column(String, primary_key=True)
    tool_name = Column(String, default="")
    is_premium = Column(Boolean, default=False)
    description = Column(String, default="")


class CollectionPG(Base):
    __tablename__ = "collections"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    description = Column(String, default="")
    created_at = Column(DateTime, server_default=func.now())


class FolderPG(Base):
    __tablename__ = "folders"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    collection_id = Column(String, ForeignKey("collections.id"), nullable=False, index=True)
    parent_folder_id = Column(String, nullable=True)
    name = Column(String, nullable=False)
    created_at = Column(DateTime, server_default=func.now())


class SavedItemPG(Base):
    __tablename__ = "saved_items"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    collection_id = Column(String, ForeignKey("collections.id"), nullable=False, index=True)
    folder_id = Column(String, nullable=True)
    name = Column(String, nullable=False)
    description = Column(String, default="")
    tool_id = Column(String, nullable=False)
    tool_data = Column(JSON, default=dict)
    created_at = Column(DateTime, server_default=func.now())


class FavoritePG(Base):
    __tablename__ = "favorites"

    id = Column(String, primary_key=True, default=gen_uuid)
    user_id = Column(String, ForeignKey("users.id"), nullable=False, index=True)
    tool_id = Column(String, nullable=False)
    created_at = Column(DateTime, server_default=func.now())

    __table_args__ = (
        UniqueConstraint("user_id", "tool_id", name="uq_user_tool_favorite"),
    )
