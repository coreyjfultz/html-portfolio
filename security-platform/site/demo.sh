#!/usr/bin/env bash
# Covenant Systems demo server installer (short address for guides).
# Usage on an Ubuntu 24.04 VM:  curl -fsSL https://covenantsys.com/demo.sh | sudo bash
# It downloads and runs the full script, security-platform/deploy/demo-vm.sh, from the code repository.
set -euo pipefail
SCRIPT_URL="https://raw.githubusercontent.com/coreyjfultz/html-portfolio/claude/security-company-platform-9w05n0/security-platform/deploy/demo-vm.sh"
TMP="$(mktemp /tmp/covenant-demo.XXXXXX.sh)"
trap 'rm -f "$TMP"' EXIT
curl -fsSL "$SCRIPT_URL" -o "$TMP"
bash "$TMP" "$@"
