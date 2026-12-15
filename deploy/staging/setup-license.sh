#!/usr/bin/env bash
# Fill in /etc/devvy/license.env on the VM, the licence server's settings (docs/payments.md).
#
#   sudo bash deploy/staging/setup-license.sh
#
# Asks for the Razorpay keys without showing them. Values already in the file are kept: run it again
# to fill in what is missing. Nothing it asks for is printed, except a webhook secret it makes for you
# (you paste it into Razorpay). The licence server makes its own signing key and secrets.
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Run it with sudo." >&2; exit 1; }
F=/etc/devvy/license.env
mkdir -p /etc/devvy
[ -f "$F" ] || install -m 640 -o root -g root /dev/null "$F"
# Readable by root and the deploy runner only (deploy.sh hands it to Docker Compose).
GRP=$(id -gn runner 2>/dev/null || echo root)
fix_mode() { chown "root:$GRP" "$F"; chmod 640 "$F"; }
fix_mode

have() { grep -q "^$1=." "$F"; }
put() { # name value: replace or add, without the value ever reaching the command line of another process
  local tmp; tmp=$(mktemp /etc/devvy/.license.XXXXXX)
  grep -v "^$1=" "$F" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  mv "$tmp" "$F"; fix_mode
}
ask() { # name prompt
  have "$1" && { echo "  $1: already set, kept"; return; }
  local v; read -rsp "  $2: " v; echo
  [ -n "$v" ] && put "$1" "$v" || echo "    (skipped)"
}
rand() { head -c 48 /dev/urandom | base64 | tr -d '/+=\n' | head -c "$1"; }

echo "Razorpay (Dashboard → Account & Settings → API Keys). Typing is hidden."
ask RAZORPAY_KEY_ID "Key Id (rzp_live_...)"
ask RAZORPAY_KEY_SECRET "Key Secret"

if have RAZORPAY_WEBHOOK_SECRET; then
  echo "  RAZORPAY_WEBHOOK_SECRET: already set, kept"
else
  read -rp "  Do you already have a webhook secret in Razorpay? [y/N] " yn
  if [[ $yn =~ ^[Yy] ]]; then ask RAZORPAY_WEBHOOK_SECRET "Webhook secret"
  else
    w=$(rand 32); put RAZORPAY_WEBHOOK_SECRET "$w"
    echo
    echo "  New webhook secret (paste it into Razorpay → Webhooks → Add New Webhook → Secret):"
    echo "    $w"
    echo "  Webhook URL: https://api.thedevvy.com/api/licensing/razorpay/webhook"
    echo "  Events: payment.captured, order.paid, payment_link.paid, subscription.* (all)"
    echo
  fi
fi

# Razorpay page ids (public). Pro is no longer sold, but keep the Founder page and the Pro plan id set
# until both are deactivated in Razorpay, so a stray payment or a renewal of an existing subscription
# still issues or extends a licence (docs/payments.md).
have RZP_FOUNDER_PAGE_ID || put RZP_FOUNDER_PAGE_ID pl_U90ut6fXpF80Ra
have RZP_COFFEE_PAGE_ID || put RZP_COFFEE_PAGE_ID pl_U90bGan0lYkxY0

# Legacy Pro monthly: the existing Subscription plan, so renewals of existing subscriptions are honoured.
echo
echo "Existing Pro monthly plan id, for renewals (Razorpay → Subscriptions → Plans; plan_...). Leave empty if there is none."
ask RZP_PRO_PLAN_ID "Plan id (plan_...)"

# Email: subscribers get their licence key by email (Razorpay's subscription page does not return to
# the website), and every buyer gets a copy. Any SMTP service works (Zoho Mail, Google Workspace, Brevo...).
echo
echo "Email for licence keys (SMTP). Port 465 = TLS, 587 = STARTTLS."
have SMTP_HOST || { read -rp "  SMTP host (e.g. smtp.zoho.in): " v; [ -n "$v" ] && put SMTP_HOST "$v" || echo "    (skipped)"; }
have SMTP_PORT || { read -rp "  SMTP port [465]: " v; put SMTP_PORT "${v:-465}"; }
have SMTP_USER || { read -rp "  SMTP user (e.g. admin@thedevvy.com): " v; [ -n "$v" ] && put SMTP_USER "$v" || echo "    (skipped)"; }
ask SMTP_PASSWORD "SMTP password or app password"
have SMTP_FROM || { read -rp "  From [Devvy Studio <admin@thedevvy.com>]: " v; put SMTP_FROM "${v:-Devvy Studio <admin@thedevvy.com>}"; }

# The signing key, admin token and encryption key are made by the licence server itself
# (backend/licensing/selfkeys.py) and kept in its data volume: nothing to do here.

echo
echo "Saved $F (root only). Variables set:"
sed 's/=.*//' "$F" | sed 's/^/  /'
echo
echo "Now run the deploy so the licence server picks them up: GitHub → Actions → Staging → Run workflow."
