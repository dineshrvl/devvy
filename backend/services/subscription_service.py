"""
Subscription lifecycle management service.
Coordinates between Razorpay, database, and user state.
"""
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any
import uuid

from services import razorpay_service


# Plan definitions (amount in paise)
PLANS = {
    "pro-monthly": {"amount": 19900, "currency": "INR", "interval": "month", "months": 1},
    "pro-yearly": {"amount": 149900, "currency": "INR", "interval": "year", "months": 12},
}


async def create_checkout_order(db, user_id: str, site_id: str, plan_id: str) -> Dict[str, Any]:
    """Create a Razorpay order for subscription checkout."""
    plan = PLANS.get(plan_id)
    if not plan:
        raise ValueError(f"Unknown plan: {plan_id}")

    # Create Razorpay order
    receipt = f"sub_{user_id[:8]}_{plan_id}_{uuid.uuid4().hex[:8]}"
    order = razorpay_service.create_order(
        amount_paise=plan["amount"],
        currency=plan["currency"],
        receipt=receipt,
        notes={
            "user_id": user_id,
            "site_id": site_id,
            "plan_id": plan_id,
        },
    )

    # Record pending payment
    await db.create_payment({
        "user_id": user_id,
        "site_id": site_id,
        "amount": plan["amount"],
        "currency": plan["currency"],
        "status": "pending",
        "razorpay_order_id": order["id"],
        "description": f"Subscription: {plan_id}",
    })

    return {
        "order_id": order["id"],
        "amount": plan["amount"],
        "currency": plan["currency"],
        "key_id": razorpay_service.RAZORPAY_KEY_ID,
        "plan_id": plan_id,
    }


async def verify_and_activate(db, user_id: str, site_id: str,
                               razorpay_order_id: str, razorpay_payment_id: str,
                               razorpay_signature: str, plan_id: str) -> Dict[str, Any]:
    """Verify payment and activate subscription."""
    # Verify signature
    is_valid = razorpay_service.verify_payment_signature(
        razorpay_order_id, razorpay_payment_id, razorpay_signature
    )
    if not is_valid:
        raise ValueError("Invalid payment signature")

    plan = PLANS.get(plan_id)
    if not plan:
        raise ValueError(f"Unknown plan: {plan_id}")

    now = datetime.now(timezone.utc)
    period_end = now + timedelta(days=30 * plan["months"])

    # Update payment record
    payment = await db.get_payment_by_order_id(razorpay_order_id)
    if payment:
        await db.update_payment(payment["id"], {
            "status": "captured",
            "razorpay_payment_id": razorpay_payment_id,
            "razorpay_signature": razorpay_signature,
        })

    # Create subscription record
    subscription = await db.create_subscription({
        "user_id": user_id,
        "site_id": site_id,
        "plan_id": plan_id,
        "status": "active",
        "amount": plan["amount"],
        "currency": plan["currency"],
        "interval": plan["interval"],
        "period_start": now,
        "period_end": period_end,
    })

    # Update user tier
    await db.update_user(user_id, {
        "subscription_tier": "pro",
        "subscription_expires_at": period_end,
    })

    return subscription


async def get_subscription_status(db, user_id: str, site_id: str) -> Dict[str, Any]:
    """Get current subscription status for a user."""
    sub = await db.get_active_subscription(user_id, site_id)
    if not sub:
        return {"status": "free", "plan_id": "free"}

    # Check if expired
    if sub.get("period_end"):
        period_end = sub["period_end"]
        if isinstance(period_end, str):
            period_end = datetime.fromisoformat(period_end)
        if period_end < datetime.now(timezone.utc):
            await db.update_subscription(sub["id"], {"status": "expired"})
            await db.update_user(user_id, {
                "subscription_tier": "free",
                "subscription_expires_at": None,
            })
            return {"status": "expired", "plan_id": "free"}

    return {
        "status": sub["status"],
        "plan_id": sub["plan_id"],
        "period_end": sub.get("period_end"),
        "subscription_id": sub["id"],
    }


async def cancel_subscription(db, user_id: str, site_id: str) -> Dict[str, Any]:
    """Cancel user's active subscription."""
    sub = await db.get_active_subscription(user_id, site_id)
    if not sub:
        raise ValueError("No active subscription found")

    # Cancel on Razorpay if applicable
    if sub.get("razorpay_subscription_id"):
        try:
            razorpay_service.cancel_subscription(sub["razorpay_subscription_id"])
        except Exception:
            pass  # Still cancel locally

    await db.update_subscription(sub["id"], {
        "status": "cancelled",
        "cancelled_at": datetime.now(timezone.utc),
    })

    # User keeps access until period end
    return {"status": "cancelled", "access_until": sub.get("period_end")}


async def handle_webhook_payment(db, event: str, payload: Dict[str, Any]) -> bool:
    """Handle Razorpay webhook events."""
    if event == "payment.captured":
        payment_entity = payload.get("payment", {}).get("entity", {})
        order_id = payment_entity.get("order_id")
        if order_id:
            payment = await db.get_payment_by_order_id(order_id)
            if payment and payment["status"] == "pending":
                await db.update_payment(payment["id"], {
                    "status": "captured",
                    "razorpay_payment_id": payment_entity.get("id"),
                    "method": payment_entity.get("method"),
                })
        return True

    if event == "payment.failed":
        payment_entity = payload.get("payment", {}).get("entity", {})
        order_id = payment_entity.get("order_id")
        if order_id:
            payment = await db.get_payment_by_order_id(order_id)
            if payment:
                await db.update_payment(payment["id"], {"status": "failed"})
        return True

    return False
