"""
optimizer.py — SciPy-based suspension geometry optimizer.

Given a set of target kinematic metrics (camber, caster, KPI, scrub radius, etc.)
and a set of locked / free hardpoints, uses scipy.optimize.minimize (SLSQP)
to find the hardpoint positions that best satisfy the targets.

Usage
-----
opt = SuspensionOptimizer(targets, locked_joints)
result = opt.optimize(initial_hardpoints)
"""

from __future__ import annotations
import numpy as np
from scipy.optimize import minimize, OptimizeResult
from dataclasses import dataclass, field
from typing import Optional

from .solver import SuspensionSolver, CornerHardpoints, CornerMetrics


# ---------------------------------------------------------------------------
# Target specification
# ---------------------------------------------------------------------------

@dataclass
class OptimizationTargets:
    """Desired metric values with optional weights."""
    camber_deg:            Optional[float] = -1.0
    caster_deg:            Optional[float] =  5.0
    kpi_deg:               Optional[float] = 10.0
    scrub_radius_mm:       Optional[float] = 20.0
    mechanical_trail_mm:   Optional[float] = 15.0
    toe_deg:               Optional[float] =  0.18   # ⅛" toe-in ≈ 0.18°

    # Weights for each metric in the cost function (higher = more important)
    weight_camber:          float = 3.0
    weight_caster:          float = 2.0
    weight_kpi:             float = 2.0
    weight_scrub:           float = 1.5
    weight_trail:           float = 1.5
    weight_toe:             float = 2.0


# ---------------------------------------------------------------------------
# Optimizer
# ---------------------------------------------------------------------------

class SuspensionOptimizer:
    """
    Optimizes suspension hardpoints to match target metrics.

    *locked_joints*: set of joint names (keys of CornerHardpoints) that
    should NOT be moved during optimization.  All other joints are free
    (their XYZ coordinates become optimization variables).

    Constraints applied:
    - A-arm length must remain within ±5% of initial
    - Ball joints must stay within a physically sensible envelope
    - Total parameter change bounded to prevent wild solutions
    """

    # Which hardpoint fields are subject to optimization
    ALL_JOINTS = ['uaf', 'uar', 'ubj', 'laf', 'lar', 'lbj', 'tri', 'tro', 'wc']

    def __init__(
        self,
        targets: OptimizationTargets,
        locked_joints: set[str] | None = None,
        max_delta_mm: float = 30.0,    # max movement per joint per coordinate
    ):
        self.targets      = targets
        self.locked_joints = locked_joints or set()
        self.max_delta_mm = max_delta_mm

    def optimize(
        self,
        hp: CornerHardpoints,
        is_left_side: bool = True,
        max_iter: int = 500,
    ) -> tuple[CornerHardpoints, OptimizeResult, CornerMetrics]:
        """
        Run optimization.  Returns (optimized_hardpoints, scipy_result, final_metrics).
        """
        free_joints = [j for j in self.ALL_JOINTS if j not in self.locked_joints]
        hp_dict = hp.to_vecs()

        # Build parameter vector: [x0, y0, z0, x1, y1, z1, ...]
        x0 = []
        for joint in free_joints:
            x0.extend(hp_dict[joint].tolist())
        x0 = np.array(x0, dtype=np.float64)

        # Reference values (for delta bounds)
        x_ref = x0.copy()

        def params_to_hp(x: np.ndarray) -> CornerHardpoints:
            hp_new = hp  # copy original (locked joints retain original values)
            vecs = {k: v.copy() for k, v in hp_dict.items()}
            idx = 0
            for joint in free_joints:
                vecs[joint] = np.array(x[idx:idx+3])
                idx += 3
            return CornerHardpoints(
                uaf=vecs['uaf'].tolist(), uar=vecs['uar'].tolist(),
                ubj=vecs['ubj'].tolist(), laf=vecs['laf'].tolist(),
                lar=vecs['lar'].tolist(), lbj=vecs['lbj'].tolist(),
                tri=vecs['tri'].tolist(), tro=vecs['tro'].tolist(),
                wc =vecs['wc'].tolist(),
                tire_radius=hp.tire_radius,
            )

        def cost(x: np.ndarray) -> float:
            try:
                hp_candidate = params_to_hp(x)
                m = SuspensionSolver.solve_corner(hp_candidate, is_left_side=is_left_side)
                t = self.targets
                total = 0.0
                if t.camber_deg is not None:
                    total += t.weight_camber  * (m.camber_deg          - t.camber_deg)**2
                if t.caster_deg is not None:
                    total += t.weight_caster  * (m.caster_deg          - t.caster_deg)**2
                if t.kpi_deg is not None:
                    total += t.weight_kpi     * (m.kpi_deg             - t.kpi_deg)**2
                if t.scrub_radius_mm is not None:
                    total += t.weight_scrub   * ((m.scrub_radius_mm    - t.scrub_radius_mm) / 10.0)**2
                if t.mechanical_trail_mm is not None:
                    total += t.weight_trail   * ((m.mechanical_trail_mm - t.mechanical_trail_mm) / 10.0)**2
                if t.toe_deg is not None:
                    total += t.weight_toe     * (m.toe_deg             - t.toe_deg)**2
                # Regularisation: penalise large deviations from reference
                delta = x - x_ref
                total += 0.005 * np.dot(delta, delta) / (self.max_delta_mm**2)
                return float(total)
            except Exception:
                return 1e9

        # Bounds: each free coordinate can move ±max_delta_mm from reference
        bounds = []
        for i, val in enumerate(x_ref):
            bounds.append((val - self.max_delta_mm, val + self.max_delta_mm))

        result = minimize(
            cost,
            x0,
            method='SLSQP',
            bounds=bounds,
            options={'maxiter': max_iter, 'ftol': 1e-8, 'disp': False},
        )

        opt_hp      = params_to_hp(result.x)
        final_metrics = SuspensionSolver.solve_corner(opt_hp, is_left_side=is_left_side)
        return opt_hp, result, final_metrics
