/**
 * suspensionStore.ts — Global application state via Zustand.
 *
 * Strict separation:
 *   - UI presentation state  (selected tab, selected joint, panel visibility, etc.)
 *   - Project data           (hardpoints, targets, locked joints, setup config)
 *   - Computed metrics       (results from backend — never derived in the store itself)
 *
 * The store does NOT run any math; it dispatches to the API and stores results.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  HardpointData,
  FullCarHardpoints,
  AxleMetrics,
  FullCarMetrics,
  DynamicMetrics,
  OptimizationTargets,
  SetupConfig,
  TireSpec,
  JointSelection,
  ViewportSettings,
  AxleTab,
  Units,
  WheelAxleConfig,
  WheelSideConfig,
  SuspensionColors,
  VehicleBalance,
  AnalysisProfile,
  AnalysisResult,
} from '@/lib/types';
import {
  in2mm,
  HOOSIER_R20_DEFAULTS,
  DEFAULT_COLORS,
} from '@/lib/types';
import * as api from '@/lib/api';

// ---------------------------------------------------------------------------
// Default values
// ---------------------------------------------------------------------------

const DEFAULT_TIRE: TireSpec = {
  brand:        'Hoosier',
  model:        '20.5x7.0-13 R20',
  od_inches:    20.7,
  width_inches: 8.4,
  rim_inches:   7,
  compound:     'R20',
  weight_lbs:   12,
};

const DEFAULT_SETUP: SetupConfig = {
  wheelbase_mm:    in2mm(61),      // 1549.4 mm
  front_track_mm:  in2mm(48),      // 1219.2 mm
  rear_track_mm:   in2mm(48),
  cg_height_mm:    300,
  cg_x_offset_mm:  0,              // at wheelbase midpoint
  cg_y_offset_mm:  0,              // on centreline
  race_type:       'fsae_autocross',
  tire:            DEFAULT_TIRE,
};

// ---------------------------------------------------------------------------
// Optimizer target defaults — only targets that are independently controllable
// in the simplified kinematic model are enabled by default:
//
//   KPI     — UBJ inboard offset (fully controllable via UBJ.y)
//   Caster  — UBJ X offset      (fully controllable via UBJ.x)
//   Scrub   — depends on KPI + LBJ height; -20 mm is the natural value at KPI=10°
//             (negative = kingpin intercept outboard of contact patch, common in FSAE)
//   Trail   — depends on caster + KPI; -17 mm is natural at 5° caster + 10° KPI
//             (negative in the model convention = stabilising caster trail physically)
//
//   camber, toe, rc_height, ic_distance are left null because:
//     camber ≈ KPI in this simplified model (not independently settable)
//     toe    is a model artefact of caster×KPI coupling at zero steer
//     RC/IC  require specific arm inclination angles not present in default geometry
// ---------------------------------------------------------------------------

const DEFAULT_TARGETS: OptimizationTargets = {
  camber_deg:          null,   // tied to KPI in simplified spin-axis model
  caster_deg:           5.0,
  kpi_deg:             10.0,
  scrub_radius_mm:    -20.0,   // achievable at KPI=10° (KP intercept outboard)
  mechanical_trail_mm:-17.0,   // achievable at caster=5°, KPI=10° (caster trail)
  toe_deg:             null,   // model artefact at zero steer; not independently set
  rc_height_mm:        null,
  ic_distance_mm:      null,
  weight_camber:        3.0,
  weight_caster:        2.5,
  weight_kpi:           3.0,
  weight_scrub:         0.5,
  weight_trail:         0.5,
  weight_toe:           2.0,
  weight_rc_height:     2.0,
  weight_ic_dist:       1.5,
};

// Front axle: same defaults (caster 5°, KPI 10°)
const DEFAULT_TARGETS_FRONT: OptimizationTargets = {
  ...DEFAULT_TARGETS,
};

// Rear axle: no caster, no caster trail; same KPI and scrub
const DEFAULT_TARGETS_REAR: OptimizationTargets = {
  ...DEFAULT_TARGETS,
  caster_deg:          0,
  mechanical_trail_mm: 0.0,   // zero trail when caster = 0
};

const DEFAULT_VIEWPORT: ViewportSettings = {
  showRollCenter:    true,
  showInstantCenter: false,
  showContactPatch:  true,
  showCenterOfMass:  true,   // show CG by default
  showWireframe:     false,
  showAxes:          true,
  showWheelInternals:false,  // clean look: hide hub/spokes/outer disc by default
  isOrthographic:    true,   // orthographic by default for clean engineering view
};

// ---------------------------------------------------------------------------
// Store shape
// ---------------------------------------------------------------------------

export interface SuspensionStore {
  // ---- UI state --------------------------------------------------------
  activeTab:          AxleTab;
  selectedJoint:      JointSelection | null;
  metricsOpen:        boolean;
  sidebarCollapsed:   boolean;
  viewport:           ViewportSettings;
  backendReady:       boolean;
  isOptimizing:       boolean;
  isSolving:          boolean;
  lastError:          string | null;
  units:              Units;
  inputStep:          number;        // mm increment for XYZ inputs (default 1)
  isolateAxle:        'front' | 'rear' | null;  // show only one axle in 3D viewport
  cgHighlighted:      boolean;       // pulsing when CG sphere clicked

  // ---- Steering input (viewport) --------------------------------------
  steerAngleDeg:       number;   // -180 to +180 deg steering wheel rotation
  steeringRackRatio:   number;   // mm of rack travel per degree of steering wheel rotation

  // ---- Body motion simulation -----------------------------------------
  bodyMotion: {
    heave_mm:  number;    // suspension heave (+ = compress, - = droop)
    roll_deg:  number;    // body roll angle (+ve = right side down)
    pitch_deg: number;    // body pitch angle (+ve = nose down)
  };

  // ---- Project data ---------------------------------------------------
  setup:              SetupConfig;
  balance:            VehicleBalance;
  wheels: {
    front: WheelAxleConfig;
    rear:  WheelAxleConfig;
  };
  colors: {
    front: SuspensionColors;
    rear:  SuspensionColors;
  };
  autoSymmetry: {
    front: boolean;
    rear:  boolean;
  };
  hardpoints: {
    front_left:  HardpointData;
    front_right: HardpointData;
    rear_left:   HardpointData;
    rear_right:  HardpointData;
  };
  targets: {
    front: OptimizationTargets;
    rear:  OptimizationTargets;
  };
  lockedJoints: {
    front_left:  string[];
    front_right: string[];
    rear_left:   string[];
    rear_right:  string[];
  };

  // ---- Computed metrics (from backend) --------------------------------
  metrics: {
    front:    AxleMetrics | null;
    rear:     AxleMetrics | null;
    fullCar:  FullCarMetrics | null;
    dynamic: {
      front_bump:  DynamicMetrics | null;
      rear_bump:   DynamicMetrics | null;
      steer_sweep: DynamicMetrics | null;
    };
  };

  // ---- Analysis state --------------------------------------------------
  analysisProfile:    AnalysisProfile;
  analysisResult:     AnalysisResult | null;
  isAnalyzing:        boolean;

  // ---- Actions ---------------------------------------------------------
  setActiveTab:         (tab: AxleTab) => void;
  setUnits:             (u: Units) => void;
  updateBalance:        (patch: Partial<VehicleBalance>) => void;
  updateWheelConfig:    (axle: 'front' | 'rear', side: 'left' | 'right', patch: Partial<WheelSideConfig>) => void;
  updateColors:         (axle: 'front' | 'rear', patch: Partial<SuspensionColors>) => void;
  setAutoSymmetry:      (axle: 'front' | 'rear', v: boolean) => void;
  updateAnalysisProfile:(patch: Partial<AnalysisProfile>) => void;
  runAnalysis:          () => Promise<void>;
  setSelectedJoint:     (sel: JointSelection | null) => void;
  setMetricsOpen:       (open: boolean) => void;
  setSidebarCollapsed:  (v: boolean) => void;
  setViewport:          (settings: Partial<ViewportSettings>) => void;
  setSteerAngle:        (deg: number) => void;
  setSteeringRackRatio: (ratio: number) => void;
  setBodyMotion:        (patch: Partial<SuspensionStore['bodyMotion']>) => void;
  setInputStep:         (step: number) => void;
  setIsolateAxle:       (axle: 'front' | 'rear' | null) => void;
  setCGHighlighted:     (v: boolean) => void;

  updateSetup:          (patch: Partial<SetupConfig>) => void;
  updateHardpoint:      (
    corner: keyof FullCarHardpoints,
    joint: keyof HardpointData,
    value: [number, number, number] | number,
  ) => void;
  updateTargets:        (axle: 'front' | 'rear', patch: Partial<OptimizationTargets>) => void;
  toggleLockJoint:      (corner: keyof FullCarHardpoints, joint: string) => void;

  // Backend calls
  initBackend:          () => Promise<void>;
  loadDefaultHardpoints:() => Promise<void>;
  solveAll:             () => Promise<void>;
  solveFront:           () => Promise<void>;
  solveRear:            () => Promise<void>;
  solveDynamic:         () => Promise<void>;
  optimizeCorner:       (corner: keyof FullCarHardpoints) => Promise<void>;

  // Project I/O
  exportProject:        () => string;      // JSON string
  importProject:        (json: string) => void;
  resetToDefaults:      () => void;
}

// ---------------------------------------------------------------------------
// Store implementation
// ---------------------------------------------------------------------------

// Placeholder hardpoints (replaced on first backend call).
// These match default_front_left_hardpoints() in solver.py exactly so the
// UI shows correct live metrics even before the backend responds.
// KPI ≈ 10° (UBJ 22.9 mm inboard of LBJ), Caster ≈ 5° (UBJ 11.4 mm rearward).
const PLACEHOLDER_HP: HardpointData = {
  uaf: [ 85,   148, 358],
  uar: [-70,   148, 358],
  ubj: [-11.4, 571.7, 328],
  laf: [125,   222, 163],
  lar: [-100,  222, 163],
  lbj: [  0,   594.6, 198],
  tri: [ 30,   182, 218],
  tro: [ 30,   584.6, 245],
  wc:  [  0,   609.6, 263],
  tire_radius: 263,
};

const PLACEHOLDER_HP_R: HardpointData = {
  ...PLACEHOLDER_HP,
  uaf: [ 85,  -148, 358],
  uar: [-70,  -148, 358],
  ubj: [-11.4,-571.7, 328],
  laf: [125,  -222, 163],
  lar: [-100, -222, 163],
  lbj: [  0,  -594.6, 198],
  tri: [ 30,  -182, 218],
  tro: [ 30,  -584.6, 245],
  wc:  [  0,  -609.6, 263],
};

export const useSuspensionStore = create<SuspensionStore>()(
  immer((set, get) => ({
    // ---- Initial UI state -------------------------------------------------
    activeTab:         'front',
    selectedJoint:     null,
    metricsOpen:       false,
    sidebarCollapsed:  false,
    viewport:          DEFAULT_VIEWPORT,
    backendReady:      false,
    isOptimizing:      false,
    isSolving:         false,
    lastError:         null,
    units:             'mm',
    inputStep:         1.0,
    isolateAxle:       null,
    cgHighlighted:     false,
    steerAngleDeg:     0,
    steeringRackRatio: 40 / 180,   // 40 mm rack travel at full 180° lock = ~0.222 mm/deg
    bodyMotion:        { heave_mm: 0, roll_deg: 0, pitch_deg: 0 },

    // ---- Initial project data --------------------------------------------
    setup: DEFAULT_SETUP,
    balance: {
      weight_front_pct: 45,
      brake_front_pct:  65,
    },
    wheels: {
      front: {
        left:          { ...HOOSIER_R20_DEFAULTS },
        right:         { ...HOOSIER_R20_DEFAULTS, color: '#312e81' },
        auto_symmetry: true,
      },
      rear: {
        left:          { ...HOOSIER_R20_DEFAULTS },
        right:         { ...HOOSIER_R20_DEFAULTS, color: '#312e81' },
        auto_symmetry: true,
      },
    },
    colors: {
      front: { ...DEFAULT_COLORS },
      rear:  { ...DEFAULT_COLORS },
    },
    autoSymmetry: { front: true, rear: true },

    // ---- Analysis --------------------------------------------------------
    analysisProfile: {
      motion_type:  'heave',
      profile_type: 'sine',
      amplitude:    38.1,
      frequency:    1,
      offset:       0,
      phase_deg:    0,
      steps:        36,
    },
    analysisResult:  null,
    isAnalyzing:     false,
    hardpoints: {
      front_left:  PLACEHOLDER_HP,
      front_right: PLACEHOLDER_HP_R,
      rear_left:   { ...PLACEHOLDER_HP,   uaf:[80,145,360], uar:[-80,145,360], ubj:[0,592,318], laf:[110,215,160], lar:[-110,215,160], lbj:[0,597,188] },
      rear_right:  { ...PLACEHOLDER_HP_R, uaf:[80,-145,360],uar:[-80,-145,360],ubj:[0,-592,318],laf:[110,-215,160],lar:[-110,-215,160],lbj:[0,-597,188] },
    },
    targets: {
      front: { ...DEFAULT_TARGETS_FRONT },
      rear:  { ...DEFAULT_TARGETS_REAR  },
    },
    lockedJoints: {
      front_left:  [],
      front_right: [],
      rear_left:   [],
      rear_right:  [],
    },

    // ---- Initial metrics (null until first solve) -------------------------
    metrics: {
      front:   null,
      rear:    null,
      fullCar: null,
      dynamic: {
        front_bump:  null,
        rear_bump:   null,
        steer_sweep: null,
      },
    },

    // ---- UI actions -------------------------------------------------------
    setActiveTab: (tab) => set((s) => {
      s.activeTab = tab;
      // Exit isolation mode when switching to full-car view
      if (tab === 'fullcar') s.isolateAxle = null;
    }),

    setSelectedJoint: (sel) => set((s) => {
      s.selectedJoint = sel;
      // Auto-switch main tab so the correct suspension panel appears in the sidebar
      if (sel) {
        s.activeTab = sel.axle === 'front' ? 'front' : 'rear';
      }
    }),
    setMetricsOpen: (open) => set((s) => { s.metricsOpen = open; }),
    setSidebarCollapsed: (v) => set((s) => { s.sidebarCollapsed = v; }),
    setViewport: (settings) =>
      set((s) => { Object.assign(s.viewport, settings); }),
    setSteerAngle: (deg) => {
      set((s) => { s.steerAngleDeg = deg; });
      // Trigger a re-solve on steer angle change (debounced in the component)
    },

    setSteeringRackRatio: (ratio) =>
      set((s) => { s.steeringRackRatio = ratio; }),

    setBodyMotion: (patch) =>
      set((s) => { Object.assign(s.bodyMotion, patch); }),

    setUnits: (u) => set((s) => { s.units = u; }),

    setInputStep: (step) => set((s) => { s.inputStep = step; }),
    setIsolateAxle: (axle) => set((s) => { s.isolateAxle = axle; }),
    setCGHighlighted: (v) => set((s) => { s.cgHighlighted = v; }),

    updateBalance: (patch) =>
      set((s) => { Object.assign(s.balance, patch); }),

    updateWheelConfig: (axle, side, patch) =>
      set((s) => {
        Object.assign(s.wheels[axle][side], patch);
        // Mirror to opposite side when auto_symmetry is on
        if (s.wheels[axle].auto_symmetry) {
          const opp = side === 'left' ? 'right' : 'left';
          // Mirror everything except color and lateral offsets (which flip sign)
          const { color, offset_lateral_mm, static_toe_deg, ...mirror } = patch;
          Object.assign(s.wheels[axle][opp], mirror);
          if (offset_lateral_mm !== undefined)
            s.wheels[axle][opp].offset_lateral_mm = -offset_lateral_mm;
          if (static_toe_deg !== undefined)
            s.wheels[axle][opp].static_toe_deg = -static_toe_deg;
        }
      }),

    updateColors: (axle, patch) =>
      set((s) => { Object.assign(s.colors[axle], patch); }),

    setAutoSymmetry: (axle, v) =>
      set((s) => {
        s.autoSymmetry[axle] = v;
        s.wheels[axle].auto_symmetry = v;
        if (v) {
          // Immediately mirror left → right when enabling
          const left = s.wheels[axle].left;
          s.wheels[axle].right = {
            ...left,
            offset_lateral_mm: -left.offset_lateral_mm,
            static_toe_deg:    -left.static_toe_deg,
            color:              s.wheels[axle].right.color, // preserve right color
          };
        }
      }),

    updateAnalysisProfile: (patch) =>
      set((s) => { Object.assign(s.analysisProfile, patch); }),

    runAnalysis: async () => {
      const { analysisProfile, hardpoints, setup } = get();
      set((s) => { s.isAnalyzing = true; s.lastError = null; });
      try {
        // Build per-step input values based on profile
        const { motion_type, profile_type, amplitude, frequency, offset, phase_deg, steps } = analysisProfile;
        const result = await api.runAnalysisSweep({
          motion_type,
          profile_type,
          amplitude,
          frequency,
          offset,
          phase_deg,
          steps,
          hardpoints: {
            front_left:  hardpoints.front_left,
            front_right: hardpoints.front_right,
            rear_left:   hardpoints.rear_left,
            rear_right:  hardpoints.rear_right,
          },
          cg_height_mm:  setup.cg_height_mm,
          wheelbase_mm:  setup.wheelbase_mm,
        });
        set((s) => { s.analysisResult = result; });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        set((s) => { s.lastError = msg; });
      } finally {
        set((s) => { s.isAnalyzing = false; });
      }
    },

    // ---- Data mutation ----------------------------------------------------
    updateSetup: (patch) =>
      set((s) => { Object.assign(s.setup, patch); }),

    updateHardpoint: (corner, joint, value) =>
      set((s) => {
        // Update the target corner
        const hp = s.hardpoints[corner];
        if (Array.isArray(value)) {
          (hp as Record<string, unknown>)[joint] = value;
        } else {
          (hp as Record<string, unknown>)[joint] = value;
        }

        // Auto-mirror: left changes propagate to the matching right corner (negate Y)
        const isLeft = corner.endsWith('_left');
        if (isLeft) {
          const mirrorCorner = corner.replace('_left', '_right') as keyof FullCarHardpoints;
          const mhp = s.hardpoints[mirrorCorner];
          if (Array.isArray(value)) {
            // SAE coords: [X, Y, Z] — mirror by negating Y (index 1)
            const mirrored: [number, number, number] = [value[0], -value[1], value[2]];
            (mhp as Record<string, unknown>)[joint] = mirrored;
          } else {
            // scalar (tire_radius) — copy as-is
            (mhp as Record<string, unknown>)[joint] = value;
          }
        }
      }),

    updateTargets: (axle, patch) =>
      set((s) => { Object.assign(s.targets[axle], patch); }),

    toggleLockJoint: (corner, joint) =>
      set((s) => {
        const arr = s.lockedJoints[corner];
        const idx = arr.indexOf(joint);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(joint);
      }),

    // ---- Backend actions -------------------------------------------------
    initBackend: async () => {
      try {
        await api.checkHealth();
        set((s) => { s.backendReady = true; s.lastError = null; });
        // Load real default hardpoints from backend
        await get().loadDefaultHardpoints();
        // Run initial solve
        await get().solveAll();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        set((s) => { s.lastError = `Backend unavailable: ${msg}`; });
      }
    },

    loadDefaultHardpoints: async () => {
      try {
        const hp = await api.fetchDefaultHardpoints();
        set((s) => {
          s.hardpoints.front_left  = hp.front_left;
          s.hardpoints.front_right = hp.front_right;
          s.hardpoints.rear_left   = hp.rear_left;
          s.hardpoints.rear_right  = hp.rear_right;
        });
      } catch (e) {
        console.warn('Could not load default hardpoints from backend:', e);
      }
    },

    solveAll: async () => {
      const { solveFront, solveRear, solveDynamic } = get();
      await Promise.all([solveFront(), solveRear()]);
      // Full-car solve
      try {
        const hp = get().hardpoints;
        const rack = get().steerAngleDeg * get().steeringRackRatio;
        const fullCar = await api.solveFullCar(hp, rack, get().setup.cg_height_mm, get().setup.wheelbase_mm);
        set((s) => { s.metrics.fullCar = fullCar; });
      } catch (e) {
        console.warn('Full-car solve failed:', e);
      }
      await solveDynamic();
    },

    solveFront: async () => {
      set((s) => { s.isSolving = true; });
      try {
        const hp = get().hardpoints;
        const rack = get().steerAngleDeg * get().steeringRackRatio;
        const front = await api.solveAxle(hp.front_left, hp.front_right, rack);
        set((s) => { s.metrics.front = front; s.lastError = null; });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        set((s) => { s.lastError = msg; });
      } finally {
        set((s) => { s.isSolving = false; });
      }
    },

    solveRear: async () => {
      set((s) => { s.isSolving = true; });
      try {
        const hp = get().hardpoints;
        const rear = await api.solveAxle(hp.rear_left, hp.rear_right, 0);
        set((s) => { s.metrics.rear = rear; s.lastError = null; });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        set((s) => { s.lastError = msg; });
      } finally {
        set((s) => { s.isSolving = false; });
      }
    },

    solveDynamic: async () => {
      try {
        const hp = get().hardpoints;
        const [frontBump, rearBump, steerSweep] = await Promise.all([
          api.sweepBumpSteer(hp.front_left, 38.1, 21, true),
          api.sweepBumpSteer(hp.rear_left,  38.1, 21, true),
          api.sweepSteer(hp.front_left, hp.front_right, 40, 21),
        ]);
        set((s) => {
          s.metrics.dynamic.front_bump  = frontBump;
          s.metrics.dynamic.rear_bump   = rearBump;
          s.metrics.dynamic.steer_sweep = steerSweep;
        });
      } catch (e) {
        console.warn('Dynamic sweep failed:', e);
      }
    },

    optimizeCorner: async (corner) => {
      set((s) => { s.isOptimizing = true; s.lastError = null; });
      try {
        const hp      = get().hardpoints[corner];
        const axle    = corner.startsWith('front') ? 'front' : 'rear';
        const targets = get().targets[axle];
        const locked  = get().lockedJoints[corner];
        const isLeft  = corner.endsWith('left');

        const result = await api.optimizeCorner(hp, targets, locked, isLeft, 35, 300, true);
        if (result.converged) {
          set((s) => {
            s.hardpoints[corner] = result.optimized_hardpoints as HardpointData;
            // Auto-mirror optimized result to the opposite corner (negate Y)
            if (corner.endsWith('_left')) {
              const opp = corner.replace('_left', '_right') as keyof FullCarHardpoints;
              const src = result.optimized_hardpoints as HardpointData;
              s.hardpoints[opp] = {
                uaf: [src.uaf[0], -src.uaf[1], src.uaf[2]],
                uar: [src.uar[0], -src.uar[1], src.uar[2]],
                ubj: [src.ubj[0], -src.ubj[1], src.ubj[2]],
                laf: [src.laf[0], -src.laf[1], src.laf[2]],
                lar: [src.lar[0], -src.lar[1], src.lar[2]],
                lbj: [src.lbj[0], -src.lbj[1], src.lbj[2]],
                tri: [src.tri[0], -src.tri[1], src.tri[2]],
                tro: [src.tro[0], -src.tro[1], src.tro[2]],
                wc:  [src.wc[0],  -src.wc[1],  src.wc[2] ],
                tire_radius: src.tire_radius,
              };
            }
          });
          // Re-solve everything
          await get().solveAll();
        } else {
          set((s) => {
            s.lastError = `Optimizer did not converge: ${result.message}`;
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        set((s) => { s.lastError = msg; });
      } finally {
        set((s) => { s.isOptimizing = false; });
      }
    },

    // ---- Project I/O -----------------------------------------------------
    exportProject: () => {
      const s = get();
      const project = {
        version:    '0.1.0',
        name:       'Untitled Project',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        setup:      s.setup,
        front_left:  { hardpoints: s.hardpoints.front_left,  targets: s.targets.front, locked_joints: s.lockedJoints.front_left  },
        front_right: { hardpoints: s.hardpoints.front_right, targets: s.targets.front, locked_joints: s.lockedJoints.front_right },
        rear_left:   { hardpoints: s.hardpoints.rear_left,   targets: s.targets.rear,  locked_joints: s.lockedJoints.rear_left  },
        rear_right:  { hardpoints: s.hardpoints.rear_right,  targets: s.targets.rear,  locked_joints: s.lockedJoints.rear_right },
      };
      return JSON.stringify(project, null, 2);
    },

    importProject: (json) => {
      try {
        const p = JSON.parse(json);
        set((s) => {
          if (p.setup)        Object.assign(s.setup, p.setup);
          if (p.front_left?.hardpoints)  s.hardpoints.front_left  = p.front_left.hardpoints;
          if (p.front_right?.hardpoints) s.hardpoints.front_right = p.front_right.hardpoints;
          if (p.rear_left?.hardpoints)   s.hardpoints.rear_left   = p.rear_left.hardpoints;
          if (p.rear_right?.hardpoints)  s.hardpoints.rear_right  = p.rear_right.hardpoints;
          if (p.front_left?.targets)     Object.assign(s.targets.front, p.front_left.targets);
          if (p.rear_left?.targets)      Object.assign(s.targets.rear,  p.rear_left.targets);
        });
      } catch (e) {
        set((s) => { s.lastError = 'Invalid project file'; });
      }
    },

    resetToDefaults: () => {
      set((s) => {
        Object.assign(s.setup, DEFAULT_SETUP);
        s.targets.front = { ...DEFAULT_TARGETS_FRONT };
        s.targets.rear  = { ...DEFAULT_TARGETS_REAR };
        s.lockedJoints  = { front_left:[], front_right:[], rear_left:[], rear_right:[] };
        s.metrics       = { front:null, rear:null, fullCar:null, dynamic:{ front_bump:null, rear_bump:null, steer_sweep:null } };
      });
    },
  })),
);
