#!/usr/bin/env bash
# ==============================================================================
# Script khởi chạy EXT4 Visualizer Web Demo trên Ubuntu
# (Gọi thẳng run.py để có đủ /api/run chạy C thật & /shutdown dừng server)
# ==============================================================================

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec python3 -u "$DIR/run.py"
