#!/bin/sh
# Regenerate deploy/nginx-cloudflare-realip.conf with Cloudflare's current
# published IP ranges (https://www.cloudflare.com/ips-v4 and /ips-v6).
#
# Cloudflare ranges change occasionally; re-run this before enabling CDN
# mode and every few months while it stays on, then copy the result to the
# server and reload nginx. Usage:
#   deploy/refresh-cloudflare-ranges.sh [output-file]
set -eu

OUT="${1:-$(dirname "$0")/nginx-cloudflare-realip.conf}"
TMP="$(mktemp)"
trap 'rm -f "$TMP" "$TMP.v4" "$TMP.v6"' EXIT

curl -fsS --max-time 30 https://www.cloudflare.com/ips-v4 > "$TMP.v4"
curl -fsS --max-time 30 https://www.cloudflare.com/ips-v6 > "$TMP.v6"

# Refuse to write a snippet from a truncated or non-CIDR response: a bad
# trust list would silently break client-IP resolution behind the CDN.
grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$' "$TMP.v4"
grep -Eq '^[0-9a-fA-F:]+/[0-9]+$' "$TMP.v6"
[ "$(grep -c . "$TMP.v4")" -ge 10 ]
[ "$(grep -c . "$TMP.v6")" -ge 3 ]
if grep -Ev '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$' "$TMP.v4" | grep -q .; then
    echo "unexpected line in ips-v4 response" >&2; exit 1
fi
if grep -Ev '^[0-9a-fA-F:]+/[0-9]+$' "$TMP.v6" | grep -q .; then
    echo "unexpected line in ips-v6 response" >&2; exit 1
fi

{
    cat <<HEADER
# OPTIONAL Cloudflare CDN mode only — do NOT include this in direct mode.
#
# Two supported deployment modes (see README, "استقرار روی سرور"):
#   1. Direct (current):  browser -> nginx -> Node
#   2. CDN (optional):    browser -> Cloudflare CDN -> nginx -> Node
# Cloudflare Workers are never used; the app always runs on this server.
#
# In CDN mode nginx would otherwise see a Cloudflare edge address as
# \$remote_addr, so every visitor behind one edge would share a rate-limit
# bucket and the audit log would record edge IPs. The real-IP module fixes
# that before proxying: when (and only when) the connecting peer is inside
# a Cloudflare range below, \$remote_addr is replaced with the
# CF-Connecting-IP value Cloudflare set. The existing
#   proxy_set_header X-Forwarded-For \$remote_addr;
# in nginx-rendan.conf then forwards the real client IP to Node, so the
# app needs no change and still trusts only nginx.
#
# A direct-to-origin attacker is not inside these ranges, so a spoofed
# CF-Connecting-IP header from them is ignored and \$remote_addr stays
# their real address. (Extra hardening: firewall 443 to these ranges, or
# Cloudflare Authenticated Origin Pulls — see README.)
#
# Install (CDN mode only): copy to /etc/nginx/snippets/cloudflare-realip.conf
# and uncomment the include inside the rendan server {} block in
# nginx-rendan.conf, then: nginx -t && systemctl reload nginx
# set_real_ip_from / real_ip_header are valid in http, server and location
# context; server context keeps other vhosts on this machine unaffected.
#
# Ranges fetched $(date -u +%F) from https://www.cloudflare.com/ips-v4 and
# https://www.cloudflare.com/ips-v6 — regenerate with
# deploy/refresh-cloudflare-ranges.sh (ranges change occasionally).

HEADER
    echo "# Cloudflare IPv4 ranges"
    sed 's/^/set_real_ip_from /; s/$/;/' "$TMP.v4"
    printf '\n\n'
    echo "# Cloudflare IPv6 ranges"
    sed 's/^/set_real_ip_from /; s/$/;/' "$TMP.v6"
    cat <<'FOOTER'

# The header Cloudflare sets to the original visitor address. It is a
# single IP, so real_ip_recursive is effectively a no-op today; it stays on
# so a future chained value would still resolve to the last untrusted hop.
real_ip_header CF-Connecting-IP;
real_ip_recursive on;
FOOTER
} > "$TMP"

mv "$TMP" "$OUT"
trap - EXIT
rm -f "$TMP.v4" "$TMP.v6"
echo "wrote $OUT ($(grep -c '^set_real_ip_from' "$OUT") ranges)"
