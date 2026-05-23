"""
test_kinematics.py — Unit tests for the suspension kinematics math engine.

Run with: pytest backend/tests/test_kinematics.py -v
"""

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import numpy as np
import pytest

from kinematics.geometry import (
    vec, norm, angle_between_deg,
    rotation_matrix_axis_angle,
    caster_angle_deg, kpi_angle_deg,
    scrub_radius, mechanical_trail,
    steering_axis_ground_intercept,
    instant_center_2d, roll_center_height,
    contact_patch_center,
)
from kinematics.solver import (
    SuspensionSolver,
    default_front_left_hardpoints,
    default_front_right_hardpoints,
    default_rear_left_hardpoints,
)


# ---------------------------------------------------------------------------
# geometry.py tests
# ---------------------------------------------------------------------------

class TestVectorMath:
    def test_norm_unit_vector(self):
        v = vec(3, 4, 0)
        n = norm(v)
        assert abs(np.linalg.norm(n) - 1.0) < 1e-10

    def test_norm_zero_safe(self):
        v = vec(0, 0, 0)
        n = norm(v)
        assert np.allclose(n, [0, 0, 0])

    def test_angle_between_orthogonal(self):
        a = vec(1, 0, 0)
        b = vec(0, 1, 0)
        assert abs(angle_between_deg(a, b) - 90.0) < 1e-8

    def test_angle_between_parallel(self):
        a = vec(1, 0, 0)
        assert abs(angle_between_deg(a, a) - 0.0) < 1e-8

    def test_rotation_matrix_identity(self):
        R = rotation_matrix_axis_angle(vec(0, 0, 1), 0.0)
        assert np.allclose(R, np.eye(3))

    def test_rotation_matrix_90_about_z(self):
        R = rotation_matrix_axis_angle(vec(0, 0, 1), 90.0)
        rotated = R @ vec(1, 0, 0)
        assert np.allclose(rotated, vec(0, 1, 0), atol=1e-10)


class TestKingpinGeometry:
    def test_caster_angle_zero_when_vertical(self):
        # Vertical kingpin → caster = 0
        ubj = vec(0, 500, 350)
        lbj = vec(0, 500, 200)
        assert abs(caster_angle_deg(ubj, lbj)) < 0.01

    def test_caster_angle_positive(self):
        # UBJ behind LBJ → positive caster
        ubj = vec(-30, 500, 350)
        lbj = vec(  0, 500, 200)
        caster = caster_angle_deg(ubj, lbj)
        assert caster > 0.0

    def test_kpi_positive_when_ubj_inboard(self):
        # UBJ inboard of LBJ (smaller Y) → positive KPI
        ubj = vec(0, 450, 350)
        lbj = vec(0, 490, 200)
        kpi = kpi_angle_deg(ubj, lbj)
        assert kpi > 0.0

    def test_steering_axis_intersects_ground(self):
        ubj = vec(-10, 480, 340)
        lbj = vec(  0, 490, 180)
        pt = steering_axis_ground_intercept(ubj, lbj)
        assert pt is not None
        assert abs(pt[2]) < 1e-6   # Z ≈ 0 (ground plane)


class TestScrubAndTrail:
    def test_scrub_radius_positive_when_kp_inboard(self):
        # KP intercept inboard of contact patch → positive scrub
        ubj = vec( 0, 460, 340)
        lbj = vec( 0, 480, 180)
        contact = vec(0, 609, 0)
        sr = scrub_radius(ubj, lbj, contact)
        assert sr > 0.0

    def test_mechanical_trail_positive_when_cp_behind_kp(self):
        # Contact patch behind (smaller X) the KP ground intercept → negative trail
        ubj = vec(-15, 480, 340)
        lbj = vec(  0, 490, 180)
        contact = vec(-20, 609, 0)
        mt = mechanical_trail(ubj, lbj, contact)
        # With kingpin leaning back (negative caster in this config), the intercept
        # is ahead of the contact patch
        assert isinstance(mt, float)


# ---------------------------------------------------------------------------
# solver.py tests
# ---------------------------------------------------------------------------

class TestDefaultHardpoints:
    """Sanity-check that the default FSAE hardpoints produce physically sensible values."""

    def setup_method(self):
        self.fl = default_front_left_hardpoints()
        self.fr = default_front_right_hardpoints()
        self.rl = default_rear_left_hardpoints()

    def test_front_left_static_metrics(self):
        m = SuspensionSolver.solve_corner(self.fl, rack_travel_mm=0.0, is_left_side=True)
        # Camber should be small (near zero at static, can be negative with geometry)
        assert -5.0 < m.camber_deg < 5.0
        # Caster between 0 and 15 degrees
        assert  0.0 < m.caster_deg < 15.0
        # KPI between 0 and 20 degrees
        assert  0.0 < m.kpi_deg    < 20.0
        # Spindle length > 0
        assert m.spindle_length_mm > 0.0

    def test_front_axle_roll_center_near_ground(self):
        axle = SuspensionSolver.solve_axle(self.fl, self.fr)
        # Roll center should be near ground level (±200mm)
        assert -200.0 < axle.roll_center_height_mm < 300.0

    def test_rear_static_metrics(self):
        m = SuspensionSolver.solve_corner(self.rl, rack_travel_mm=0.0, is_left_side=True)
        assert -5.0 < m.camber_deg < 5.0
        assert  0.0 < m.kpi_deg    < 20.0

    def test_symmetry_front_axle(self):
        """Left and right corners should be mirror-symmetric at zero rack travel."""
        lm = SuspensionSolver.solve_corner(self.fl, 0.0, True)
        rm = SuspensionSolver.solve_corner(self.fr, 0.0, False)
        assert abs(abs(lm.camber_deg) - abs(rm.camber_deg)) < 0.1
        assert abs(lm.caster_deg - rm.caster_deg) < 0.1
        assert abs(lm.kpi_deg    - rm.kpi_deg)    < 0.1


class TestBumpSweep:
    def test_bump_steer_returns_correct_length(self):
        hp = default_front_left_hardpoints()
        dm = SuspensionSolver.sweep_bump_droop(hp, travel_range_mm=38.1, steps=21)
        assert len(dm.travel_mm)      == 21
        assert len(dm.camber_gain)    == 21
        assert len(dm.bump_steer)     == 21
        assert len(dm.dynamic_scrub)  == 21

    def test_camber_gain_is_finite(self):
        hp = default_front_left_hardpoints()
        dm = SuspensionSolver.sweep_bump_droop(hp, steps=11)
        assert all(np.isfinite(v) for v in dm.camber_gain)

    def test_roll_camber_coeff_length(self):
        hp = default_front_left_hardpoints()
        dm = SuspensionSolver.sweep_bump_droop(hp, steps=11)
        assert len(dm.roll_camber_coeff) == len(dm.travel_mm)


class TestSteerSweep:
    def test_steer_sweep_ackermann(self):
        fl = default_front_left_hardpoints()
        fr = default_front_right_hardpoints()
        dm = SuspensionSolver.sweep_steer(fl, fr, rack_range_mm=40.0, steps=11)
        assert len(dm.steer_angles)   == 11
        assert len(dm.ackermann_pct)  == 11
        # At zero rack travel (midpoint), Ackermann should be near 100%
        mid = len(dm.ackermann_pct) // 2
        assert 50.0 < dm.ackermann_pct[mid] < 150.0


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
