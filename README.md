# KinematicsDesktop — FSAE Suspension CAD & Kinematics

A macOS Apple Silicon desktop application for parametric double-wishbone suspension design and kinematic analysis, targeting FSAE autocross.

---

## Architecture

```
KinematicsDesktop/
├── src/                        # React + Vite frontend (TypeScript)
│   ├── App.tsx
│   ├── index.css               # Tailwind + purple light-mode design system
│   ├── components/
│   │   ├── layout/             # TitleBar, TabBar, AppLayout
│   │   ├── panels/             # FrontSuspensionPanel, RearSuspensionPanel,
│   │   │                       #   SetupPanel, MetricsPanel, HardpointsEditor,
│   │   │                       #   TargetsEditor, OptimizeButton
│   │   └── viewport/           # SuspensionViewport (R3F), CarModel
│   ├── stores/
│   │   └── suspensionStore.ts  # Zustand + immer global state
│   ├── lib/
│   │   ├── api.ts              # FastAPI HTTP client
│   │   ├── types.ts            # Shared TypeScript types
│   │   └── utils.ts            # Formatting, clamp, conversions
│   └── hooks/
│       └── useProjectIO.ts     # .fsaesusp save / load (Tauri + browser)
├── backend/                    # Python FastAPI sidecar
│   ├── main.py                 # FastAPI app, all API routes
│   ├── kinematics/
│   │   ├── geometry.py         # 3D vector math, SAE coordinate utilities
│   │   ├── solver.py           # Double-wishbone solver, bump/steer sweeps
│   │   └── optimizer.py        # SciPy SLSQP optimizer
│   ├── tests/
│   │   └── test_kinematics.py  # 20 unit tests (all passing)
│   ├── requirements.txt
│   └── build_sidecar.sh        # PyInstaller → src-tauri/binaries/
└── src-tauri/                  # Tauri Rust shell
    ├── tauri.conf.json
    ├── Cargo.toml
    └── src/main.rs             # Sidecar launcher + health check command
```

---

## Prerequisites

### macOS Apple Silicon (M-series)
- **Node.js** ≥ 20 (`brew install node`)
- **Rust** + Cargo (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`)
- **Python** ≥ 3.11 (`brew install python`)
- **Xcode Command Line Tools** (`xcode-select --install`)

---

## Quick Start — Development Mode

### 1. Install frontend dependencies

```bash
npm install
```

### 2. Install Python backend dependencies

```bash
pip3 install -r backend/requirements.txt
```

### 3. Start the Python sidecar manually (dev mode)

```bash
python3 backend/main.py
# → Running on http://127.0.0.1:8765
```

### 4. Start the Vite dev server (separate terminal)

```bash
npm run dev
# → http://localhost:1420
```

Open `http://localhost:1420` in your browser, or run `npm run tauri:dev` for the full Tauri window.

---

## Running Tests

```bash
# Backend kinematics unit tests (20 tests)
python3 -m pytest backend/tests/test_kinematics.py -v

# Expected: 20 passed
```

---

## Production Build (macOS arm64)

### 1. Build the Python sidecar binary

```bash
cd backend
pip3 install pyinstaller
bash build_sidecar.sh
# Outputs: src-tauri/binaries/kinematics-server-aarch64-apple-darwin
```

### 2. Build the Tauri app

```bash
npm run tauri:build
# Outputs: src-tauri/target/release/bundle/
```

The `.dmg` will be in `src-tauri/target/release/bundle/dmg/`.

---

## API Reference

The FastAPI backend runs on `http://127.0.0.1:8765`.
Interactive docs at `http://127.0.0.1:8765/docs` (Swagger UI) when running.

| Method | Path | Description |
|--------|------|-------------|
| GET    | `/health` | Liveness probe |
| POST   | `/api/solve/corner` | Single-corner static metrics |
| POST   | `/api/solve/axle` | Both corners + roll center |
| POST   | `/api/solve/full-car` | Full car + anti-dive/squat/lift |
| POST   | `/api/dynamic/bump-steer` | Bump/droop travel sweep |
| POST   | `/api/dynamic/steer-sweep` | Rack travel sweep (Ackermann) |
| POST   | `/api/optimize/corner` | SciPy SLSQP optimizer |
| POST   | `/api/defaults/hardpoints` | FSAE default hardpoints |
| GET    | `/api/defaults/targets` | Default optimization targets |

---

## Coordinate System

SAE vehicle axes (SAE J670):

```
X  →  forward  (positive toward front of vehicle)
Y  →  left     (positive toward driver-left / outboard on left side)
Z  →  up       (positive upward)
```

All hardpoint coordinates are in **millimetres**. Angles are in **degrees** throughout the public API.

Three.js viewport uses Y-up; the car model applies the transform:
`THREE = (SAE.x, SAE.z, −SAE.y)`

---

## Metrics Reference

### Static Corner Metrics (both axles)
- **Camber** — SAE J670: negative = top of wheel leans inboard
- **Toe** — positive = toe-in
- **Caster** — positive = upper kingpin rearward (stabilising)
- **KPI** — Kingpin Inclination; positive = upper kingpin inboard
- **Scrub Radius** — ISO 8855 lateral distance from KP ground intercept to contact patch
- **Mechanical Trail** — longitudinal distance from KP intercept to contact patch
- **Caster Offset at WC** — longitudinal distance from KP axis to wheel centre
- **Spindle Length** — lateral distance from KP axis to wheel centre
- **Roll Centre Height** — geometric (instant-centre) method

### Front Axle Only
- **Steering Torque** — `T_wheel = Tire_Mz + Tire_Fy × (mechanical_trail + caster_trail)`

### Dynamic Sweeps
- **Camber Gain** — camber change vs. bump/droop travel
- **Bump Steer** — toe change vs. bump/droop travel
- **Roll Camber Coefficient** — d(camber)/d(travel)
- **Ackermann %** — 100% = perfect Ackermann; >100% = pro-Ackermann
- **Contact Patch Migration** — lateral movement of CP during steering

### Full-Car View
- **Roll Centre** (front + rear) — shown as magenta sphere in viewport
- **Instant Centres** — cyan spheres
- **Centre of Mass** — amber crosshair
- **Anti-Dive %** — braking geometry; front axle
- **Anti-Squat %** — acceleration geometry; rear axle
- **Anti-Lift %** — braking geometry; rear axle

---

## Default FSAE Targets (Autocross)

| Metric | Target | Rationale |
|--------|--------|-----------|
| Camber | −1.0° | Slight negative for cornering load |
| Caster | 5.0° | Mid-range 5°–7° for steering feel |
| KPI | 10.0° | 4–7 Nm steering torque target |
| Scrub Radius | ~20 mm | Moderate positive scrub |
| Mechanical Trail | ~15 mm | Stable self-centring |
| Static Toe | 0.18° (⅛") | Toe-in front and rear |
| Wheelbase | 61" (1549 mm) | |
| Track (F/R) | 48" (1219 mm) | |
| Tires | Hoosier 20.5×7.0-13 R20 | OD 20.7", 7" rim |
| Travel | ±1.5" (±38.1 mm) | 3" total travel |

---

## Project Files

Projects are saved as `.fsaesusp` files (plain JSON). They store:
- Vehicle setup (wheelbase, track, tire spec, CG height)
- All four-corner hardpoints
- Optimization targets per axle
- Locked joint sets

---

## Known Limitations (v0.1)

- The bump/droop dynamic sweep uses a simplified rigid-body translation of the wheel-side points rather than solving the full 4-bar linkage constraint; camber gain and bump steer curves are therefore first-order approximations.
- The steer model uses a small-angle approximation for rack-to-wheel-steer conversion; accuracy degrades beyond ±15° steer angle.
- `build123d` STEP export is wired up in `requirements.txt` but the STEP generation endpoint is reserved for v0.2.
- Anti-dive/squat percentages use the simplified front-view arm angle method; a full TLLTD-based model is planned for v0.2.
