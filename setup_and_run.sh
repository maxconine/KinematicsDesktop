#!/bin/bash

# Activate virtual environment
source venv/bin/activate

# Set environment variables for OpenBLAS
export LDFLAGS="-L/opt/homebrew/opt/openblas/lib"
export CPPFLAGS="-I/opt/homebrew/opt/openblas/include"
export CMAKE_PREFIX_PATH="/opt/homebrew/opt/openblas"
export PKG_CONFIG_PATH="/opt/homebrew/opt/openblas/lib/pkgconfig:/opt/homebrew/opt/pkgconf/lib/pkgconfig"

# Install requirements
pip install -r backend/requirements.txt

# Run the backend
python backend/main.py
