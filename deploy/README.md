# perfelyniX's InstaBox Hermes & Cloudflare Deployment Guide

This bundle deploys **perfelyniX's** (`perfelynix.com` / `auth.perfelynix.com`) together with **NousResearch Hermes Agent** and the **Hermes Bridge** (port `3100`) on your InstaBox VPS node so Hermes stays online (`sleep 1` fast keepalive) and supports live model switching across Bansos.Gratis (`claude-fable-5.2`, `gpt-6.2-astra`, `glm-5.4`, `kimi-k3.1-pro`, `qwen4-max`, `deepseek-v4.1-flash-1017`), Dahl, MegaSeek, and Gemini.

## Active InstaBox Node
```bash
ssh -p 2222 ibssh_rzfh43jt57ui7v47hvye5xh62y@ssh.instabox.sh
```

## Quick Deployment Steps (Run Inside InstaBox SSH)
1. Clone or sync this repository into `~/perfelynix`.
2. Run the setup script:
   ```bash
   chmod +x deploy/vps-hermes-setup.sh
   ./deploy/vps-hermes-setup.sh
   ```
3. Publish port `3100` (Hermes Bridge) via InstaBox CLI and link the HTTPS bridge URL inside **perfelyniX's → Architecture & Hermes** (or Cloudflare Secrets `VPS1_HERMES_URL` + `HERMES_BRIDGE_SECRET`).
