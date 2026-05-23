"""
geometry.py — Core 3D vector and coordinate frame utilities for suspension kinematics.

All coordinates use the SAE vehicle axis convention:
  X  →  forward (positive toward front of vehicle)
  Y  →  left    (positive toward driver-left / outboard on left side)
  Z  →  up      (positive upward)

Angles are in DEGREES throughout the public API; converted to radians internally.

Sign conventions follow SAE J670:
  Camber:  negative = top of wheel leans inboard (standard race setup)
  Caster:  positive = top of kingpin leans rearward
  Toe:     positive = toe-in (fronts of tires pointing toward each other)
  KPI:     positive = top of kingpin leans inboard
"""

from __future__ import annotations
import numpy as np
from numpy.typing import NDArray


Vec3 = NDArray[np.float64]   # shape (3,)
Mat3 = NDArray[np.float64]   # shape (3,3)


# ---------------------------------------------------------------------------
# Basic vector algebra
# ---------------------------------------------------------------------------

def vec(x: float, y: float, z: float) -> Vec3:
    """Create a 3-element float64 array."""
    return np.array([x, y, z], dtype=np.float64)


def norm(v: Vec3) -> Vec3:
    """Return unit vector, safe against zero-length input."""
    mag = np.linalg.norm(v)
    if mag < 1e-12:
        return v.copy()
    return v / mag


def angle_between_deg(a: Vec3, b: Vec3) -> float:
    """Angle between two vectors in degrees (0–180)."""
    cos_theta = np.clip(np.dot(norm(a), norm(b)), -1.0, 1.0)
    return float(np.degrees(np.arccos(cos_theta)))


def signed_angle_about_axis_deg(a: Vec3, b: Vec3, axis: Vec3) -> float:
    """
    Signed angle from vector *a* to vector *b* about *axis*, right-hand rule.
    Returns degrees in range [-180, 180].
    """
    n = norm(axis)
    a_perp = a - np.dot(a, n) * n
    b_perp = b - np.dot(b, n) * n
    cross = np.cross(a_perp, b_perp)
    sin_theta = np.dot(cross, n)
    cos_theta = np.dot(a_perp, b_perp)
    return float(np.degrees(np.arctan2(sin_theta, cos_theta)))


def rotation_matrix_axis_angle(axis: Vec3, angle_deg: float) -> Mat3:
    """Rodrigues rotation matrix: rotate *angle_deg* degrees about *axis*."""
    a = np.radians(angle_deg)
    k = norm(axis)
    kx, ky, kz = k
    c, s = np.cos(a), np.sin(a)
    t = 1.0 - c
    return np.array([
        [t*kx*kx + c,    t*kx*ky - s*kz, t*kx*kz + s*ky],
        [t*kx*ky + s*kz, t*ky*ky + c,    t*ky*kz - s*kx],
        [t*kx*kz - s*ky, t*ky*kz + s*kx, t*kz*kz + c   ],
    ], dtype=np.float64)


def rotate_point_about_axis(point: Vec3, origin: Vec3, axis: Vec3, angle_deg: float) -> Vec3:
    """Rotate *point* about a line defined by *origin* and *axis* direction."""
    R = rotation_matrix_axis_angle(axis, angle_deg)
    return origin + R @ (point - origin)


# ---------------------------------------------------------------------------
# Plane and line intersections
# ---------------------------------------------------------------------------

def line_plane_intersect(
    line_pt: Vec3,
    line_dir: Vec3,
    plane_pt: Vec3,
    plane_normal: Vec3,
) -> Vec3 | None:
    """
    Find intersection of a line with a plane.
    Returns None if line is parallel to the plane.
    """
    denom = np.dot(line_dir, plane_normal)
    if abs(denom) < 1e-12:
        return None
    t = np.dot(plane_pt - line_pt, plane_normal) / denom
    return line_pt + t * line_dir


def closest_point_on_line(point: Vec3, line_pt: Vec3, line_dir: Vec3) -> Vec3:
    """Project *point* onto an infinite line."""
    d = norm(line_dir)
    return line_pt + np.dot(point - line_pt, d) * d


def line_line_closest_midpoint(
    p1: Vec3, d1: Vec3, p2: Vec3, d2: Vec3
) -> Vec3:
    """
    Midpoint of the shortest segment between two skew lines.
    Used for roll-center / instant-center calculations.
    """
    n = np.cross(d1, d2)
    if np.linalg.norm(n) < 1e-12:
        # Lines are parallel – return midpoint of closest approach
        return closest_point_on_line(p2, p1, d1)
    n2 = np.cross(d2, n)
    t = np.dot(p2 - p1, n2) / np.dot(d1, n2)
    closest_1 = p1 + t * d1
    n1 = np.cross(d1, n)
    s = np.dot(p1 - p2, n1) / np.dot(d2, n1)
    closest_2 = p2 + s * d2
    return 0.5 * (closest_1 + closest_2)


# ---------------------------------------------------------------------------
# Suspension-specific helpers
# ---------------------------------------------------------------------------

def kingpin_axis(upper_ball_joint: Vec3, lower_ball_joint: Vec3) -> Vec3:
    """Unit vector along the kingpin / steering axis (upward direction)."""
    return norm(upper_ball_joint - lower_ball_joint)


def wheel_center_from_hardpoints(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
    spindle_length: float,
) -> Vec3:
    """
    Estimate wheel center by projecting outward from the kingpin midpoint
    by *spindle_length* along the lateral axis (perpendicular to kingpin in XZ plane).
    This is an approximation; the actual upright geometry determines the spindle direction.
    """
    kp_mid = 0.5 * (upper_ball_joint + lower_ball_joint)
    kp_axis = kingpin_axis(upper_ball_joint, lower_ball_joint)
    # Lateral direction: cross of kingpin axis and forward X axis, projected laterally
    lateral = norm(np.cross(kp_axis, vec(1, 0, 0)))
    return kp_mid + spindle_length * lateral


def contact_patch_center(wheel_center: Vec3, tire_radius: float) -> Vec3:
    """Tire contact patch center: drop from wheel center to ground (Z=0)."""
    return vec(wheel_center[0], wheel_center[1], 0.0)


def steering_axis_ground_intercept(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
) -> Vec3 | None:
    """
    Project the kingpin axis to the ground plane (Z=0).
    Returns the 3D point [x, y, 0] where the steering axis pierces the ground.
    """
    kp_dir = norm(upper_ball_joint - lower_ball_joint)
    return line_plane_intersect(
        lower_ball_joint, kp_dir,
        vec(0, 0, 0), vec(0, 0, 1),
    )


def scrub_radius(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
    contact_patch: Vec3,
) -> float:
    """
    SAE J670 / ISO 8855 Scrub Radius:
    Lateral (Y) distance from the kingpin axis ground intercept to the tire
    contact patch center, measured in the wheel's lateral plane.

    Positive scrub = kingpin intercept is inboard of contact patch (normal).
    """
    sa_ground = steering_axis_ground_intercept(upper_ball_joint, lower_ball_joint)
    if sa_ground is None:
        return 0.0
    # Project both points onto the lateral axis (Y direction at the ground)
    return float(contact_patch[1] - sa_ground[1])


def mechanical_trail(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
    contact_patch: Vec3,
) -> float:
    """
    Mechanical (pneumatic) trail: longitudinal distance from the steering axis
    ground intercept to the contact patch center.

    Positive trail = contact patch is behind the steering axis intercept (stabilising).
    """
    sa_ground = steering_axis_ground_intercept(upper_ball_joint, lower_ball_joint)
    if sa_ground is None:
        return 0.0
    return float(contact_patch[0] - sa_ground[0])


def caster_angle_deg(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
) -> float:
    """
    Caster angle: angle of the kingpin axis projected into the XZ (side-view) plane
    relative to the vertical Z axis.

    Positive caster = upper ball joint is behind lower ball joint (conventional).
    """
    kp = norm(upper_ball_joint - lower_ball_joint)
    # Project onto XZ plane
    kp_xz = norm(vec(kp[0], 0, kp[2]))
    z_axis = vec(0, 0, 1)
    angle = angle_between_deg(kp_xz, z_axis)
    # Sign: positive if upper BJ has smaller X (further back) than lower BJ
    sign = 1.0 if upper_ball_joint[0] < lower_ball_joint[0] else -1.0
    return sign * angle


def kpi_angle_deg(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
) -> float:
    """
    Kingpin Inclination (KPI): angle of the kingpin axis projected into the
    YZ (front-view) plane relative to the vertical Z axis.

    Positive KPI = upper ball joint is inboard of lower ball joint (conventional).
    For the LEFT wheel, positive Y is outboard. For the RIGHT wheel, positive Y
    is inboard — callers must pass the correct sign convention for the side being
    computed.
    """
    kp = norm(upper_ball_joint - lower_ball_joint)
    kp_yz = norm(vec(0, kp[1], kp[2]))
    z_axis = vec(0, 0, 1)
    angle = angle_between_deg(kp_yz, z_axis)
    # Sign: positive when UBJ is inboard (smaller |Y|) of LBJ — outboard wheel
    sign = 1.0 if abs(upper_ball_joint[1]) < abs(lower_ball_joint[1]) else -1.0
    return sign * angle


def camber_angle_deg(wheel_spin_axis: Vec3) -> float:
    """
    Camber angle: signed angle between the wheel spin axis and the lateral horizontal.

    SAE convention (ISO 8855):
      Positive camber  = top of wheel leans OUTBOARD (away from car)
      Negative camber  = top of wheel leans INBOARD  (toward car)

    *wheel_spin_axis* points outboard along the wheel's rotation axis.
    The camber is measured in the YZ (frontal) plane.
    For the left wheel outboard is +Y:
      spin_axis tilts UP   (positive Z) → positive camber  (top leans outboard)
      spin_axis tilts DOWN (negative Z) → negative camber  (top leans inboard)
    """
    spin = norm(wheel_spin_axis)
    # Project onto frontal (YZ) plane
    spin_yz = norm(vec(0.0, spin[1], spin[2]))
    # Lateral direction (pure Y)
    lateral = vec(0.0, 1.0, 0.0) if spin[1] >= 0 else vec(0.0, -1.0, 0.0)
    angle = angle_between_deg(spin_yz, lateral)
    # Sign: Z > 0 → top tilts outboard → positive camber
    sign = 1.0 if spin[2] > 0 else -1.0
    return sign * angle


def toe_angle_deg(wheel_spin_axis: Vec3) -> float:
    """
    Toe angle from the wheel spin axis.

    The wheel's rolling direction is perpendicular to the spin axis in the
    ground plane: forward = cross(spin_axis, Z_up).

    SAE: Positive toe = toe-in (fronts of tires point toward each other).
    """
    spin   = norm(wheel_spin_axis)
    z_up   = vec(0, 0, 1)
    # Rolling direction = spin × Z_up  (right-hand rule gives forward for +Y spin)
    forward = norm(np.cross(spin, z_up))
    if np.linalg.norm(forward) < 1e-9:
        return 0.0   # degenerate: spin axis is vertical
    vehicle_forward = vec(1, 0, 0)
    toe = signed_angle_about_axis_deg(vehicle_forward, forward, z_up)
    return -toe   # flip sign: positive = toe-in (SAE)


def caster_offset_at_wheel_center(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
    wheel_center: Vec3,
) -> float:
    """
    Caster offset at wheel center: longitudinal distance from the kingpin axis
    (extended) to the wheel center, measured in the side-view (XZ) plane.
    """
    kp_dir = norm(upper_ball_joint - lower_ball_joint)
    pt_on_axis = closest_point_on_line(wheel_center, lower_ball_joint, kp_dir)
    return float(wheel_center[0] - pt_on_axis[0])


def spindle_length(
    upper_ball_joint: Vec3,
    lower_ball_joint: Vec3,
    wheel_center: Vec3,
) -> float:
    """
    Spindle length (KPI offset at wheel center): lateral distance from the
    kingpin axis to the wheel center.
    """
    kp_dir = norm(upper_ball_joint - lower_ball_joint)
    pt_on_axis = closest_point_on_line(wheel_center, lower_ball_joint, kp_dir)
    return float(np.linalg.norm(wheel_center - pt_on_axis))


def instant_center_2d(
    inner_upper: Vec3,
    outer_upper: Vec3,
    inner_lower: Vec3,
    outer_lower: Vec3,
) -> Vec3:
    """
    Compute the front-view instant center (IC) of the suspension for one side.
    The IC is the intersection of the upper and lower A-arm lines extended in
    the front-view (YZ) plane.

    Returns a 3D point [0, y, z] in the front-view plane.
    """
    # Project upper arm inner → outer onto YZ plane
    upper_dir = norm(vec(0, outer_upper[1] - inner_upper[1], outer_upper[2] - inner_upper[2]))
    lower_dir = norm(vec(0, outer_lower[1] - inner_lower[1], outer_lower[2] - inner_lower[2]))

    # 2D intersection in YZ
    # p1 + t*d1 = p2 + s*d2  →  solve for t
    p1 = vec(0, inner_upper[1], inner_upper[2])
    p2 = vec(0, inner_lower[1], inner_lower[2])

    # Using 2D cross product to find parameter t
    d1y, d1z = upper_dir[1], upper_dir[2]
    d2y, d2z = lower_dir[1], lower_dir[2]
    dp = p2 - p1
    denom = d1y * d2z - d1z * d2y
    if abs(denom) < 1e-9:
        # Parallel arms → IC at infinity
        return vec(0, 1e6, p1[2])
    t = (dp[1] * d2z - dp[2] * d2y) / denom
    ic = p1 + t * upper_dir
    return vec(0.0, float(ic[1]), float(ic[2]))


def roll_center_height(
    left_ic: Vec3,
    right_ic: Vec3,
    left_contact: Vec3,
    right_contact: Vec3,
) -> tuple[float, Vec3]:
    """
    Roll center height via the geometric method:
      1. Draw a line from the left IC through the left contact patch.
      2. Draw a line from the right IC through the right contact patch.
      3. Their intersection is the roll center.

    Returns (height_mm, roll_center_3d_point).
    """
    # Lines in the YZ plane (front view)
    # Left: from left_contact to left_ic
    d_left  = norm(vec(0, left_ic[1]  - left_contact[1],  left_ic[2]  - left_contact[2]))
    d_right = norm(vec(0, right_ic[1] - right_contact[1], right_ic[2] - right_contact[2]))

    p_left  = vec(0, left_contact[1],  left_contact[2])
    p_right = vec(0, right_contact[1], right_contact[2])

    # 2D intersection
    d1y, d1z = d_left[1],  d_left[2]
    d2y, d2z = d_right[1], d_right[2]
    dp = p_right - p_left
    denom = d1y * d2z - d1z * d2y
    if abs(denom) < 1e-9:
        rc_z = 0.0
        rc_y = 0.0
    else:
        t = (dp[1] * d2z - dp[2] * d2y) / denom
        rc = p_left + t * d_left
        rc_y, rc_z = float(rc[1]), float(rc[2])

    roll_center = vec(0.0, rc_y, rc_z)
    return rc_z, roll_center
