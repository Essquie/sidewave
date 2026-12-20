#!/data/data/com.termux/files/usr/bin/bash
# Usage: bash start.sh 127.0.0.1   (or your Tailscale IP)
cd "$(dirname "$0")"
HOST="${1:-127.0.0.1}"
read -rp "Your admin username (you will see song requests): " SIDEWAVE_ADMIN
read -rsp "Choose an invite code for sign-ups (6+ characters): " SIDEWAVE_CODE; echo
export SIDEWAVE_CODE SIDEWAVE_ADMIN HOST
termux-wake-lock
trap termux-wake-unlock EXIT
python server.py
