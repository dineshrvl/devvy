"""
Razorpay integration service.

Signatures are checked here with plain HMAC (no SDK needed); the SDK is imported only for the
calls that create things (orders, subscriptions). Settings are read when used, not at import,
so a server started before the environment is complete still picks them up.

Signatures Razorpay uses (all HMAC-SHA256, hex):
  webhook             body                                         with RAZORPAY_WEBHOOK_SECRET
  checkout (order)    "{order_id}|{payment_id}"                    with RAZORPAY_KEY_SECRET
  checkout (sub)      "{payment_id}|{subscription_id}"             with RAZORPAY_KEY_SECRET
  payment link        "{link_id}|{reference_id}|{status}|{payment_id}" with RAZORPAY_KEY_SECRET
"""
import hashlib
import hmac
import os
from typing import Any, Dict, Optional

import httpx

API = "https://api.razorpay.com/v1"

# Kept for older callers; the functions below read the environment each time.
RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")


def key_id() -> str:
    return os.environ.get("RAZORPAY_KEY_ID", "")


def key_secret() -> str:
    return os.environ.get("RAZORPAY_KEY_SECRET", "")


def webhook_secret() -> str:
    return os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")


def api_configured() -> bool:
    return bool(key_id() and key_secret())


def get_client():
    if not api_configured():
        raise ValueError("Razorpay credentials not configured")
    import razorpay  # only needed to create orders and subscriptions
    return razorpay.Client(auth=(key_id(), key_secret()))


def _hmac_ok(secret: str, message: bytes, signature: str) -> bool:
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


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
    """Checkout signature for an order: HMAC(order_id|payment_id, key secret)."""
    return _hmac_ok(key_secret(), f"{order_id}|{payment_id}".encode(), signature)


def verify_subscription_signature(subscription_id: str, payment_id: str, signature: str) -> bool:
    """Checkout signature for a subscription: HMAC(payment_id|subscription_id, key secret)."""
    return _hmac_ok(key_secret(), f"{payment_id}|{subscription_id}".encode(), signature)


def verify_payment_link_signature(link_id: str, reference_id: str, status: str, payment_id: str, signature: str) -> bool:
    """Signature on a Payment Link's redirect: HMAC(link_id|reference_id|status|payment_id, key secret)."""
    return _hmac_ok(key_secret(), f"{link_id}|{reference_id}|{status}|{payment_id}".encode(), signature)


def verify_webhook_signature(body: bytes, signature: str) -> bool:
    """Verify Razorpay webhook signature (constant-time)."""
    return _hmac_ok(webhook_secret(), body, signature or "")


def api_get(path: str, params: Optional[dict] = None, timeout: float = 10) -> Dict[str, Any]:
    """GET from Razorpay's REST API with the key id and secret. Raises ValueError if not configured."""
    if not api_configured():
        raise ValueError("Razorpay credentials not configured")
    r = httpx.get(f"{API}{path}", params=params, auth=(key_id(), key_secret()), timeout=timeout)
    r.raise_for_status()
    return r.json()


def api_post(path: str, data: dict, timeout: float = 15) -> Dict[str, Any]:
    """POST JSON to Razorpay's REST API with the key id and secret."""
    if not api_configured():
        raise ValueError("Razorpay credentials not configured")
    r = httpx.post(f"{API}{path}", json=data, auth=(key_id(), key_secret()), timeout=timeout)
    r.raise_for_status()
    return r.json()


def fetch_payment(payment_id: str) -> Dict[str, Any]:
    """Fetch payment details from Razorpay."""
    return api_get(f"/payments/{payment_id}")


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
    return api_get(f"/subscriptions/{subscription_id}")
