#!/usr/bin/env bash
# Covenant Systems demo server for an Ubuntu 24.04 virtual machine (or any spare Ubuntu box).
#
#   Install / update:   curl -fsSL https://raw.githubusercontent.com/coreyjfultz/html-portfolio/claude/security-company-platform-9w05n0/security-platform/deploy/demo-vm.sh | sudo bash
#   Afterwards:         sudo covenant-demo status | link | reset | stop | start | link-off | link-on | update
#
# It installs Node.js 22, downloads Covenant Systems, fills it with demo data, runs it as a service
# on port 3000, and (optionally) opens a temporary secure https:// link with a Cloudflare quick
# tunnel so phones can use every feature (install, notifications, camera, location).
# For demos only: the demo logins are public knowledge. Don't put real customer data on it.
set -euo pipefail

REPO="${COVENANT_REPO:-https://github.com/coreyjfultz/html-portfolio.git}"
BRANCH="${COVENANT_BRANCH:-claude/security-company-platform-9w05n0}"
APP_DIR=/opt/covenant-demo
DATA_DIR=/var/lib/covenant-demo
PORT=3000
SERVICE=covenant-demo
TUNNEL=covenant-demo-link
SELF=/usr/local/bin/covenant-demo

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31mError:\033[0m %s\n' "$*" >&2; exit 1; }
need_root() { [ "$(id -u)" -eq 0 ] || die "Run this with sudo."; }
lan_ip() { hostname -I 2>/dev/null | awk '{print $1}'; }

tunnel_url() {
  journalctl -u "$TUNNEL" --no-pager -o cat 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1
}

show_links() {
  local ip url
  ip="$(lan_ip)"
  url="$(tunnel_url || true)"
  echo
  echo "  Covenant Systems demo is running."
  echo
  echo "  On this network (computer browser):  http://${ip:-<vm-ip>}:${PORT}"
  if systemctl is-active --quiet "$TUNNEL" && [ -n "$url" ]; then
    echo "  Secure link for phones (anywhere):   $url"
  elif systemctl is-active --quiet "$TUNNEL"; then
    echo "  Secure link for phones: starting… run  sudo covenant-demo link  in a few seconds."
  else
    echo "  Secure link for phones: off (turn on with  sudo covenant-demo link-on)"
  fi
  echo
  echo "  Sign in:  owner@demo.local / demo1234   (also admin@, sales@, accounting@, hr@,"
  echo "            and technicians mike@, sam@, jen@demo.local, same password)"
  echo
}

install_packages() {
  say "Installing system packages"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git gnupg >/dev/null
  if ! command -v node >/dev/null || ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
    say "Installing Node.js 22"
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
    apt-get install -y -qq nodejs >/dev/null
  fi
  echo "Node.js $(node -v)"
  if ! command -v cloudflared >/dev/null; then
    say "Installing cloudflared (for the secure phone link)"
    local arch; arch="$(dpkg --print-architecture)"
    curl -fsSL -o /tmp/cloudflared.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}.deb"
    dpkg -i /tmp/cloudflared.deb >/dev/null && rm -f /tmp/cloudflared.deb
  fi
}

fetch_code() {
  if [ -d "$APP_DIR/.git" ]; then
    say "Updating Covenant Systems"
    git -C "$APP_DIR" fetch -q --depth 1 origin "$BRANCH"
    git -C "$APP_DIR" reset -q --hard FETCH_HEAD
  else
    say "Downloading Covenant Systems"
    git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$APP_DIR"
  fi
  (cd "$APP_DIR/security-platform" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)
}

seed_if_empty() {
  mkdir -p "$DATA_DIR"
  if [ ! -f "$DATA_DIR/secureops.db" ]; then
    say "Loading demo data"
    (cd "$APP_DIR/security-platform" && DATA_DIR="$DATA_DIR" node --disable-warning=ExperimentalWarning server/seed.js >/dev/null)
  fi
  chown -R covenant:covenant "$DATA_DIR"
}

write_services() {
  id covenant >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin covenant
  cat > /etc/systemd/system/$SERVICE.service <<EOF
[Unit]
Description=Covenant Systems demo
After=network-online.target
Wants=network-online.target

[Service]
User=covenant
WorkingDirectory=$APP_DIR/security-platform
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=HOST=0.0.0.0
Environment=DATA_DIR=$DATA_DIR
Environment=TRUST_PROXY=1
Environment=TZ=$(timedatectl show -p Timezone --value 2>/dev/null || echo America/New_York)
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/server.js
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  cat > /etc/systemd/system/$TUNNEL.service <<EOF
[Unit]
Description=Covenant Systems demo: temporary secure link (Cloudflare quick tunnel)
After=$SERVICE.service network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate --url http://localhost:$PORT
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
}

install_self() {
  if [ -f "$APP_DIR/security-platform/deploy/demo-vm.sh" ]; then
    install -m 755 "$APP_DIR/security-platform/deploy/demo-vm.sh" "$SELF"
  fi
}

wait_for_app() {
  for _ in $(seq 1 30); do
    curl -fsS -o /dev/null "http://localhost:$PORT/api/public/app-info" && return 0
    sleep 1
  done
  die "The app didn't start. See:  journalctl -u $SERVICE -n 50"
}

wait_for_link() {
  systemctl is-active --quiet "$TUNNEL" || return 0
  for _ in $(seq 1 30); do [ -n "$(tunnel_url)" ] && return 0; sleep 1; done
}

do_install() {
  need_root
  install_packages
  fetch_code
  write_services
  seed_if_empty
  install_self
  systemctl enable --now -q "$SERVICE"
  systemctl restart "$SERVICE"
  systemctl enable --now -q "$TUNNEL"
  wait_for_app
  wait_for_link
  show_links
}

case "${1:-install}" in
  install) do_install ;;
  update)  need_root; fetch_code; install_self; systemctl restart "$SERVICE"; wait_for_app; show_links ;;
  status)  show_links; systemctl --no-pager --lines=0 status "$SERVICE" "$TUNNEL" || true ;;
  link)    url="$(tunnel_url || true)"; if systemctl is-active --quiet "$TUNNEL" && [ -n "$url" ]; then echo "$url"; else echo "The secure link is off or still starting. Turn it on with: sudo covenant-demo link-on"; fi ;;
  link-on) need_root; systemctl enable --now -q "$TUNNEL"; systemctl restart "$TUNNEL"; wait_for_link; show_links ;;
  link-off) need_root; systemctl disable --now -q "$TUNNEL"; echo "Secure link turned off. The demo still works on your network at http://$(lan_ip):$PORT" ;;
  reset)   need_root; systemctl stop "$SERVICE"; rm -rf "$DATA_DIR"; seed_if_empty; systemctl start "$SERVICE"; wait_for_app; echo "Demo data reset to the starting point."; show_links ;;
  stop)    need_root; systemctl stop "$TUNNEL" "$SERVICE"; echo "Stopped. Start again with: sudo covenant-demo start" ;;
  start)   need_root; systemctl start "$SERVICE"; systemctl is-enabled --quiet "$TUNNEL" && systemctl start "$TUNNEL"; wait_for_app; wait_for_link; show_links ;;
  *) echo "Usage: sudo covenant-demo [install|update|status|link|link-on|link-off|reset|stop|start]"; exit 1 ;;
esac
