#!/bin/bash
# Copies the ready-made setup into Ignition's data folder before the gateway starts.
set -eu
data=/usr/local/bin/ignition/data
core=$data/config/resources/core
device=config/resources/core/com.inductiveautomation.opcua/device/plc/config.json

case "$PLC_ADDRESS" in ''|*[!A-Za-z0-9.-]*) echo "PLC_ADDRESS must be an IP address or host name" >&2; exit 1;; esac
case "$PLC_SLOT" in ''|*[!0-9]*) echo "PLC_SLOT must be a number" >&2; exit 1;; esac

# copy only when the generated files changed, so edits made in the Designer survive a restart
version=$(cd /seed && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
if [ "$(cat "$data/.roottrace-setup" 2>/dev/null || true)" != "$version" ]; then
  rm -rf "$data/projects/roottrace" "$core/ignition/tag-definition/default/PLC"
  cp -r /seed/. "$data/"
  echo "$version" > "$data/.roottrace-setup"
  echo "setup copied"
else
  echo "setup unchanged"
fi
# the controller address always follows .env
sed -e "s/__PLC_ADDRESS__/$PLC_ADDRESS/" -e "s/\"__PLC_SLOT__\"/$PLC_SLOT/" "/seed/$device" > "$data/$device"
echo "controller: $PLC_ADDRESS slot $PLC_SLOT"
