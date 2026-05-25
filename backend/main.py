"""
main.py — FastAPI sidecar server for KinematicsDesktop.

Runs on http://127.0.0.1:8765 and serves as the math backend for the Tauri
frontend.  All heavy computation (NumPy/SciPy kinematics) happens here.

Endpoints
---------
GET  /health                        — liveness probe
POST /api/solve/corner              — solve single corner static metrics
POST /api/solve/axle                — solve full axle (both corners + roll center)
POST /api/solve/full-car            — solve both axles + anti-dive/squat/lift
POST /api/dynamic/bump-steer        — bump/droop sweep for one corner
POST /api/dynamic/steer-sweep       — rack travel sweep (Ackermann)
POST /api/optimize/corner           — optimize one corner to match targets
POST /api/defaults/hardpoints       — return default FSAE hardpoints
GET  /api/defaults/targets          — return default FSAE optimization targets
"""

from __future__ import annotations
import logging
import sys
from typing import Optional

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from kinematics.solver import (
    SuspensionSolver,
    CornerHardpoints,
    CornerMetrics,
    AxleMetrics,
    DynamicMetrics,
    default_front_left_hardpoints,
    default_front_right_hardpoints,
    default_rear_left_hardpoints,
    default_rear_right_hardpoints,
    anti_dive_percentage,
    anti_squat_percentage,
    anti_lift_percentage,
    steering_torque_nm,
)
from kinematics.optimizer import SuspensionOptimizer, OptimizationTargets

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stdout,
)
log = logging.getLogger("kinematics-server")

app = FastAPI(
    title="KinematicsDesktop Backend",
    version="0.1.0",
    description="FSAE Suspension Kinematics Math Engine",
)

# Allow the Tauri webview (and local dev server) to call this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Pydantic request/response models
# ---------------------------------------------------------------------------

class HardpointData(BaseModel):
    uaf: list[float] = Field(..., min_length=3, max_length=3)
    uar: list[float] = Field(..., min_length=3, max_length=3)
    ubj: list[float] = Field(..., min_length=3, max_length=3)
    laf: list[float] = Field(..., min_length=3, max_length=3)
    lar: list[float] = Field(..., min_length=3, max_length=3)
    lbj: list[float] = Field(..., min_length=3, max_length=3)
    tri: list[float] = Field(..., min_length=3, max_length=3)
    tro: list[float] = Field(..., min_length=3, max_length=3)
    wc:  list[float] = Field(..., min_length=3, max_length=3)
    tire_radius: float = 263.0

    def to_domain(self) -> CornerHardpoints:
        return CornerHardpoints(**self.model_dump())


class SolveCornerRequest(BaseModel):
    hardpoints:     HardpointData
    rack_travel_mm: float = 0.0
    is_left_side:   bool  = True


class SolveAxleRequest(BaseModel):
    left_hardpoints:  HardpointData
    right_hardpoints: HardpointData
    rack_travel_mm:   float = 0.0


class FullCarHardpoints(BaseModel):
    front_left:  HardpointData
    front_right: HardpointData
    rear_left:   HardpointData
    rear_right:  HardpointData


class FullCarRequest(BaseModel):
    hardpoints:     FullCarHardpoints
    rack_travel_mm: float = 0.0
    cg_height_mm:   float = 300.0
    wheelbase_mm:   float = 1549.4


class BumpSteerRequest(BaseModel):
    hardpoints:        HardpointData
    travel_range_mm:   float = 38.1
    steps:             int   = 21
    is_left_side:      bool  = True


class SteerSweepRequest(BaseModel):
    left_hardpoints:  HardpointData
    right_hardpoints: HardpointData
    rack_range_mm:    float = 40.0
    steps:            int   = 21


class OptimizeTargetsData(BaseModel):
    # None = disabled (excluded from cost function)
    camber_deg:          Optional[float] = None    # tied to KPI in simplified model
    caster_deg:          Optional[float] =  5.0
    kpi_deg:             Optional[float] = 10.0
    scrub_radius_mm:     Optional[float] = -20.0   # natural value at KPI=10°
    mechanical_trail_mm: Optional[float] = -17.0   # natural value at caster=5°
    toe_deg:             Optional[float] = None    # model artefact at zero steer
    rc_height_mm:        Optional[float] = None
    ic_distance_mm:      Optional[float] = None
    weight_camber:       float = 3.0
    weight_caster:       float = 2.5
    weight_kpi:          float = 3.0
    weight_scrub:        float = 0.5
    weight_trail:        float = 0.5
    weight_toe:          float = 2.0
    weight_rc_height:    float = 2.0
    weight_ic_dist:      float = 1.5


class OptimizeCornerRequest(BaseModel):
    hardpoints:     HardpointData
    targets:        OptimizeTargetsData
    locked_joints:  list[str] = Field(default_factory=list)
    is_left_side:   bool  = True
    max_delta_mm:   float = 35.0
    max_iter:       int   = 300
    use_global:     bool  = True   # run differential_evolution first pass


class AntiGeometryRequest(BaseModel):
    front_upper_angle: float = 5.0    # degrees from horizontal
    front_lower_angle: float = 3.0
    rear_upper_angle:  float = 4.0
    rear_lower_angle:  float = 2.5
    cg_height_mm:      float = 300.0
    wheelbase_mm:      float = 1549.4
    front_brake_bias:  float = 0.65
    rear_brake_bias:   float = 0.35


class AnalysisSweepRequest(BaseModel):
    motion_type:   str   = 'heave'   # heave | roll | pitch | steer | warp
    profile_type:  str   = 'sine'    # sine | linear | constant
    amplitude:     float = 38.1      # mm or degrees
    frequency:     float = 1.0       # cycles over sweep
    offset:        float = 0.0
    phase_deg:     float = 0.0
    steps:         int   = 36
    hardpoints:    FullCarHardpoints = None  # type: ignore
    cg_height_mm:  float = 300.0
    wheelbase_mm:  float = 1549.4


# ---------------------------------------------------------------------------
# API routes
# ---------------------------------------------------------------------------

@app.get("/", include_in_schema=False)
def root():
    """Root redirect — the frontend is served by Vite on port 1420, not here."""
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/docs")


@app.get("/health")
def health():
    return {"status": "healthy", "version": "0.1.0"}


@app.post("/api/solve/corner", response_model=CornerMetrics)
def solve_corner(req: SolveCornerRequest):
    hp = req.hardpoints.to_domain()
    return SuspensionSolver.solve_corner(hp, req.rack_travel_mm, req.is_left_side)


@app.post("/api/solve/axle")
def solve_axle(req: SolveAxleRequest):
    lhp = req.left_hardpoints.to_domain()
    rhp = req.right_hardpoints.to_domain()
    result = SuspensionSolver.solve_axle(lhp, rhp, req.rack_travel_mm)
    # Convert dataclasses to dict for JSON serialization
    import dataclasses
    return dataclasses.asdict(result)


@app.post("/api/solve/full-car")
def solve_full_car(req: FullCarRequest):
    import dataclasses
    hp = req.hardpoints

    front = SuspensionSolver.solve_axle(
        hp.front_left.to_domain(),
        hp.front_right.to_domain(),
        req.rack_travel_mm,
    )
    rear = SuspensionSolver.solve_axle(
        hp.rear_left.to_domain(),
        hp.rear_right.to_domain(),
        0.0,   # rear has no steering rack travel
    )

    # Compute arm angles from hardpoints (front view angle from horizontal)
    fl = hp.front_left.to_domain()
    rl_hp = hp.rear_left.to_domain()
    import numpy as np

    def arm_angle_deg(inner: list[float], outer: list[float]) -> float:
        """Front-view angle of arm from horizontal (degrees)."""
        dy = outer[1] - inner[1]
        dz = outer[2] - inner[2]
        return float(np.degrees(np.arctan2(abs(dz), abs(dy))))

    fl_u_inner = [(a+b)/2 for a,b in zip(fl.uaf, fl.uar)]
    fl_l_inner = [(a+b)/2 for a,b in zip(fl.laf, fl.lar)]
    rl_u_inner = [(a+b)/2 for a,b in zip(rl_hp.uaf, rl_hp.uar)]
    rl_l_inner = [(a+b)/2 for a,b in zip(rl_hp.laf, rl_hp.lar)]

    front_ua = arm_angle_deg(fl_u_inner, fl.ubj)
    front_la = arm_angle_deg(fl_l_inner, fl.lbj)
    rear_ua  = arm_angle_deg(rl_u_inner, rl_hp.ubj)
    rear_la  = arm_angle_deg(rl_l_inner, rl_hp.lbj)

    anti_dive  = anti_dive_percentage(front_ua, front_la, req.cg_height_mm, req.wheelbase_mm, 0.65)
    anti_squat = anti_squat_percentage(rear_la, req.cg_height_mm, req.wheelbase_mm, 1.0)
    anti_lift  = anti_lift_percentage(rear_ua, req.cg_height_mm, req.wheelbase_mm, 0.35)

    return {
        "front": dataclasses.asdict(front),
        "rear":  dataclasses.asdict(rear),
        "anti_dive_pct":  anti_dive,
        "anti_squat_pct": anti_squat,
        "anti_lift_pct":  anti_lift,
    }


@app.post("/api/dynamic/bump-steer")
def dynamic_bump_steer(req: BumpSteerRequest):
    import dataclasses
    hp = req.hardpoints.to_domain()
    dm = SuspensionSolver.sweep_bump_droop(
        hp, req.travel_range_mm, req.steps, req.is_left_side
    )
    return dataclasses.asdict(dm)


@app.post("/api/dynamic/steer-sweep")
def dynamic_steer_sweep(req: SteerSweepRequest):
    import dataclasses
    lhp = req.left_hardpoints.to_domain()
    rhp = req.right_hardpoints.to_domain()
    dm = SuspensionSolver.sweep_steer(lhp, rhp, req.rack_range_mm, req.steps)
    return dataclasses.asdict(dm)


@app.post("/api/optimize/corner")
def optimize_corner(req: OptimizeCornerRequest):
    import dataclasses
    hp = req.hardpoints.to_domain()
    targets = OptimizationTargets(**req.targets.model_dump())
    locked  = set(req.locked_joints)
    optimizer = SuspensionOptimizer(targets, locked, req.max_delta_mm)
    opt_hp, scipy_result, metrics = optimizer.optimize(
        hp, req.is_left_side, req.max_iter, req.use_global
    )

    return {
        "optimized_hardpoints": dataclasses.asdict(opt_hp),
        "final_metrics":        dataclasses.asdict(metrics),
        "converged":            bool(scipy_result.success),
        "cost":                 float(scipy_result.fun),
        "iterations":           int(scipy_result.nit),
        "message":              scipy_result.message,
    }


@app.post("/api/defaults/hardpoints")
def default_hardpoints():
    import dataclasses
    return {
        "front_left":  dataclasses.asdict(default_front_left_hardpoints()),
        "front_right": dataclasses.asdict(default_front_right_hardpoints()),
        "rear_left":   dataclasses.asdict(default_rear_left_hardpoints()),
        "rear_right":  dataclasses.asdict(default_rear_right_hardpoints()),
    }


@app.get("/api/defaults/targets")
def default_targets():
    return OptimizationTargets().__dict__


@app.post("/api/analysis/sweep")
def analysis_sweep(req: AnalysisSweepRequest):
    """
    Full-car motion sweep for the Analysis tab.

    For each step the input profile is evaluated (sine/linear/constant),
    hardpoints are displaced to simulate the motion type, then static metrics
    are computed for all four corners and both axles.

    Motion types:
      heave  — all four corners move equally in Z (+bump = positive input)
      roll   — left corners bump, right corners droop by equal amounts
      pitch  — front corners bump, rear droop (or vice versa)
      steer  — rack travel varies (amplitude = max rack mm); rear stationary
      warp   — FL+RR bump, FR+RL droop (diagonal cross-articulation)
    """
    import numpy as np
    import dataclasses

    hp = req.hardpoints
    steps = max(2, req.steps)
    t = np.linspace(0.0, 1.0, steps)

    # --- Build input profile values ---
    if req.profile_type == 'sine':
        phase = np.radians(req.phase_deg)
        values = req.offset + req.amplitude * np.sin(
            2 * np.pi * req.frequency * t + phase
        )
    elif req.profile_type == 'linear':
        values = req.offset + req.amplitude * (2 * t - 1)   # -amp → +amp
    else:  # constant
        values = np.full(steps, req.offset + req.amplitude)

    def displace_corner(hp_data: HardpointData, dz: float) -> CornerHardpoints:
        """Translate all wheel-side points vertically by dz mm."""
        ch = hp_data.to_domain()
        # Wheel-side joints translate with the wheel
        wheel_joints = ['ubj', 'lbj', 'tro', 'wc']
        d = dataclasses.asdict(ch)
        for j in wheel_joints:
            d[j] = [d[j][0], d[j][1], d[j][2] + dz]
        return CornerHardpoints(**d)

    def solve_corner_safe(hp_c: CornerHardpoints, rack: float, is_left: bool) -> "CornerMetrics":
        try:
            return SuspensionSolver.solve_corner(hp_c, rack, is_left)
        except Exception:
            return CornerMetrics()

    result_steps = []
    for v in values:
        v = float(v)

        # Compute per-corner displacements based on motion type
        if req.motion_type == 'heave':
            dz_fl = dz_fr = dz_rl = dz_rr = v
            rack = 0.0
        elif req.motion_type == 'roll':
            dz_fl = dz_rl = v      # left bump
            dz_fr = dz_rr = -v    # right droop
            rack = 0.0
        elif req.motion_type == 'pitch':
            dz_fl = dz_fr = v      # front bump
            dz_rl = dz_rr = -v    # rear droop
            rack = 0.0
        elif req.motion_type == 'steer':
            dz_fl = dz_fr = dz_rl = dz_rr = 0.0
            rack = v   # v is rack travel in mm
        elif req.motion_type == 'warp':
            dz_fl = dz_rr = v
            dz_fr = dz_rl = -v
            rack = 0.0
        else:
            dz_fl = dz_fr = dz_rl = dz_rr = v
            rack = 0.0

        fl = displace_corner(hp.front_left,  dz_fl)
        fr = displace_corner(hp.front_right, dz_fr)
        rl = displace_corner(hp.rear_left,   dz_rl)
        rr = displace_corner(hp.rear_right,  dz_rr)

        fl_m = solve_corner_safe(fl, rack, True)
        fr_m = solve_corner_safe(fr, rack, False)
        rl_m = solve_corner_safe(rl, 0.0,  True)
        rr_m = solve_corner_safe(rr, 0.0,  False)

        # Axle roll-center heights
        try:
            front_axle = SuspensionSolver.solve_axle(fl, fr, rack)
            front_rc = front_axle.roll_center_height_mm
        except Exception:
            front_rc = 0.0

        try:
            rear_axle = SuspensionSolver.solve_axle(rl, rr, 0.0)
            rear_rc = rear_axle.roll_center_height_mm
        except Exception:
            rear_rc = 0.0

        result_steps.append({
            "input_value":         v,
            "front_left_camber":   fl_m.camber_deg,
            "front_right_camber":  fr_m.camber_deg,
            "rear_left_camber":    rl_m.camber_deg,
            "rear_right_camber":   rr_m.camber_deg,
            "front_left_toe":      fl_m.toe_deg,
            "front_right_toe":     fr_m.toe_deg,
            "rear_left_toe":       rl_m.toe_deg,
            "rear_right_toe":      rr_m.toe_deg,
            "front_rc_height":     front_rc,
            "rear_rc_height":      rear_rc,
            "front_left_scrub":    fl_m.scrub_radius_mm,
            "front_right_scrub":   fr_m.scrub_radius_mm,
            "front_left_kpi":      fl_m.kpi_deg,
            "front_right_kpi":     fr_m.kpi_deg,
        })

    return {"steps": result_steps, "motion_type": req.motion_type}


@app.post("/api/anti-geometry")
def compute_anti_geometry(req: AntiGeometryRequest):
    return {
        "anti_dive_pct":  anti_dive_percentage(
            req.front_upper_angle, req.front_lower_angle,
            req.cg_height_mm, req.wheelbase_mm, req.front_brake_bias
        ),
        "anti_squat_pct": anti_squat_percentage(
            req.rear_lower_angle, req.cg_height_mm, req.wheelbase_mm
        ),
        "anti_lift_pct":  anti_lift_percentage(
            req.rear_upper_angle, req.cg_height_mm, req.wheelbase_mm, req.rear_brake_bias
        ),
    }


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    log.info("Starting KinematicsDesktop backend on port 8765…")
    uvicorn.run(
        app,
        host="127.0.0.1",
        port=8765,
        log_level="info",
        access_log=True,
    )
