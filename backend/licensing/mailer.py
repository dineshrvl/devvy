"""Plain-text email for licence keys. Used only when SMTP_HOST is set; otherwise skipped and logged.

    SMTP_HOST, SMTP_PORT (465 = TLS from the start, anything else = STARTTLS unless SMTP_STARTTLS=0),
    SMTP_USER, SMTP_PASSWORD, SMTP_FROM (e.g. "Devvy Studio <admin@thedevvy.com>")

Never log a full key: callers pass the key only to the message body.
"""
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

log = logging.getLogger("devvy.licensing.mail")


def configured() -> bool:
    return bool(os.environ.get("SMTP_HOST") and os.environ.get("SMTP_FROM"))


def send(to: str, subject: str, body: str, reply_to: str = "") -> bool:
    """Send a plain-text email. Returns True if handed to the SMTP server."""
    if not configured():
        log.info("SMTP is not configured; email to %s skipped (%s)", mask_email(to), subject)
        return False
    host = os.environ["SMTP_HOST"]
    port = int(os.environ.get("SMTP_PORT", "587") or 587)
    user = os.environ.get("SMTP_USER", "")
    password = os.environ.get("SMTP_PASSWORD", "")
    sender = os.environ["SMTP_FROM"]
    name, addr = parseaddr(sender)
    # Header values are one line: text from a form (a name, a company) must not break the message.
    subject = " ".join(str(subject).split())
    reply_to = " ".join(str(reply_to or "").split())
    msg = EmailMessage()
    msg["From"] = formataddr((name, addr)) if name else addr
    msg["To"] = to
    msg["Subject"] = subject
    reply_to = reply_to or os.environ.get("SMTP_REPLY_TO")
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(body)
    ctx = ssl.create_default_context()
    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, context=ctx, timeout=20) as s:
                if user:
                    s.login(user, password)
                s.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=20) as s:
                if os.environ.get("SMTP_STARTTLS", "1") != "0":
                    s.starttls(context=ctx)
                if user:
                    s.login(user, password)
                s.send_message(msg)
    except Exception as e:  # never let email break a payment
        log.warning("Email to %s failed: %s", mask_email(to), type(e).__name__)
        return False
    log.info("Emailed %s (%s)", mask_email(to), subject)
    return True


def mask_email(email: str) -> str:
    local, _, domain = (email or "").partition("@")
    if not domain:
        return "…"
    return (local[:1] + "…" if local else "…") + "@" + domain


ACTIVATE_STEPS = """How to activate:
  1. Open Devvy Studio (the desktop app) or the Devvy Studio extension in VS Code.
  2. Go to Settings > Enterprise licence.
  3. Paste the key and choose Activate. It needs the internet once; after that it works offline.

The key works on up to {devices} of your devices. To move it, choose "Release this device" in
Settings on the old one first."""


def licence_email(name: str, key: str, product: str, devices: int, support_until: str, expires_at: str = "") -> tuple[str, str]:
    """(subject, body) for a new licence key."""
    hello = f"Hello {name.split()[0]}," if name and name.strip() else "Hello,"
    if product == "subscription":
        what = ("Thank you for your Devvy Studio subscription. Everything in Devvy is free; your licence keeps "
                "the AI features on while the subscription is paid; cancelling stops it at the end of the period you have paid for.")
        subject = "Your Devvy Studio licence key (monthly)"
    else:
        what = ("Thank you for buying the Devvy Studio Founder licence. It includes every licensed feature that "
                f"ships in your year of updates (until {support_until}), and the version you have keeps "
                "working forever.")
        subject = "Your Devvy Studio Founder licence key"
    body = f"""{hello}

{what}

Your licence key:

    {key}

{ACTIVATE_STEPS.format(devices=devices)}

Keep this email: the key is not shown again on the website. If you lose it, reply to this
email and we will help.

Devvy Studio
https://thedevvy.com
"""
    return subject, body


def coffee_email(name: str) -> tuple[str, str]:
    hello = f"Hello {name.split()[0]}," if name and name.strip() else "Hello,"
    body = f"""{hello}

Thank you for the coffee! It keeps Devvy Studio free and open.

Each coffee moves one tool request or bug report to the front of the queue. Reply to this email
with your GitHub username (for the supporter badge) and a link to the request or issue you want
prioritised, if you did not add them when paying.

Devvy Studio
https://thedevvy.com
"""
    return "Thank you for the coffee", body
