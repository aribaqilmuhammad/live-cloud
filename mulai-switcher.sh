#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "Switcher: http://localhost:8790"
exec node switcher/server.js
