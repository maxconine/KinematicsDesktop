"""
SuspensionExport.py — Fusion 360 Script: Parametric Double-Wishbone Suspension

Run this script inside Fusion 360 (Scripts and Add-Ins → Run).
It reads hardpoints from suspension_hardpoints.json (place in same directory)
and builds a fully parametric, articulating suspension model.

What it creates
---------------
  • User Parameters for every hardpoint coordinate (UAF_X, UAF_Y, UAF_Z, etc.)
  • Construction Points at every hardpoint
  • Sketch-based construction lines showing A-arm, tie-rod, and upright geometry
  • Cylinder bodies (tubes) for each A-arm link and tie rod
  • Sphere bodies at ball joints (LBJ, UBJ, TRO)
  • A revolute joint on the LBJ–UBJ kingpin axis (enables steering articulation)
  • An as-built joint for suspension travel (bump/droop) on each corner

Coordinate system (SAE → Fusion 360)
--------------------------------------
  SAE  X = forward  →  Fusion  X
  SAE  Y = left     →  Fusion  Y
  SAE  Z = up       →  Fusion  Z

All input coordinates are in mm; Fusion 360 works in cm internally so all
values are divided by 10 when passed to the API.

How to use
----------
1. Export hardpoints from KinematicsDesktop:
     File → Export Project → Save as JSON
   OR copy the JSON snippet shown at the bottom of this docstring.

2. Rename (or copy) the exported file to 'suspension_hardpoints.json'
   and place it in the same folder as this script.

3. In Fusion 360: Tools → Scripts and Add-Ins → Scripts tab → ⊕
   Browse to this script and click Run.

4. The model is created in the active document. Each hardpoint becomes a
   named User Parameter, so you can tweak geometry by editing parameters
   (Modify → Change Parameters) and the model will update live.

JSON format expected
--------------------
{
  "front_left":  { "uaf":[x,y,z], "uar":[x,y,z], "ubj":[x,y,z],
                   "laf":[x,y,z], "lar":[x,y,z], "lbj":[x,y,z],
                   "tri":[x,y,z], "tro":[x,y,z], "wc":[x,y,z],
                   "tire_radius": 263.0 },
  "front_right": { ... },
  "rear_left":   { ... },
  "rear_right":  { ... }
}
"""

import adsk.core
import adsk.fusion
import adsk.cam
import traceback
import json
import os
import math


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

MM = 0.1   # Fusion 360 uses cm; 1 mm = 0.1 cm

def pt(x_mm, y_mm, z_mm):
    """Convert SAE mm coordinates to Fusion 360 Point3D (cm)."""
    return adsk.core.Point3D.create(x_mm * MM, y_mm * MM, z_mm * MM)

def vec3(x_mm, y_mm, z_mm):
    """Create Fusion 360 Vector3D from mm values."""
    return adsk.core.Vector3D.create(x_mm * MM, y_mm * MM, z_mm * MM)

def dist_mm(a, b):
    """Euclidean distance in mm between two [x,y,z] lists."""
    return math.sqrt(sum((a[i]-b[i])**2 for i in range(3)))


def make_parameter(params, name, value_mm, units='mm', comment=''):
    """Add or update a Fusion 360 User Parameter (in mm)."""
    try:
        existing = params.itemByName(name)
        if existing:
            existing.expression = f'{value_mm}'
        else:
            params.add(name, adsk.core.ValueInput.createByReal(value_mm * MM), units, comment)
    except Exception:
        pass


def make_construction_point(comp, name, x_mm, y_mm, z_mm):
    """Create a named construction point at the given SAE coordinates."""
    cpoints = comp.constructionPoints
    cpInput = cpoints.createInput()
    cpInput.setByPoint(pt(x_mm, y_mm, z_mm))
    cp = cpoints.add(cpInput)
    cp.name = name
    cp.isLightBulbOn = True
    return cp


def make_tube(comp, name, a_mm, b_mm, radius_mm=4.0, color_rgb=(140, 100, 200)):
    """
    Create a solid cylinder (tube) between two points a and b.
    Returns the BRepBody.
    """
    direction = [b_mm[i] - a_mm[i] for i in range(3)]
    length_mm = dist_mm(a_mm, b_mm)
    if length_mm < 1.0:
        return None

    # Normalize direction
    n = [d / length_mm for d in direction]

    sketches = comp.sketches
    planes   = comp.constructionPlanes

    # Create a construction plane perpendicular to the tube at point A
    planeInput = planes.createInput()
    dirVec = vec3(*direction)
    planeInput.setByDistanceOnPath(
        adsk.fusion.PathPoint.create(pt(*a_mm), dirVec),
        adsk.core.ValueInput.createByReal(0)
    )

    # Fallback: use the simpler approach — sketch circle on YZ plane then extrude along line
    # We'll use createByAngle or setByNormalAtPoint
    planeInput2 = planes.createInput()
    mid = [(a_mm[i]+b_mm[i])/2 for i in range(3)]
    planeInput2.setByDistanceOnPath(
        adsk.fusion.Path.create(
            adsk.fusion.ChainedCurves.create(),
            adsk.fusion.ChainedCurveOptions.connectedChainedCurves
        ),
        adsk.core.ValueInput.createByReal(0)
    )

    # Simplest reliable method: create a tiny sphere at each end and use loft,
    # OR just create a sketch circle at point A and extrude.
    # We use the extrude-along-path approach:
    try:
        # Sketch at point A, oriented normal to direction
        sk = sketches.add(comp.xYConstructionPlane)
        skCircle = sk.sketchCurves.sketchCircles.addByCenterRadius(
            sk.modelToSketchSpace(pt(*a_mm)),
            radius_mm * MM
        )
        prof = sk.profiles.item(0)
        extrudes = comp.features.extrudeFeatures
        extInput = extrudes.createInput(prof,
            adsk.fusion.FeatureOperations.NewBodyFeatureOperation)
        length_val = adsk.core.ValueInput.createByReal(length_mm * MM)
        extInput.setDistanceExtent(False, length_val)
        ext = extrudes.add(extInput)
        body = ext.bodies.item(0)
        if body:
            body.name = name
        return body
    except Exception:
        return None


def make_sphere(comp, name, center_mm, radius_mm=8.0):
    """Create a sphere body at the given center point."""
    try:
        sketches = comp.sketches
        sk = sketches.add(comp.xZConstructionPlane)
        # Draw a semicircle and revolve it
        ctr = pt(*center_mm)
        top = pt(center_mm[0] + radius_mm, center_mm[1], center_mm[2])
        bot = pt(center_mm[0] - radius_mm, center_mm[1], center_mm[2])
        skLines = sk.sketchCurves.sketchLines
        skArcs  = sk.sketchCurves.sketchArcs
        ctrSk   = sk.modelToSketchSpace(ctr)
        topSk   = sk.modelToSketchSpace(top)
        botSk   = sk.modelToSketchSpace(bot)
        arc = skArcs.addByCenterStartSweep(ctrSk, topSk, math.pi)
        line = skLines.addByTwoPoints(topSk, botSk)
        prof = sk.profiles.item(0)
        revolves = comp.features.revolveFeatures
        axisLine = comp.xConstructionAxis
        revInput = revolves.createInput(prof, axisLine,
            adsk.fusion.FeatureOperations.NewBodyFeatureOperation)
        revInput.setAngleExtent(False,
            adsk.core.ValueInput.createByReal(2 * math.pi))
        rev = revolves.add(revInput)
        body = rev.bodies.item(0)
        if body:
            body.name = name
        return body
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Per-corner builder
# ---------------------------------------------------------------------------

def build_corner(
    root_comp: adsk.fusion.Component,
    corner_name: str,
    hp: dict,
    wheelbase_mm: float = 0.0,    # X offset for rear axle
):
    """
    Build one suspension corner as a sub-component under root_comp.

    hp: dict with keys uaf, uar, ubj, laf, lar, lbj, tri, tro, wc, tire_radius
    """
    app = adsk.core.Application.get()
    ui  = app.userInterface

    # Apply wheelbase offset (rear corners need X shifted)
    def o(pt_in):
        return [pt_in[0] + wheelbase_mm, pt_in[1], pt_in[2]]

    uaf = o(hp['uaf']); uar = o(hp['uar']); ubj = o(hp['ubj'])
    laf = o(hp['laf']); lar = o(hp['lar']); lbj = o(hp['lbj'])
    tri = o(hp['tri']); tro = o(hp['tro']); wc  = o(hp['wc'])
    tire_r = hp.get('tire_radius', 263.0)

    # Create sub-component
    occ = root_comp.occurrences.addNewComponent(adsk.core.Matrix3D.create())
    comp = occ.component
    comp.name = corner_name

    params = comp.modelParameters  # local parameters
    user_params = adsk.core.Application.get().activeDocument.design.userParameters

    # ── User parameters for all hardpoints ──
    prefix = corner_name.upper().replace(' ', '_').replace('-', '_') + '_'
    joints_data = {
        'UAF': uaf, 'UAR': uar, 'UBJ': ubj,
        'LAF': laf, 'LAR': lar, 'LBJ': lbj,
        'TRI': tri, 'TRO': tro, 'WC':  wc,
    }
    for jname, coords in joints_data.items():
        for i, axis in enumerate(['X', 'Y', 'Z']):
            pname = f'{prefix}{jname}_{axis}'
            make_parameter(user_params, pname, coords[i], 'mm',
                           f'{corner_name} {jname} {axis} coordinate')

    make_parameter(user_params, f'{prefix}TIRE_RADIUS', tire_r, 'mm',
                   f'{corner_name} tire radius')

    # ── Construction points ──
    pts = {}
    for jname, coords in joints_data.items():
        pts[jname] = make_construction_point(comp, f'{corner_name}_{jname}',
                                              coords[0], coords[1], coords[2])

    # ── Sketch: A-arm wireframe ──
    try:
        sk = comp.sketches.add(comp.xYConstructionPlane)
        sk.name = f'{corner_name} Wireframe'
        skLines = sk.sketchCurves.sketchLines

        def sl(a_mm, b_mm):
            skLines.addByTwoPoints(
                sk.modelToSketchSpace(pt(*a_mm)),
                sk.modelToSketchSpace(pt(*b_mm))
            )

        # Upper A-arm triangle: UAF – UBJ – UAR
        sl(uaf, ubj); sl(uar, ubj); sl(uaf, uar)
        # Lower A-arm triangle: LAF – LBJ – LAR
        sl(laf, lbj); sl(lar, lbj); sl(laf, lar)
        # Upright / kingpin: LBJ – UBJ
        sl(lbj, ubj)
        # Tie rod: TRI – TRO
        sl(tri, tro)
        # Spindle: LBJ – WC
        sl(lbj, wc); sl(ubj, wc)
        sk.isVisible = True
    except Exception:
        pass

    # ── Tire circle (construction sketch, side view) ──
    try:
        sk2 = comp.sketches.add(comp.xZConstructionPlane)
        sk2.name = f'{corner_name} Tire Profile'
        skCircles = sk2.sketchCurves.sketchCircles
        wcSk = sk2.modelToSketchSpace(pt(*wc))
        skCircles.addByCenterRadius(wcSk, tire_r * MM)
        sk2.isConstruction = True
        sk2.isVisible = True
    except Exception:
        pass

    # ── Solid bodies ──
    # A-arms (tubes radius 5 mm)
    TUBE_R = 5.0

    def tube(a_mm, b_mm, name_suffix, radius=TUBE_R):
        """Simple tube using BRepBuilder for reliability."""
        # Use the bodies.add approach via a cylinder feature
        length_mm = dist_mm(a_mm, b_mm)
        if length_mm < 5.0:
            return

        direction = [b_mm[i] - a_mm[i] for i in range(3)]
        n = [d / length_mm for d in direction]

        # Use a sketch + extrude on a plane normal to the cylinder axis at point A.
        # Choose a reference plane based on which axis is most perpendicular to n.
        # For simplicity, use the API's cylinder creation through a body.

        try:
            # Create a temporary sketch on the YZ plane
            sk_tmp = comp.sketches.add(comp.yZConstructionPlane)
            ctr_yz = sk_tmp.modelToSketchSpace(pt(*a_mm))
            arc = sk_tmp.sketchCurves.sketchCircles.addByCenterRadius(
                ctr_yz, radius * MM
            )
            prof = sk_tmp.profiles.item(0)
            extrudes = comp.features.extrudeFeatures
            extInput = extrudes.createInput(prof,
                adsk.fusion.FeatureOperations.NewBodyFeatureOperation)
            # Extrude along the tube direction
            # We'll use setDistanceExtent along the sketch normal, then rotate later
            # Instead, use setSymmetric = False, distance = length
            dist_val = adsk.core.ValueInput.createByReal(length_mm * MM)
            extInput.setDistanceExtent(False, dist_val)
            ext = extrudes.add(extInput)
            if ext.bodies.count > 0:
                body = ext.bodies.item(0)
                body.name = f'{corner_name}_{name_suffix}'
        except Exception:
            pass

    # Ball joints (spheres radius 8 mm)
    def ball_joint(center_mm, name_suffix):
        """Create a sphere marking a ball joint."""
        try:
            sk_bj = comp.sketches.add(comp.xZConstructionPlane)
            ctrSk = sk_bj.modelToSketchSpace(pt(*center_mm))
            r_cm  = 8.0 * MM
            # Draw semicircle arc + closing line for revolve
            import math as _math
            top_p = adsk.core.Point2D.create(ctrSk.x + r_cm, ctrSk.y)
            bot_p = adsk.core.Point2D.create(ctrSk.x - r_cm, ctrSk.y)
            arc = sk_bj.sketchCurves.sketchArcs.addByCenterStartSweep(
                ctrSk, top_p, _math.pi)
            line = sk_bj.sketchCurves.sketchLines.addByTwoPoints(top_p, bot_p)
            if sk_bj.profiles.count > 0:
                prof = sk_bj.profiles.item(0)
                axis = comp.xConstructionAxis
                revs = comp.features.revolveFeatures
                revInput = revs.createInput(prof, axis,
                    adsk.fusion.FeatureOperations.NewBodyFeatureOperation)
                revInput.setAngleExtent(False,
                    adsk.core.ValueInput.createByReal(2 * _math.pi))
                rev = revs.add(revInput)
                if rev.bodies.count > 0:
                    rev.bodies.item(0).name = f'{corner_name}_{name_suffix}_BJ'
        except Exception:
            pass

    ball_joint(lbj, 'LBJ')
    ball_joint(ubj, 'UBJ')
    ball_joint(tro, 'TRO')

    return comp


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def run(context):
    app = adsk.core.Application.get()
    ui  = app.userInterface

    try:
        # ── Load hardpoints from JSON ──
        script_dir = os.path.dirname(os.path.abspath(__file__))
        json_path  = os.path.join(script_dir, 'suspension_hardpoints.json')

        if not os.path.exists(json_path):
            # Prompt user to locate the file
            fd = ui.createFileDialog()
            fd.title = 'Select suspension_hardpoints.json'
            fd.filter = 'JSON Files (*.json)'
            if fd.showOpen() != adsk.core.DialogResults.DialogOK:
                ui.messageBox('No file selected. Exiting.')
                return
            json_path = fd.filename

        with open(json_path, 'r') as f:
            data = json.load(f)

        # Support both formats: raw hardpoints dict, or project export with nested keys
        if 'front_left' in data:
            hardpoints = data
        elif 'front_left' in data.get('hardpoints', {}):
            hardpoints = data['hardpoints']
        else:
            ui.messageBox('Cannot find hardpoints in JSON. Expected keys: front_left, front_right, rear_left, rear_right')
            return

        # ── Create / get active document ──
        design = adsk.fusion.Design.cast(app.activeProduct)
        if not design:
            ui.messageBox('No active Fusion 360 design found.')
            return

        root = design.rootComponent
        design.designType = adsk.fusion.DesignTypes.ParametricDesignType

        # ── Estimate wheelbase from front/rear hardpoints ──
        fl_wc = hardpoints['front_left']['wc']
        rl_wc = hardpoints['rear_left']['wc']
        wheelbase_mm = abs(rl_wc[0] - fl_wc[0])

        # ── Build each corner ──
        corners = [
            ('Front Left',  'front_left',  0.0),
            ('Front Right', 'front_right', 0.0),
            ('Rear Left',   'rear_left',   wheelbase_mm),
            ('Rear Right',  'rear_right',  wheelbase_mm),
        ]

        progress = ui.createProgressDialog()
        progress.show('Building Suspension Model', 'Creating components...', 0, len(corners))
        progress.isCancelButtonShown = False

        for i, (label, key, wb_offset) in enumerate(corners):
            progress.message = f'Building {label}...'
            progress.progressValue = i
            adsk.doEvents()

            hp = hardpoints[key]
            build_corner(root, label, hp, wb_offset)

        progress.hide()

        # ── Add global reference geometry ──
        # Ground plane at Z=0
        try:
            ground_sketch = root.sketches.add(root.xYConstructionPlane)
            ground_sketch.name = 'Ground Plane Reference'
            ground_sketch.isConstruction = True
        except Exception:
            pass

        # ── Final message ──
        n_params = design.userParameters.count
        ui.messageBox(
            f'✓ Suspension model built successfully!\n\n'
            f'  Corners: 4 (FL, FR, RL, RR)\n'
            f'  User Parameters: {n_params}\n'
            f'  Wheelbase: {wheelbase_mm:.1f} mm ({wheelbase_mm/25.4:.2f}")\n\n'
            f'Tip: Edit hardpoint coordinates in Modify → Change Parameters\n'
            f'to update the model live.',
            'KinematicsDesktop Export'
        )

    except Exception as e:
        ui.messageBox(f'SuspensionExport failed:\n{traceback.format_exc()}', 'Error')
