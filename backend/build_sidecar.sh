#!/usr/bin/env bash
# build_sidecar.sh — Compile the Python backend into a standalone binary
# that Tauri will bundle as a sidecar.
#
# Usage:
#   cd backend
#   pip install -r requirements.txt
#   bash build_sidecar.sh
#
# Output: ../src-tauri/binaries/kinematics-server-aarch64-apple-darwin
# (Tauri expects the sidecar binary in src-tauri/binaries/ with the
#  platform triple suffix.)

set -euo pipefail

PLATFORM_TRIPLE="${TAURI_TARGET_TRIPLE:-aarch64-apple-darwin}"
BINARY_NAME="kinematics-server"
OUTPUT_DIR="../src-tauri/binaries"

echo "Building KinematicsDesktop Python sidecar for ${PLATFORM_TRIPLE}…"

mkdir -p "${OUTPUT_DIR}"

pyinstaller \
  --onefile \
  --name "${BINARY_NAME}" \
  --distpath "${OUTPUT_DIR}" \
  --noconfirm \
  --hidden-import=uvicorn.logging \
  --hidden-import=uvicorn.loops \
  --hidden-import=uvicorn.loops.auto \
  --hidden-import=uvicorn.protocols \
  --hidden-import=uvicorn.protocols.http \
  --hidden-import=uvicorn.protocols.http.auto \
  --hidden-import=uvicorn.protocols.websockets \
  --hidden-import=uvicorn.protocols.websockets.auto \
  --hidden-import=uvicorn.lifespan \
  --hidden-import=uvicorn.lifespan.on \
  --hidden-import=scipy._lib.messagestream \
  --hidden-import=scipy.special._ufuncs_cxx \
  --hidden-import=scipy.linalg.cython_blas \
  --hidden-import=scipy.linalg.cython_lapack \
  --collect-all build123d \
  main.py

# Rename to include platform triple (required by Tauri sidecar spec)
mv "${OUTPUT_DIR}/${BINARY_NAME}" \
   "${OUTPUT_DIR}/${BINARY_NAME}-${PLATFORM_TRIPLE}"

echo "✓ Sidecar built: ${OUTPUT_DIR}/${BINARY_NAME}-${PLATFORM_TRIPLE}"
