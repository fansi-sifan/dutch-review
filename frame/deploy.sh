#!/bin/sh
# Copy the frame pusher to the Pi. The timer is enabled only once .env there has a key.
# An existing .env is never overwritten.
#
# Usage: frame/deploy.sh [ssh-host, default: pi]
set -eu
HOST="${1:-pi}"
HERE="$(cd "$(dirname "$0")" && pwd)"

ssh "$HOST" 'mkdir -p ~/dutch-frame ~/.config/systemd/user'
rsync -a "$HERE/push_card.py" "$HOST":dutch-frame/
rsync -a "$HERE/dutch-frame.service" "$HERE/dutch-frame.timer" "$HOST":.config/systemd/user/

# First time only: create .env, taking the card URL from the old bridge's config on the Pi.
ssh "$HOST" 'set -eu; cd ~/dutch-frame; if [ ! -f .env ]; then umask 077; {
    echo "PICPAK_API_KEY="
    grep "^PICPAK_CARD_URL=" ~/.picpak-bridge.env || echo "PICPAK_CARD_URL="
  } > .env; fi
  systemctl --user daemon-reload
  if grep -q "^PICPAK_API_KEY=.\{0,1\}ppk_" .env; then
    systemctl --user enable --now dutch-frame.timer
  else
    echo "No PicPak key in ~/dutch-frame/.env yet: timer not enabled. Add it, then re-run this script."
  fi'
