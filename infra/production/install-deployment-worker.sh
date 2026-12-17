#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
[[ $(id -u) -eq 0 ]] || { echo 'Run this installer as root.' >&2; exit 1; }
id carter-games >/dev/null
command -v systemctl >/dev/null

install -o root -g root -m 0755 "$repo/infra/production/carter-games-deploy-control.py" /usr/local/sbin/carter-games-deploy-control
install -o root -g root -m 0644 "$repo/infra/production/carter-games-deployment-worker.service" /etc/systemd/system/carter-games-deployment-worker.service
install -o root -g root -m 0644 "$repo/infra/production/carter-games-deployer.socket" /etc/systemd/system/carter-games-deployer.socket
install -o root -g root -m 0644 "$repo/infra/production/carter-games-deployer.service" /etc/systemd/system/carter-games-deployer.service
install -o root -g root -m 0644 "$repo/infra/production/carter-games-deployer.tmpfiles" /etc/tmpfiles.d/carter-games-deployer.conf
install -d -o root -g carter-games -m 0750 /var/lib/carter-games-deployer
systemd-tmpfiles --create /etc/tmpfiles.d/carter-games-deployer.conf
systemctl daemon-reload
systemctl enable --now carter-games-deployer.socket
echo 'Restricted deployment worker installed. It can only deploy latest origin/master or roll back to the previous verified release.'
