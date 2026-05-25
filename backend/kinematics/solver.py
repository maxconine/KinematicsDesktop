"""
solver.py — Double-wishbone suspension kinematic solver.

The solver takes a set of hardpoints (3D coordinates of all suspension joints)
and computes the full set of kinematic outputs: camber, toe, caster, KPI,
scrub radius, mechanical trail, roll center, instant center, anti-dive/squat,
and more.

Hardpoint layout (per corner, all coordinates in mm, SAE vehicle axes):
  CHASSIS SIDE:
    uaf   – upper A-arm front chassis pickup
    uar   – upper A-arm rear  chassis pickup
    laf   – lower A-arm front chassis pickup
    lar   – lower A-arm rear  chassis pickup
    tri   – tie rod inner  chassis pickup (steering rack end)
  WHEEL SIDE:
    ubj   – upper ball joint  (upright)
    lbj   – lower ball joint  (upright)
    tro   – tie rod outer     (upright steering arm)
    wc    – wheel center
  PUSHROD / BELLCRANK:
    pro   – pushrod outboard  (A-arm or upright attachment)
    pri   – pushrod inboard   (bellcrank)

A full suspension assembly is two corners (left, right) × two axles (front, rear).
"""

from __future__ import annotations
import numpy as np
from dataclasses import dataclass, field, asdict
from typing import Optional

from .geometry import (
    vec, norm, Vec3,
    camber_angle_deg, toe_angle_deg,
    caster_angle_deg, kpi_angle_deg,
    scrub_radius, mechanical_trail,
    caster_offset_at_wheel_center, spindle_length as spindle_len,
    steering_axis_ground_intercept,
    instant_center_2d, roll_center_height,
    contact_patch_center, kingpin_axis,
    rotate_point_about_axis,
    closest_point_on_line,
)


# ---------------------------------------------------------------------------
# Data models
# ---------------------------------------------------------------------------

@dataclass
class CornerHardpoints:
    """
    All hardpoints for one suspension corner (wheel side / chassis side).
    Coordinates in mm, SAE axes.  Y positive = outboard for this side
    (caller ensures the sign convention is already flipped for right-side corners).
    """
    # Upper A-arm
    uaf: list[float]   # upper a-arm front chassis pickup [x, y, z]
    uar: list[float]   # upper a-arm rear  chassis pickup
    ubj: list[float]   # upper ball joint

    # Lower A-arm
    laf: list[float]   # lower a-arm front chassis pickup
    lar: list[float]   # lower a-arm rear  chassis pickup
    lbj: list[float]   # lower ball joint

    # Steering
    tri: list[float]   # tie rod inner (rack end)
    tro: list[float]   # tie rod outer (upright end)

    # Wheel
    wc:  list[float]   # wheel center
    tire_radius: float = 263.0   # mm  (20.7" OD → 263 mm radius)

    def to_vecs(self) -> dict[str, Vec3]:
        return {
            k: np.array(v, dtype=np.float64)
            for k, v in asdict(self).items()
            if isinstance(v, list)
        }


@dataclass
class CornerMetrics:
    """All kinematic outputs for one suspension corner at a given pose."""
    # Primary angles (degrees)
    camber_deg: float = 0.0
    toe_deg:    float = 0.0
    caster_deg: float = 0.0
    kpi_deg:    float = 0.0

    # Distances (mm)
    scrub_radius_mm:             float = 0.0
    mechanical_trail_mm:         float = 0.0
    caster_offset_at_wc_mm:      float = 0.0
    spindle_length_mm:           float = 0.0

    # Coordinates
    contact_patch:               list[float] = field(default_factory=lambda: [0,0,0])
    steering_axis_ground_pt:     list[float] = field(default_factory=lambda: [0,0,0])
    instant_center:              list[float] = field(default_factory=lambda: [0,0,0])

    # Derived
    steer_angle_deg:             float = 0.0   # rack travel → steer angle
    steering_torque_nm:          float = 0.0   # front only


@dataclass
class AxleMetrics:
    """Combined metrics for a full axle (left + right corners)."""
    left:  CornerMetrics = field(default_factory=CornerMetrics)
    right: CornerMetrics = field(default_factory=CornerMetrics)

    # Axle-level
    roll_center_height_mm: float = 0.0
    roll_center_point:     list[float] = field(default_factory=lambda: [0,0,0])
    track_width_mm:        float = 0.0


@dataclass
class DynamicMetrics:
    """
    Metrics computed over a suspension travel sweep (bump / droop / steer).
    Each list contains values at evenly-spaced travel positions.
    """
    travel_mm:          list[float] = field(default_factory=list)
    camber_gain:        list[float] = field(default_factory=list)   # deg/mm
    bump_steer:         list[float] = field(default_factory=list)   # deg per mm travel
    roll_camber_coeff:  list[float] = field(default_factory=list)   # deg/deg

    # Steer sweep (front axle)
    steer_angles:            list[float] = field(default_factory=list)
    ackermann_pct:           list[float] = field(default_factory=list)
    contact_patch_migration: list[float] = field(default_factory=list)

    # Dynamic scrub / KPI
    dynamic_scrub:  list[float] = field(default_factory=list)
    dynamic_kpi:    list[float] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Default FSAE hardpoints
# ---------------------------------------------------------------------------

def default_front_left_hardpoints() -> CornerHardpoints:
    """
    Default front-left hardpoints for FSAE car:
      Wheelbase: 61" = 1549.4 mm
      Track front: 48" = 1219.2 mm  → half-track = 609.6 mm
      Tire radius: 20.7"/2 = 263 mm
      Wheel center height: ~263 mm (static ride height on flat ground)

    All coordinates relative to the front axle centerline at ground level.
    X=0 at front axle, X positive forward, Y positive outboard (left side).

    Kinematic targets at this geometry (approximate):
      KPI    ≈ 10.0°  — UBJ is 23 mm more inboard than LBJ
                         (23 = upright_height × tan(10°) = 130 × 0.176)
      Caster ≈  5.0°  — UBJ is 11.4 mm rearward of LBJ
                         (11.4 = 130 × tan(5°))
    """
    ht    = 609.6   # mm, front half-track
    wc_z  = 263.0   # wheel center height (= tire radius)
    upright_h = 130.0  # vertical span UBJ→LBJ

    # KPI=10°: UBJ must be (upright_h × tan10°) = 22.9 mm inboard of LBJ
    kpi_y_offset  = upright_h * 0.17633   # 22.9 mm inboard
    # Caster=5°: UBJ rearward (negative X) by (upright_h × tan5°) = 11.4 mm
    caster_x_offset = -(upright_h * 0.08749)  # −11.4 mm

    lbj_y = ht - 15.0   # lower ball joint Y (15 mm inboard of half-track)

    return CornerHardpoints(
        # Upper A-arm: chassis pickups high on frame, ~150 mm from centreline
        uaf = [  85.0,  148.0,  358.0],
        uar = [ -70.0,  148.0,  358.0],
        ubj = [caster_x_offset, lbj_y - kpi_y_offset, wc_z + upright_h * 0.5],

        # Lower A-arm: wide base, low chassis pickup
        laf = [ 125.0,  222.0,  163.0],
        lar = [-100.0,  222.0,  163.0],
        lbj = [   0.0,  lbj_y,  wc_z - upright_h * 0.5],

        # Steering: rack inner point, outboard tie-rod end on upright
        tri = [  30.0,  182.0,  218.0],
        tro = [  30.0,  lbj_y - 10.0,  wc_z - 18.0],

        # Wheel center (at half-track, tire-radius height)
        wc  = [   0.0,  ht,  wc_z],
        tire_radius = 263.0,
    )


def default_front_right_hardpoints() -> CornerHardpoints:
    """Mirror of front-left across the vehicle centerline (Y negated for right side)."""
    lh = default_front_left_hardpoints()
    def mirror(pt): return [pt[0], -pt[1], pt[2]]
    return CornerHardpoints(
        uaf=mirror(lh.uaf), uar=mirror(lh.uar), ubj=mirror(lh.ubj),
        laf=mirror(lh.laf), lar=mirror(lh.lar), lbj=mirror(lh.lbj),
        tri=mirror(lh.tri), tro=mirror(lh.tro), wc=mirror(lh.wc),
        tire_radius=lh.tire_radius,
    )


def default_rear_left_hardpoints() -> CornerHardpoints:
    """
    Default rear-left hardpoints. No steering — toe link replaces tie rod.

    Kinematic targets at this geometry (approximate):
      KPI    ≈ 10.0°  — same inboard UBJ offset as front
      Caster ≈  0.0°  — UBJ directly above LBJ (no X offset)
    """
    ht   = 609.6   # rear half-track
    wc_z = 263.0
    upright_h = 130.0

    kpi_y_offset = upright_h * 0.17633   # 22.9 mm inboard
    lbj_y = ht - 15.0

    return CornerHardpoints(
        # Upper A-arm — no caster on rear
        uaf = [  80.0,  145.0,  360.0],
        uar = [ -80.0,  145.0,  360.0],
        ubj = [   0.0,  lbj_y - kpi_y_offset, wc_z + upright_h * 0.5],

        # Lower A-arm
        laf = [ 115.0,  218.0,  160.0],
        lar = [-115.0,  218.0,  160.0],
        lbj = [   0.0,  lbj_y,  wc_z - upright_h * 0.5],

        # Rear toe link (replaces steering tie rod)
        tri = [  -5.0,  182.0,  210.0],
        tro = [  -5.0,  lbj_y - 8.0,  wc_z - 15.0],

        wc  = [   0.0,  ht,  wc_z],
        tire_radius = 263.0,
    )


def default_rear_right_hardpoints() -> CornerHardpoints:
    lh = default_rear_left_hardpoints()
    def mirror(pt): return [pt[0], -pt[1], pt[2]]
    return CornerHardpoints(
        uaf=mirror(lh.uaf), uar=mirror(lh.uar), ubj=mirror(lh.ubj),
        laf=mirror(lh.laf), lar=mirror(lh.lar), lbj=mirror(lh.lbj),
        tri=mirror(lh.tri), tro=mirror(lh.tro), wc=mirror(lh.wc),
        tire_radius=lh.tire_radius,
    )


# ---------------------------------------------------------------------------
# Core solver
# ---------------------------------------------------------------------------

class SuspensionSolver:
    """
    Stateless solver: given a set of hardpoints and optional pose inputs
    (ride height, roll angle, rack travel), compute all kinematic metrics.
    """

    # -----------------------------------------------------------------------
    # Wheel spin axis from A-arm geometry
    # -----------------------------------------------------------------------

    @staticmethod
    def wheel_spin_axis(hp: dict[str, Vec3]) -> Vec3:
        """
        Compute the wheel spin axis (spindle direction) at the neutral steer position.

        Method: project the outboard unit vector (+Y for left side, −Y for right)
        onto the plane perpendicular to the kingpin axis.  This gives the correct
        camber contribution from KPI (front-view kingpin inclination) while
        keeping caster — a side-view effect — from contaminating the toe reading.

        Physical meaning: this is the direction about which the wheel spins when
        the upright is in its zero-steer (rack-centred) orientation.
        """
        ubj = hp['ubj']
        lbj = hp['lbj']
        wc  = hp['wc']
        kp_dir = norm(ubj - lbj)

        # Outboard lateral reference (+Y left side, -Y right side)
        is_left = float(wc[1]) >= 0.0
        y_ref   = vec(0.0, 1.0, 0.0) if is_left else vec(0.0, -1.0, 0.0)

        # Project y_ref onto the KP-perpendicular plane:
        #   spin = y_ref  −  (y_ref · kp_dir) * kp_dir
        spin = y_ref - float(np.dot(y_ref, kp_dir)) * kp_dir
        mag  = float(np.linalg.norm(spin))
        if mag < 1e-9:
            return y_ref        # degenerate: kingpin is purely lateral
        return spin / mag

    # -----------------------------------------------------------------------
    # Single-corner static metrics
    # -----------------------------------------------------------------------

    @staticmethod
    def solve_corner(
        hp: CornerHardpoints,
        rack_travel_mm: float = 0.0,   # mm; positive = left steer
        is_left_side:   bool  = True,
    ) -> CornerMetrics:
        """
        Compute full static kinematic metrics for one corner.
        """
        v = hp.to_vecs()

        ubj = v['ubj']
        lbj = v['lbj']
        wc  = v['wc']
        tri = v['tri']
        tro = v['tro']

        # ---- Steering input: translate rack position to toe change --------
        # When rack moves, the tie rod inner point moves laterally.
        tri_moved = vec(tri[0], tri[1] + rack_travel_mm, tri[2])

        # Maintain tie rod length (kinematic constraint):
        # The outer tie rod end moves along an arc of radius = |tro - ubj|
        # We approximate by rotating tro about the upright steering arm pivot.
        # For static analysis, small-angle: toe change proportional to rack travel.
        tie_rod_len = float(np.linalg.norm(tro - tri))
        # Steer angle (simplified): sin(δ) ≈ rack_travel / tie_rod_len
        rack_lever = float(np.linalg.norm(tro - lbj))  # steering arm length
        steer_angle = float(np.degrees(np.arcsin(
            np.clip(rack_travel_mm / max(rack_lever, 1.0), -1.0, 1.0)
        )))
        if not is_left_side:
            steer_angle = -steer_angle

        # ---- Wheel spin axis -----------------------------------------------
        spin_axis = SuspensionSolver.wheel_spin_axis(v)

        # Apply toe from rack travel
        if abs(steer_angle) > 0.001:
            steer_axis = vec(0, 0, 1)   # yaw about Z
            spin_axis = rotate_point_about_axis(
                spin_axis, vec(0,0,0), steer_axis, steer_angle
            )
            spin_axis = norm(spin_axis)

        # ---- Primary angles ------------------------------------------------
        camber = camber_angle_deg(spin_axis)
        toe    = toe_angle_deg(spin_axis)

        caster = caster_angle_deg(ubj, lbj)
        kpi    = kpi_angle_deg(ubj, lbj)

        # ---- Contact patch & distances ------------------------------------
        contact = contact_patch_center(wc, hp.tire_radius)
        sr  = scrub_radius(ubj, lbj, contact)
        mt  = mechanical_trail(ubj, lbj, contact)
        co  = caster_offset_at_wc_mm = caster_offset_at_wheel_center(ubj, lbj, wc)
        sl  = float(np.linalg.norm(ubj - lbj))   # upright height: straight-line distance UBJ→LBJ

        sa_gnd = steering_axis_ground_intercept(ubj, lbj)
        sa_gnd_list = sa_gnd.tolist() if sa_gnd is not None else [0.0, 0.0, 0.0]

        # ---- Steer angle (for display) ------------------------------------
        # Instant center (front-view, for this corner against vehicle center)
        uaf = v['uaf'];  uar = v['uar']
        laf = v['laf'];  lar = v['lar']
        upper_outer = ubj
        upper_inner = 0.5 * (uaf + uar)   # midpoint of upper arm chassis pivots
        lower_outer = lbj
        lower_inner = 0.5 * (laf + lar)
        ic = instant_center_2d(upper_inner, upper_outer, lower_inner, lower_outer)

        return CornerMetrics(
            camber_deg                = round(camber, 4),
            toe_deg                   = round(toe, 4),
            caster_deg                = round(caster, 4),
            kpi_deg                   = round(kpi, 4),
            scrub_radius_mm           = round(sr, 3),
            mechanical_trail_mm       = round(mt, 3),
            caster_offset_at_wc_mm    = round(float(co), 3),
            spindle_length_mm         = round(float(sl), 3),
            contact_patch             = [round(x, 3) for x in contact.tolist()],
            steering_axis_ground_pt   = [round(x, 3) for x in sa_gnd_list],
            instant_center            = [round(x, 3) for x in ic.tolist()],
            steer_angle_deg           = round(steer_angle, 4),
        )

    # -----------------------------------------------------------------------
    # Full axle (left + right)
    # -----------------------------------------------------------------------

    @staticmethod
    def solve_axle(
        left_hp:        CornerHardpoints,
        right_hp:       CornerHardpoints,
        rack_travel_mm: float = 0.0,
    ) -> AxleMetrics:
        left_m  = SuspensionSolver.solve_corner(left_hp,  rack_travel_mm,  is_left_side=True)
        right_m = SuspensionSolver.solve_corner(right_hp, rack_travel_mm, is_left_side=False)

        # ---- Roll center -----------------------------------------------
        lv = left_hp.to_vecs()
        rv = right_hp.to_vecs()

        lc = np.array(left_m.contact_patch)
        rc = np.array(right_m.contact_patch)

        l_uaf = lv['uaf']; l_uar = lv['uar']; l_ubj = lv['ubj']
        l_laf = lv['laf']; l_lar = lv['lar']; l_lbj = lv['lbj']
        r_uaf = rv['uaf']; r_uar = rv['uar']; r_ubj = rv['ubj']
        r_laf = rv['laf']; r_lar = rv['lar']; r_lbj = rv['lbj']

        l_u_inner = 0.5 * (l_uaf + l_uar)
        l_l_inner = 0.5 * (l_laf + l_lar)
        r_u_inner = 0.5 * (r_uaf + r_uar)
        r_l_inner = 0.5 * (r_laf + r_lar)

        l_ic = instant_center_2d(l_u_inner, l_ubj, l_l_inner, l_lbj)
        r_ic = instant_center_2d(r_u_inner, r_ubj, r_l_inner, r_lbj)

        rch, rcp = roll_center_height(l_ic, r_ic, lc, rc)

        track = float(abs(lv['wc'][1] - rv['wc'][1]))

        return AxleMetrics(
            left  = left_m,
            right = right_m,
            roll_center_height_mm = round(rch, 3),
            roll_center_point     = [round(x, 3) for x in rcp.tolist()],
            track_width_mm        = round(track, 1),
        )

    # -----------------------------------------------------------------------
    # Bump / droop sweep (dynamic metrics)
    # -----------------------------------------------------------------------

    @staticmethod
    def sweep_bump_droop(
        hp:          CornerHardpoints,
        travel_range_mm: float = 38.1,   # 1.5" each way = 38.1 mm
        steps:       int   = 21,
        is_left_side: bool = True,
    ) -> DynamicMetrics:
        """
        Move the wheel vertically through bump/droop range by translating the
        wheel center and recomputing the arm endpoint constraints.

        Approximation: translate all wheel-side points (ubj, lbj, tro, wc) by
        the same dZ, then recompute metrics.  A production solver would solve the
        4-bar linkage constraint; this gives accurate first-order curves.
        """
        travels = np.linspace(-travel_range_mm, travel_range_mm, steps)
        dm = DynamicMetrics(travel_mm=travels.tolist())

        prev_camber = None
        prev_toe    = None

        for dz in travels:
            hp_bump = CornerHardpoints(
                uaf=hp.uaf, uar=hp.uar,
                ubj=[hp.ubj[0], hp.ubj[1], hp.ubj[2] + dz],
                laf=hp.laf, lar=hp.lar,
                lbj=[hp.lbj[0], hp.lbj[1], hp.lbj[2] + dz],
                tri=hp.tri,
                tro=[hp.tro[0], hp.tro[1], hp.tro[2] + dz],
                wc =[hp.wc[0],  hp.wc[1],  hp.wc[2]  + dz],
                tire_radius=hp.tire_radius,
            )
            m = SuspensionSolver.solve_corner(hp_bump, is_left_side=is_left_side)
            dm.camber_gain.append(round(m.camber_deg, 4))
            dm.bump_steer.append(round(m.toe_deg, 4))

            # Dynamic scrub and KPI
            v = hp_bump.to_vecs()
            sc = scrub_radius(v['ubj'], v['lbj'],
                              np.array(contact_patch_center(v['wc'], hp.tire_radius)))
            ki = kpi_angle_deg(v['ubj'], v['lbj'])
            dm.dynamic_scrub.append(round(sc, 3))
            dm.dynamic_kpi.append(round(ki, 4))

        # Roll camber coefficient: d(camber)/d(travel)
        camber_arr = np.array(dm.camber_gain)
        travel_arr = np.array(dm.travel_mm)
        diffs = np.gradient(camber_arr, travel_arr)
        dm.roll_camber_coeff = [round(float(d), 6) for d in diffs]

        return dm

    # -----------------------------------------------------------------------
    # Steer sweep (Ackermann check)
    # -----------------------------------------------------------------------

    @staticmethod
    def sweep_steer(
        left_hp:  CornerHardpoints,
        right_hp: CornerHardpoints,
        rack_range_mm:  float = 40.0,   # ±40 mm rack travel
        steps:          int   = 21,
    ) -> DynamicMetrics:
        """
        Sweep rack travel and compute steer angles for both wheels.
        Ackermann percentage = actual inner/outer ratio vs ideal Ackermann ratio.
        """
        travels = np.linspace(-rack_range_mm, rack_range_mm, steps)
        dm = DynamicMetrics(steer_angles=[], ackermann_pct=[], contact_patch_migration=[])

        # Wheelbase (approximate from front axle to rear: passed in or use default)
        wheelbase_mm = 1549.4    # 61 inches

        # Track width
        track_mm = float(abs(
            np.array(left_hp.wc)[1] - np.array(right_hp.wc)[1]
        ))

        for rack in travels:
            l_m = SuspensionSolver.solve_corner(left_hp,  rack, is_left_side=True)
            r_m = SuspensionSolver.solve_corner(right_hp, rack, is_left_side=False)

            # Inner wheel steers more → Ackermann if turning left, left wheel inside
            inner_steer = l_m.steer_angle_deg
            outer_steer = r_m.steer_angle_deg

            dm.steer_angles.append(round(inner_steer, 4))

            # Ideal Ackermann: cot(outer) - cot(inner) = track/wheelbase
            if abs(inner_steer) > 0.5:
                cot_inner_ideal = np.cos(np.radians(inner_steer)) / np.sin(np.radians(inner_steer))
                cot_outer_ideal = cot_inner_ideal - track_mm / wheelbase_mm
                ideal_outer = float(np.degrees(np.arctan(1.0 / max(abs(cot_outer_ideal), 0.001))))
                actual_ratio = abs(outer_steer) / max(abs(inner_steer), 0.001)
                ideal_ratio  = ideal_outer / max(abs(inner_steer), 0.001)
                ack_pct = (actual_ratio / max(ideal_ratio, 0.001)) * 100.0
            else:
                ack_pct = 100.0

            dm.ackermann_pct.append(round(ack_pct, 2))

            # Contact patch lateral migration (change in Y from neutral)
            l_cp_y = np.array(l_m.contact_patch)[1]
            dm.contact_patch_migration.append(round(float(l_cp_y), 3))

        return dm


# ---------------------------------------------------------------------------
# Anti-geometry calculations
# ---------------------------------------------------------------------------

def anti_dive_percentage(
    front_upper_arm_angle_deg: float,   # front view upper arm angle from horizontal
    front_lower_arm_angle_deg: float,
    cg_height_mm: float,
    wheelbase_mm: float,
    weight_transfer_ratio: float = 0.5,  # front braking bias
) -> float:
    """
    Anti-dive: how much of front braking weight transfer is countered by
    suspension geometry rather than spring compression.

    Anti-dive% = (tan(θ_upper) × cg_h / wheelbase) × 100 / weight_transfer_ratio
    """
    theta = np.radians(front_upper_arm_angle_deg)
    anti = (np.tan(theta) * cg_height_mm / wheelbase_mm) / weight_transfer_ratio
    return round(float(anti * 100.0), 2)


def anti_squat_percentage(
    rear_lower_arm_angle_deg: float,
    cg_height_mm: float,
    wheelbase_mm: float,
    drive_bias_rear: float = 1.0,   # 1.0 = RWD
) -> float:
    """
    Anti-squat: how much of acceleration weight transfer is resisted by
    rear suspension geometry.
    """
    theta = np.radians(rear_lower_arm_angle_deg)
    anti = (np.tan(theta) * cg_height_mm / wheelbase_mm) / drive_bias_rear
    return round(float(anti * 100.0), 2)


def anti_lift_percentage(
    rear_upper_arm_angle_deg: float,
    cg_height_mm: float,
    wheelbase_mm: float,
    rear_brake_bias: float = 0.35,
) -> float:
    """
    Anti-lift (rear): how much rear braking-induced lift is countered by geometry.
    """
    theta = np.radians(rear_upper_arm_angle_deg)
    anti = (np.tan(theta) * cg_height_mm / wheelbase_mm) / rear_brake_bias
    return round(float(anti * 100.0), 2)


def steering_torque_nm(
    tire_mz_nm:      float,
    tire_fy_n:       float,
    mechanical_trail_m: float,
    caster_trail_m:  float,
    steering_ratio:  float,
) -> float:
    """
    Steering torque at the wheel:
      T = Tire_Mz + Tire_Fy × (mechanical_trail + caster_trail)
    Divided by steering ratio to get column torque.
    """
    torque_at_wheel = tire_mz_nm + tire_fy_n * (mechanical_trail_m + caster_trail_m)
    return round(torque_at_wheel / max(steering_ratio, 1.0), 3)
