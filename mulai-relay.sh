#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/relay"
docker compose up -d --build
echo "Relay dashboard: http://127.0.0.1:8899"
echo "Kamera HP: http://127.0.0.1:8899/kamera?cam=cam1"
