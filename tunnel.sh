#!/data/data/com.termux/files/usr/bin/bash
# bash tunnel.sh         quick tunnel: free, random address that changes every run (good for testing)
# bash tunnel.sh named   your permanent address from the Cloudflare dashboard (asks for the tunnel token once)
cd "$(dirname "$0")"
command -v cloudflared >/dev/null || { echo "Run first: pkg install cloudflared"; exit 1; }
if [ "$1" = "named" ]; then
  F="$HOME/.groovy-tunnel-token"
  if [ ! -s "$F" ]; then
    read -rsp "Paste your Cloudflare tunnel token: " T; echo
    (umask 077; printf '%s' "$T" > "$F")
  fi
  TUNNEL_TOKEN="$(cat "$F")" exec cloudflared tunnel run
fi
exec cloudflared tunnel --url http://localhost:8000
