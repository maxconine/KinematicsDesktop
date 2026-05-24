/**
 * SuspensionViewport.tsx — Main R3F canvas wrapping the full car scene.
 *
 * Features:
 *   - Orbit controls (pan / orbit / zoom)
 *   - Axis grid with SAE labels
 *   - Full car model (both axles, wishbones in yellow, donut tires)
 *   - Roll center and instant center overlays
 *   - Joint gizmos (click to select)
 *   - Steering wheel input slider
 */

import { Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import {
  OrbitControls, GizmoHelper, GizmoViewport, Grid,
  ContactShadows, OrthographicCamera, PerspectiveCamera,
} from '@react-three/drei'
import { useSuspensionStore } from '@/stores/suspensionStore'
import { CarModel } from './CarModel'
import { cn } from '@/lib/utils'
import { Loader2 } from 'lucide-react'

export function SuspensionViewport() {
  const steerAngle    = useSuspensionStore((s) => s.steerAngleDeg)
  const setSteerAngle = useSuspensionStore((s) => s.setSteerAngle)
  const solveFront    = useSuspensionStore((s) => s.solveFront)
  const backendReady  = useSuspensionStore((s) => s.backendReady)
  const activeTab     = useSuspensionStore((s) => s.activeTab)
  const viewport      = useSuspensionStore((s) => s.viewport)
  const setViewport   = useSuspensionStore((s) => s.setViewport)

  const handleSteerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const deg = parseFloat(e.target.value)
    setSteerAngle(deg)
    setTimeout(() => solveFront(), 200)
  }

  return (
    <div className="w-full h-full relative">
      {/* R3F Canvas */}
      <Canvas
        camera={{ position: [0, -2500, 800], fov: 35, near: 1, far: 20000 }}
        gl={{ antialias: true, alpha: true }}
        style={{ background: 'transparent' }}
      >
        <Suspense fallback={null}>
          {/* Camera — perspective or orthographic */}
          {viewport.isOrthographic ? (
            <OrthographicCamera
              makeDefault
              position={[0, -2500, 800]}
              zoom={0.35}
              near={1}
              far={20000}
            />
          ) : (
            <PerspectiveCamera
              makeDefault
              position={[0, -2500, 800]}
              fov={35}
              near={1}
              far={20000}
            />
          )}

          {/* Lighting */}
          <ambientLight intensity={0.7} />
          <directionalLight
            position={[2000, -1000, 3000]}
            intensity={1.2}
            castShadow
            shadow-mapSize={[2048, 2048]}
          />
          <directionalLight position={[-1500, 2000, 1000]} intensity={0.4} />
          <pointLight position={[0, 0, 2000]} intensity={0.3} color="#e0d9ff" />

          {/* Ground grid */}
          {viewport.showAxes && (
            <Grid
              args={[5000, 5000]}
              cellSize={100}
              cellThickness={0.5}
              cellColor="#e5e0f8"
              sectionSize={500}
              sectionThickness={1}
              sectionColor="#c4b5fd"
              fadeDistance={5000}
              fadeStrength={2}
              infiniteGrid
              position={[0, 0, 0]}
              rotation={[0, 0, 0]}
            />
          )}

          {/* Soft shadow under car */}
          <ContactShadows
            position={[0, 0, -1]}
            opacity={0.12}
            scale={4000}
            blur={2}
            far={500}
            color="#7c3aed"
          />

          {/* The full car suspension model */}
          <CarModel />

          {/* Orbit controls — zoom-to-cursor, standard pan */}
          <OrbitControls
            makeDefault
            enableDamping
            dampingFactor={0.06}
            minDistance={200}
            maxDistance={10000}
            target={[775, 250, 0]}
            zoomToCursor
            mouseButtons={{
              LEFT:   THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.DOLLY,
              RIGHT:  THREE.MOUSE.PAN,
            }}
          />

          {/* Navigation cube */}
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport
              axisColors={['#ef4444', '#22c55e', '#3b82f6']}
              labelColor="white"
            />
          </GizmoHelper>
        </Suspense>
      </Canvas>

      {/* Viewport overlay controls */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        {/* Steering wheel slider — 1 full rotation lock-to-lock (±180°) */}
        <div className="glass-panel px-4 py-2 flex items-center gap-3">
          {/* Steering wheel icon that rotates */}
          <svg
            width="20" height="20" viewBox="0 0 20 20" fill="none"
            style={{ transform: `rotate(${steerAngle}deg)`, transition: 'transform 0.1s' }}
            className="flex-none text-violet-600"
          >
            <circle cx="10" cy="10" r="8.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
            <circle cx="10" cy="10" r="2.2" fill="currentColor" />
            <line x1="10" y1="1.5" x2="10" y2="7.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="3.2" y1="14.2" x2="7.5" y2="11.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="16.8" y1="14.2" x2="12.5" y2="11.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span className="text-[10px] font-medium text-violet-600 w-14">Steering</span>
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={steerAngle}
            onChange={handleSteerChange}
            className="w-40 accent-violet-500"
          />
          <span className="font-mono text-xs text-violet-800 w-16 text-right">
            {steerAngle > 0 ? '+' : ''}{steerAngle.toFixed(0)}° {steerAngle === 0 ? '' : steerAngle > 0 ? '◀' : '▶'}
          </span>
          <button
            onClick={() => { setSteerAngle(0); setTimeout(() => solveFront(), 200) }}
            className="text-[10px] text-violet-400 hover:text-violet-700
                       px-1.5 py-0.5 rounded hover:bg-violet-100 transition-colors"
          >
            ○
          </button>
        </div>
      </div>

      {/* Not connected overlay */}
      {!backendReady && (
        <div className="absolute inset-0 flex items-center justify-center
                        bg-white/40 backdrop-blur-sm">
          <div className="glass-panel px-6 py-4 flex items-center gap-3">
            <Loader2 size={16} className="animate-spin text-violet-500" />
            <div>
              <p className="text-sm font-semibold text-violet-900">Connecting to physics engine…</p>
              <p className="text-xs text-violet-500 mt-0.5">Starting Python kinematics sidecar on port 8765</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
