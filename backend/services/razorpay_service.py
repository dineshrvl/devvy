"""
Razorpay integration service for SaaS subscriptions.
Handles order creation, payment verification, and subscription management.
"""
import os
import hmac
import hashlib
from typing import Optional, Dict, Any

import razorpay

RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")


def get_client():
    if not RAZORPAY_KEY_ID or not RAZORPAY_KEY_SECRET:
        raise ValueError("Razorpay credentials not configured")
    return razorpay.Client(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET))


def create_order(amount_paise: int, currency: str = "INR", receipt: str = "",
                 notes: Dict[str, str] = None) -> Dict[str, Any]:
    """Create a Razorpay order for one-time payment."""
    client = get_client()
    order_data = {
        "amount": amount_paise,
        "currency": currency,
        "receipt": receipt,
        "payment_capture": 1,  # Auto-capture
    }
    if notes:
        order_data["notes"] = notes
    return client.order.create(data=order_data)


def verify_payment_signature(order_id: str, payment_id: str, signature: str) -> bool:
    """Verify Razorpay payment signature."""
    try:
        client = get_client()
        client.utility.verify_payment_signature({
            "razorpay_order_id": order_id,
            "razorpay_payment_id": payment_id,
            "razorpay_signature": signature,
        })
        return True
    except razorpay.errors.SignatureVerificationError:
        return False


def verify_webhook_signature(body: bytes, signature: str) -> bool:
    """Verify Razorpay webhook signature."""
    if not RAZORPAY_WEBHOOK_SECRET:
        return False
    expected = hmac.new(
        RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def fetch_payment(payment_id: str) -> Dict[str, Any]:
    """Fetch payment details from Razorpay."""
    client = get_client()
    return client.payment.fetch(payment_id)


def create_subscription(plan_id: str, customer_email: str,
                        total_count: int = 12,
                        notes: Dict[str, str] = None) -> Dict[str, Any]:
    """Create a Razorpay subscription."""
    client = get_client()
    sub_data = {
        "plan_id": plan_id,
        "total_count": total_count,
        "customer_notify": 1,
        "notes": notes or {},
    }
    return client.subscription.create(data=sub_data)


def cancel_subscription(subscription_id: str, cancel_at_cycle_end: bool = True) -> Dict[str, Any]:
    """Cancel a Razorpay subscription."""
    client = get_client()
    return client.subscription.cancel(subscription_id, {
        "cancel_at_cycle_end": 1 if cancel_at_cycle_end else 0,
    })


def fetch_subscription(subscription_id: str) -> Dict[str, Any]:
    """Fetch subscription details from Razorpay."""
    client = get_client()
    return client.subscription.fetch(subscription_id)
