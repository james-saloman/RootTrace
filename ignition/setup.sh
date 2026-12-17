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
# API token "deploy" (for deploy.mjs): only the hash is stored, made from IGNITION_API_KEY in .env; no key, no token
api=$core/ignition/api-token
if [ -n "${IGNITION_API_KEY:-}" ]; then
  case "$IGNITION_API_KEY" in *[!A-Za-z0-9_-]*) echo "IGNITION_API_KEY must be base64url (A-Z a-z 0-9 _ -)" >&2; exit 1;; esac
  hex=$(printf '%s=' "$IGNITION_API_KEY" | tr '_-' '/+' | base64 -d | sha256sum | cut -d' ' -f1)
  hash=$(printf "$(echo "$hex" | sed 's/../\\x&/g')" | base64 | tr '+/' '-_' | tr -d '=\n')
  mkdir -p "$api/deploy"
  cat > "$api/deploy/config.json" <<JSON
{"profile":{"secureChannelRequired":false,"securityLevels":[{"children":[{"children":[],"name":"api"}],"name":"Authenticated"}],"timestamp":1797427710077,"type":"basic-token"},"settings":{"tokenHash":"$hash"}}
JSON
  echo '{"scope":"A","version":1,"restricted":false,"overridable":true,"files":["config.json"],"attributes":{"uuid":"4b6f1c52-0a3e-4d0e-8f1a-5d2a7c9e3b10","enabled":true}}' > "$api/deploy/resource.json"
  echo "api token: deploy"
fi
