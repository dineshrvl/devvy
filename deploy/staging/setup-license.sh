#!/usr/bin/env bash
# Fill in /etc/devvy/license.env on the VM, the licence server's settings (docs/payments.md).
#
#   sudo bash deploy/staging/setup-license.sh
#
# Asks for the Razorpay keys without showing them, creates the random secrets itself, and creates the
# licence signing key once. Values already in the file are kept: run it again to fill in what is missing.
# Nothing it asks for is printed, except the webhook secret (you paste it into Razorpay) and the
# PUBLIC signing key (safe to share: it goes into public_keys.json so the app can check licences).
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "Run it with sudo." >&2; exit 1; }
F=/etc/devvy/license.env
IMAGE=${IMAGE:-devvy-backend:staging}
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

# The payment buttons on the website (public ids).
have RZP_FOUNDER_PAGE_ID || put RZP_FOUNDER_PAGE_ID pl_U90ut6fXpF80Ra
have RZP_COFFEE_PAGE_ID || put RZP_COFFEE_PAGE_ID pl_U90bGan0lYkxY0

# Random secrets nobody needs to type.
have DEVVY_LICENSE_ADMIN_TOKEN || put DEVVY_LICENSE_ADMIN_TOKEN "$(rand 40)"
have DEVVY_PAYMENTS_SECRET || put DEVVY_PAYMENTS_SECRET "$(rand 48)"

# The licence signing key: made once. The private half stays in this file only.
if have DEVVY_LICENSE_PRIVATE_KEY; then
  echo "  Signing key: already set, kept"
else
  docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "Image $IMAGE not found: run the Staging deploy once first." >&2; exit 1; }
  pair=$(docker run --rm --network none "$IMAGE" python -c \
    "from licensing import tokens; p, q = tokens.generate_keypair(); print(p); print(q)")
  put DEVVY_LICENSE_KEY_ID k1
  put DEVVY_LICENSE_PRIVATE_KEY "$(sed -n 1p <<<"$pair")"
  echo
  echo "  Signing key created. Send this PUBLIC key to Claude (it is safe to share) so the app trusts it:"
  echo "    k1 = $(sed -n 2p <<<"$pair")"
  echo
fi

echo
echo "Saved $F (root only). Variables set:"
sed 's/=.*//' "$F" | sed 's/^/  /'
echo
echo "Now run the deploy so the licence server picks them up: GitHub → Actions → Staging → Run workflow."
