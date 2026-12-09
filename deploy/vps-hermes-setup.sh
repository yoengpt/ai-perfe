#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# perfelyniX's + Hermes Agent InstaBox Setup Script
# Run inside your InstaBox VPS SSH session:
#   ssh -p 2222 ibssh_rzfh43jt57ui7v47hvye5xh62y@ssh.instabox.sh
# ==============================================================================

APP_DIR="${PERFELYNIX_APP_DIR:-$HOME/perfelynix}"
VAULT_DIR="${VPS_DATA_DIR:-$HOME/.perfelynix-vault}"
NODE_LABEL="${VPS_NODE_NAME:-InstaBox-Hermes-Node}"

echo "[1/6] Preparing directories ($APP_DIR & $VAULT_DIR)..."
mkdir -p "$APP_DIR" "$VAULT_DIR" "$HOME/.hermes/skills" "$HOME/.perfelynix-logs"

if ! command -v node >/dev/null 2>&1; then
  echo "[2/6] Installing Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - || true
  sudo apt-get install -y nodejs git curl jq || true
fi

echo "[3/6] Installing NousResearch Hermes Agent..."
if ! command -v hermes >/dev/null 2>&1; then
  curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash || true
  export PATH="$HOME/.local/bin:$HOME/.hermes/bin:$PATH"
fi

if [[ -z "${BANSOS_API_KEY:-}" ]]; then
  read -rsp "Enter BANSOS_API_KEY (for https://bansos.gratis/v1): " BANSOS_API_KEY
  echo ""
fi

if [[ -z "${DAHL_API_KEY:-}" ]]; then
  read -rsp "Enter DAHL_API_KEY (optional if using Bansos primary): " DAHL_API_KEY || true
  echo ""
fi

if [[ -z "${HERMES_BRIDGE_SECRET:-}" ]]; then
  HERMES_BRIDGE_SECRET="$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  echo "Generated HERMES_BRIDGE_SECRET (save this in perfelynix.com): $HERMES_BRIDGE_SECRET"
fi

echo "[4/6] Configuring Hermes Agent for Bansos.Gratis + Dahl + MegaSeek..."
cat > "$HOME/.hermes/.env" <<EOF
OPENAI_BASE_URL=https://bansos.gratis/v1
OPENAI_API_KEY=${BANSOS_API_KEY}
HERMES_MODEL=claude-fable-5.2
HERMES_FALLBACK_MODELS=gpt-6.2-astra,glm-5.4,kimi-k3.1-pro,qwen4-max,deepseek-v4.1-flash-1017
BANSOS_BASE_URL=https://bansos.gratis/v1
BANSOS_API_KEY=${BANSOS_API_KEY}
BANSOS_API_KEY_2=${BANSOS_API_KEY_2:-}
DAHL_BASE_URL=https://inference.dahl.global/v1
DAHL_API_KEY=${DAHL_API_KEY:-}
MEGASEEK_BASE_URL=https://api.megaseek.dev/v1
MEGASEEK_API_KEY=${MEGASEEK_API_KEY:-}
EOF
chmod 600 "$HOME/.hermes/.env"

cat > "$APP_DIR/.env" <<EOF
PORT=3000
APP_URL=https://perfelynix.com
BANSOS_BASE_URL=https://bansos.gratis/v1
BANSOS_API_KEY=${BANSOS_API_KEY}
BANSOS_API_KEY_2=${BANSOS_API_KEY_2:-}
DAHL_BASE_URL=https://inference.dahl.global/v1
DAHL_API_KEY=${DAHL_API_KEY:-}
DAHL_PRIMARY_MODEL=zai-org/GLM-5.3-Flash
DAHL_TIMEOUT_MS=45000
MEGASEEK_BASE_URL=https://api.megaseek.dev/v1
MEGASEEK_API_KEY=${MEGASEEK_API_KEY:-}
MEGASEEK_MODEL=deepseek-v4.1-flash
VPS_DATA_DIR=${VAULT_DIR}
VPS_NODE_NAME=${NODE_LABEL}
HERMES_BRIDGE_PORT=3100
HERMES_BRIDGE_SECRET=${HERMES_BRIDGE_SECRET}
PERFELYNIX_APP_DIR=${APP_DIR}
EOF
chmod 600 "$APP_DIR/.env"

echo "[5/6] Installing & building perfelyniX's if package.json exists..."
if [[ -f "$APP_DIR/package.json" ]]; then
  cd "$APP_DIR"
  npm install
  npm run build
fi

echo "[6/6] Starting fast keepalive daemons (Hermes Gateway + Hermes Bridge :3100 + App :3000)..."
start_keepalive() {
  local name="$1"
  local cmd="$2"
  local logfile="$HOME/.perfelynix-logs/${name}.log"
  local pidfile="$HOME/.perfelynix-logs/${name}.pid"

  if [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    kill "$(cat "$pidfile")" || true
    sleep 1
  fi

  nohup bash -c "set -a; [ -f '$APP_DIR/.env' ] && source '$APP_DIR/.env'; set +a; while true; do $cmd >> '$logfile' 2>&1; sleep 1; done" >/dev/null 2>&1 &
  echo $! > "$pidfile"
  echo "  -> Started keepalive '$name' (PID $(cat "$pidfile"), log $logfile)"
}

if command -v hermes >/dev/null 2>&1; then
  hermes gateway install || true
  start_keepalive "hermes-gateway" "hermes gateway start"
fi

if [[ -f "$APP_DIR/deploy/hermes-bridge.mjs" ]]; then
  start_keepalive "hermes-bridge" "node '$APP_DIR/deploy/hermes-bridge.mjs'"
fi

if [[ -f "$APP_DIR/server.ts" ]]; then
  start_keepalive "perfelynix-web" "NODE_ENV=production npx tsx '$APP_DIR/server.ts'"
fi

echo ""
echo "==================================================================="
echo "Setup complete on node: $NODE_LABEL"
echo "1. Web app running on port 3000 (keepalive)"
echo "2. Hermes bridge running on port 3100 (keepalive)"
echo "3. Publish bridge port 3100 via InstaBox CLI:"
echo "     npx instabox@latest port publish <box-id> 3100"
echo "==================================================================="
