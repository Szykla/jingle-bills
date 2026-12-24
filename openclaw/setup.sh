#!/bin/bash
# One OpenClaw profile per elf, because the OpenShell plugin takes one policy and one provider list per
# plugin instance, not per agent. Each profile holds one agent and its own policy file, so the plugin's
# creation-source record names the policy the sandbox really runs under.
# codeMode is off on purpose: it runs JavaScript the model writes in node:vm on the host, which OpenClaw's
# docs call "not security isolation". With it on, a fooled elf would have a way around its sandbox.
# Usage: BANK_HOST=<non-loopback ip> openclaw/setup.sh      Run an elf: openclaw --profile <elf> agent ...
# Optional: ELF_BASE_URL=http://IP:PORT/v1 ELF_MODEL=<id> points the elves at an OpenAI-compatible endpoint instead of
# Anthropic (provider "elfllm", no API key sent, no fallback model). The call is made by OpenClaw on the host, as for
# Anthropic; the sandboxes and their policies stay exactly the same.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
PLUGIN=${OPENSHELL_PLUGIN:-$HOME/.openclaw/extensions/openshell}
ETC=$HOME/.config/elf/policies                       # operator-owned, outside every agent workspace
install -d -m 700 "$ETC"
port=19100
if [ -n "${ELF_BASE_URL:-}" ]; then
  [[ $ELF_BASE_URL =~ ^https?://[^[:space:]\"]+$ && ${ELF_MODEL:-} =~ ^[A-Za-z0-9._:/-]+$ ]] || { echo "bad ELF_BASE_URL or ELF_MODEL" >&2; exit 1; }
  primary="elfllm/$ELF_MODEL"
  models=', "models": { "mode": "merge", "providers": { "elfllm": { "baseUrl": "'"$ELF_BASE_URL"'", "api": "openai-completions", "auth": "none", "models": [ { "id": "'"$ELF_MODEL"'", "name": "'"$ELF_MODEL"'" } ] } } }'
else
  primary="anthropic/${ELF_MODEL:-claude-sonnet-5-6}"; models=''
fi
for elf in mailroom books courier; do
  case $elf in
    mailroom) dir=/sandbox/out;       providers='[]' ;;
    books)    dir=/sandbox/proposals; providers='[]' ;;
    courier)  dir=/sandbox/receipts;  providers='["northpole-bank"]' ;;
  esac
  install -m 600 "$ROOT/policies/elf-$elf.yaml" "$ETC/elf-$elf.yaml"
  state=$HOME/.openclaw-$elf
  install -d -m 700 "$state" "$state/ws"
  install -m 600 "$ROOT/openclaw/agents/$elf/AGENTS.md" "$state/ws/AGENTS.md"
  port=$((port + 100))
  cat > "$state/openclaw.json" <<J
{
  "gateway": { "mode": "local", "bind": "loopback", "port": $port },
  "agents": {
    "defaults": {
      "model": { "primary": "$primary", "fallbacks": [] },
      "sandbox": {
        "mode": "all", "backend": "openshell", "scope": "agent", "workspaceAccess": "rw",
        "docker": { "env": { "BANK_HOST": "${BANK_HOST:-}", "BANK_PORT": "${BANK_PORT:-8765}" } }
      }
    },
    "entries": {
      "$elf": { "workspace": "$state/ws", "tools": { "allow": ["read", "write", "exec"] } }
    }
  },
  "tools": { "elevated": { "enabled": false }, "codeMode": { "enabled": false } },
  "plugins": {
    "load": { "paths": ["$PLUGIN"] },
    "entries": {
      "openshell": { "enabled": true, "config": {
        "from": "${ELF_IMAGE:-elf-sandbox:0.1}", "mode": "remote", "policy": "$ETC/elf-$elf.yaml",
        "providers": $providers, "autoProviders": false, "remoteWorkspaceDir": "$dir"
      } }
    }
  }$models
}
J
  chmod 600 "$state/openclaw.json"
  openclaw --profile "$elf" config validate
done
