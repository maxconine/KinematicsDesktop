"""
optimizer.py — SciPy-based suspension geometry optimizer.

Given a set of target kinematic metrics (KPI, caster, scrub radius,
mechanical trail, and optionally camber, toe, roll-center height, IC
distance) and a set of locked / free hardpoints, uses a two-phase
strategy to find chassis-side hardpoint positions that best satisfy
the targets:

  Phase 1 – Differential Evolution (global)
      A population-based stochastic search that escapes local minima.
      Explores the ±max_delta_mm bounds broadly.  Relatively cheap
      because we limit generations.

  Phase 2 – SLSQP (local refinement)
      Starting from the DE best solution, runs a gradient-based
      polishing step for sub-millimetre precision.

Key design choices
------------------
* Only CHASSIS-SIDE pickup points (uaf, uar, ubj, laf, lar, lbj, tri)
  are optimisation variables by default.  Wheel center (wc) and outer
  tie-rod (tro) define the wheel's position relative to the car body
  and should not be changed during suspension geometry optimisation.

* Roll-centre height is estimated from the single left corner using the
  symmetric-car assumption:
      RC_Z = IC_Z × CP_Y / (CP_Y − IC_Y)

* Metric normalisations prevent one poorly-scaled term from dominating:
      angle terms   — raw degrees (well-scaled; ~1–10 deg range)
      scrub / trail — divided by 10 mm
      RC height     — divided by 25 mm
      IC distance   — divided by 100 mm
"""

from __future__ import annotations
import numpy as np
from scipy.optimize import minimize, differential_evolution, OptimizeResult
from dataclasses import dataclass, field
from typing import Optional

from .solver import SuspensionSolver, CornerHardpoints, CornerMetrics
from .geometry import instant_center_2d


# ---------------------------------------------------------------------------
# Target specification
# ---------------------------------------------------------------------------

@dataclass
class OptimizationTargets:
    """Desired metric values with optional weights.

    Set a field to None to exclude it from the cost function entirely.
    """
    # Per-corner geometry
    camber_deg:            Optional[float] = None   # None = don't optimise
    caster_deg:            Optional[float] = 5.0
    kpi_deg:               Optional[float] = 10.0
    scrub_radius_mm:       Optional[float] = -20.0  # negative = KP outboard of CP
    mechanical_trail_mm:   Optional[float] = -17.0  # negative = stabilising caster trail
    toe_deg:               Optional[float] = None

    # Axle-level (estimated from single corner assuming symmetry)
    rc_height_mm:          Optional[float] = None
    ic_distance_mm:        Optional[float] = None

    # Weights (higher = more important in the cost function)
    weight_camber:          float = 3.0
    weight_caster:          float = 2.5
    weight_kpi:             float = 3.0
    weight_scrub:           float = 0.5
    weight_trail:           float = 0.5
    weight_toe:             float = 2.0
    weight_rc_height:       float = 2.0
    weight_ic_dist:         float = 1.5


# ---------------------------------------------------------------------------
# Optimizer
# ---------------------------------------------------------------------------

class SuspensionOptimizer:
    """
    Optimizes suspension hardpoints to match target metrics.

    *locked_joints*: set of joint names (keys of CornerHardpoints) that
    should NOT be moved during optimization.  Chassis-side pickup points
    that are not locked are the primary optimisation variables.

    Constraints applied:
    - Each free coordinate bounded to ±max_delta_mm from its initial value
    - Mild L2 regularisation discourages large moves
    """

    # Sensible default free joints — chassis-side pickups only.
    # wc and tro are NOT in this list: wheel position and tie-rod outer end
    # are setup parameters, not suspension geometry variables.
    DEFAULT_FREE = ['uaf', 'uar', 'ubj', 'laf', 'lar', 'lbj', 'tri']

    def __init__(
        self,
        targets:       OptimizationTargets,
        locked_joints: set[str] | None = None,
        max_delta_mm:  float = 35.0,
    ):
        self.targets       = targets
        self.locked_joints = locked_joints or set()
        self.max_delta_mm  = max_delta_mm

    # -----------------------------------------------------------------------
    # RC height estimation (symmetric-car, front-view geometry)
    # -----------------------------------------------------------------------

    @staticmethod
    def _estimate_rc_height(m: CornerMetrics) -> float:
        """
        Estimate roll-centre height from the left-corner IC and contact patch,
        assuming perfect bilateral symmetry.

        Geometry (front view, Y-Z plane):
          Line from IC (y_ic, z_ic) through contact patch (y_cp, 0)
          Roll centre is where this line crosses the vehicle centreline Y=0.

          Parametric: z = z_ic + t*(0 - z_ic),  y = y_ic + t*(y_cp - y_ic) = 0
          → t = -y_ic / (y_cp - y_ic)
          → RC_Z = z_ic * y_cp / (y_cp - y_ic)
        """
        ic  = m.instant_center      # [x, y, z]
        cp  = m.contact_patch       # [x, y, z];  z ≈ 0
        y_ic = float(ic[1])
        z_ic = float(ic[2])
        y_cp = float(cp[1])

        denom = y_cp - y_ic
        if abs(denom) < 1.0:
            return 0.0

        rc_z = z_ic * y_cp / denom
        return float(rc_z)   # allow negative; cost fn uses squared error

    # -----------------------------------------------------------------------
    # IC distance
    # -----------------------------------------------------------------------

    @staticmethod
    def _ic_distance(m: CornerMetrics) -> float:
        """2-D distance from contact patch to instant centre (front-view plane)."""
        ic = m.instant_center
        cp = m.contact_patch
        dy = float(ic[1]) - float(cp[1])
        dz = float(ic[2]) - float(cp[2])
        return float(np.sqrt(dy * dy + dz * dz))

    # -----------------------------------------------------------------------
    # Shared cost function builder
    # -----------------------------------------------------------------------

    def _build_cost(
        self,
        hp_dict:      dict,
        free_joints:  list[str],
        x_ref:        np.ndarray,
        is_left_side: bool,
        tire_radius:  float,
    ):
        """Return a callable cost(x) → float used by both DE and SLSQP."""
        t     = self.targets
        max_d = self.max_delta_mm

        def cost(x: np.ndarray) -> float:
            try:
                # Reconstruct CornerHardpoints from flat parameter vector
                vecs = {k: v.copy() for k, v in hp_dict.items()}
                idx = 0
                for joint in free_joints:
                    vecs[joint] = x[idx:idx + 3]
                    idx += 3
                hp_c = CornerHardpoints(
                    uaf=vecs['uaf'].tolist(), uar=vecs['uar'].tolist(),
                    ubj=vecs['ubj'].tolist(), laf=vecs['laf'].tolist(),
                    lar=vecs['lar'].tolist(), lbj=vecs['lbj'].tolist(),
                    tri=vecs['tri'].tolist(), tro=vecs['tro'].tolist(),
                    wc =vecs['wc'].tolist(),
                    tire_radius=tire_radius,
                )
                m = SuspensionSolver.solve_corner(hp_c, is_left_side=is_left_side)
                total = 0.0

                # ---- Per-corner angle / distance targets --------------------
                if t.camber_deg is not None:
                    total += t.weight_camber * (m.camber_deg - t.camber_deg) ** 2

                if t.caster_deg is not None:
                    total += t.weight_caster * (m.caster_deg - t.caster_deg) ** 2

                if t.kpi_deg is not None:
                    total += t.weight_kpi * (m.kpi_deg - t.kpi_deg) ** 2

                if t.scrub_radius_mm is not None:
                    err = (m.scrub_radius_mm - t.scrub_radius_mm) / 10.0
                    total += t.weight_scrub * err ** 2

                if t.mechanical_trail_mm is not None:
                    err = (m.mechanical_trail_mm - t.mechanical_trail_mm) / 10.0
                    total += t.weight_trail * err ** 2

                if t.toe_deg is not None:
                    total += t.weight_toe * (m.toe_deg - t.toe_deg) ** 2

                # ---- Axle-level targets ------------------------------------
                if t.rc_height_mm is not None:
                    rc_est = self._estimate_rc_height(m)
                    err = (rc_est - t.rc_height_mm) / 25.0
                    total += t.weight_rc_height * err ** 2

                if t.ic_distance_mm is not None:
                    ic_dist = self._ic_distance(m)
                    err = (ic_dist - t.ic_distance_mm) / 100.0
                    total += t.weight_ic_dist * err ** 2

                # ---- Regularisation: discourage large moves -----------------
                delta = x - x_ref
                total += 0.01 * float(np.dot(delta, delta)) / (max_d ** 2)

                return float(total)
            except Exception:
                return 1e9

        return cost

    # -----------------------------------------------------------------------
    # Main optimization entry point
    # -----------------------------------------------------------------------

    def optimize(
        self,
        hp:           CornerHardpoints,
        is_left_side: bool  = True,
        max_iter:     int   = 300,
        use_global:   bool  = True,
    ) -> tuple[CornerHardpoints, OptimizeResult, CornerMetrics]:
        """
        Run two-phase optimization:
          1. Differential Evolution  — global exploration (if use_global=True)
          2. SLSQP                   — local polishing

        Returns (optimized_hardpoints, scipy_result, final_metrics).
        """
        # Decide which joints to optimise
        free_joints = [j for j in self.DEFAULT_FREE if j not in self.locked_joints]
        if not free_joints:
            m = SuspensionSolver.solve_corner(hp, is_left_side=is_left_side)
            r = OptimizeResult(success=True, fun=0.0, nit=0, message='All joints locked')
            return hp, r, m

        hp_dict = hp.to_vecs()   # dict[str, np.ndarray]
        tire_r  = hp.tire_radius

        # Build initial parameter vector [x0, y0, z0, x1, ...]
        x0    = np.concatenate([hp_dict[j] for j in free_joints])
        x_ref = x0.copy()

        # Bounds: ±max_delta_mm around the starting position
        bounds = [(float(v) - self.max_delta_mm, float(v) + self.max_delta_mm)
                  for v in x_ref]

        cost = self._build_cost(hp_dict, free_joints, x_ref, is_left_side, tire_r)

        # ------------------------------------------------------------------
        # Phase 1: Differential Evolution (global search)
        # ------------------------------------------------------------------
        x_start  = x0.copy()
        de_result = None

        if use_global:
            # popsize × n_vars individuals; popsize=10, maxiter=120.
            # Typical evaluation count: 10 × n_vars × 120 ≈ 25 k for 21 vars.
            # At ~0.05 ms per solve → ~1.3 s total — acceptable for a user-triggered action.
            de_result = differential_evolution(
                cost,
                bounds,
                maxiter=70,         # 70 generations × popsize × n_vars evals
                popsize=7,          # 7 × n_vars individuals (~147 for 21 vars)
                tol=5e-4,
                mutation=(0.5, 1.2),
                recombination=0.7,
                seed=42,
                polish=False,   # local polishing done below with SLSQP
                workers=1,
                init='latinhypercube',
            )
            x_start = de_result.x

        # ------------------------------------------------------------------
        # Phase 2: SLSQP local refinement from DE best (or x0 if no DE)
        # ------------------------------------------------------------------
        result = minimize(
            cost,
            x_start,
            method='SLSQP',
            bounds=bounds,
            options={
                'maxiter': max_iter,
                'ftol':    1e-10,
                'disp':    False,
                'eps':     0.5,     # 0.5 mm finite-difference step for gradient
            },
        )

        # Choose the best solution found across both phases
        if de_result is not None and float(de_result.fun) < float(result.fun):
            best_x   = de_result.x
            best_fun = float(de_result.fun)
        else:
            best_x   = result.x
            best_fun = float(result.fun)

        # Reconstruct final CornerHardpoints from best_x
        vecs = {k: v.copy() for k, v in hp_dict.items()}
        idx = 0
        for joint in free_joints:
            vecs[joint] = best_x[idx:idx + 3]
            idx += 3

        opt_hp = CornerHardpoints(
            uaf=vecs['uaf'].tolist(), uar=vecs['uar'].tolist(),
            ubj=vecs['ubj'].tolist(), laf=vecs['laf'].tolist(),
            lar=vecs['lar'].tolist(), lbj=vecs['lbj'].tolist(),
            tri=vecs['tri'].tolist(), tro=vecs['tro'].tolist(),
            wc =vecs['wc'].tolist(),
            tire_radius=tire_r,
        )

        final_metrics = SuspensionSolver.solve_corner(opt_hp, is_left_side=is_left_side)

        # Patch the result object with the final cost and convergence flag
        result.fun     = best_fun
        result.success = best_fun < 1e8

        return opt_hp, result, final_metrics
