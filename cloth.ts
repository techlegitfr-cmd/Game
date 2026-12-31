import * as THREE from 'three';

interface ClothConstraint {
  a: number;
  b: number;
  rest: number;
}

export interface ClothSimOptions {
  /** Number of horizontal cloth segments (columns of vertices = segX + 1) */
  segX: number;
  /** Number of vertical cloth segments (rows of vertices = segY + 1) */
  segY: number;
  width: number;
  height: number;
  /** 'left' pins column 0 (flags), 'top' pins row 0 (curtains, ties, scarves, coat tails) */
  pinEdge: 'left' | 'top';
  /** Gravity acceleration along Y (negative pulls downward) */
  gravity?: number;
  /** Velocity retention per step (0.94..0.99) */
  damping?: number;
  /** Constraint solver iterations (2..5) */
  iterations?: number;
  /** Minimum Y coordinate floor clamp (local space) */
  floorY?: number;
  /** Forward Z offset clamp preventing character cloth from clipping inside chest/back */
  minLocalZ?: number;
  maxLocalZ?: number;
  /** Material for the simulated cloth mesh */
  material: THREE.Material;
  /** Optional random phase offset so nearby curtains/flags don't ripple in unison */
  phase?: number;
  /** Wind strength multiplier */
  windScale?: number;
  castShadow?: boolean;
}

const _tmpV = new THREE.Vector3();

/**
 * Lightweight, allocation-free Verlet particle-constraint Cloth Simulation solver.
 * Used for the campus flagpole flag, open-window classroom curtains, and dynamic
 * character ties / dupattas / blazer coat tails responding to movement & wind.
 */
export class ClothSim {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;

  private readonly cols: number;
  private readonly rows: number;
  private readonly count: number;
  private readonly pos: Float32Array;
  private readonly prev: Float32Array;
  private readonly rest: Float32Array;
  private readonly pinned: Uint8Array;
  private readonly constraints: ClothConstraint[] = [];
  private readonly gravity: number;
  private readonly damping: number;
  private readonly iterations: number;
  private readonly floorY: number | null;
  private readonly minLocalZ: number | null;
  private readonly maxLocalZ: number | null;
  private readonly phase: number;
  private readonly windScale: number;

  constructor(opts: ClothSimOptions) {
    this.cols = opts.segX + 1;
    this.rows = opts.segY + 1;
    this.count = this.cols * this.rows;
    this.gravity = opts.gravity ?? -9.2;
    this.damping = opts.damping ?? 0.965;
    this.iterations = opts.iterations ?? 4;
    this.floorY = opts.floorY ?? null;
    this.minLocalZ = opts.minLocalZ ?? null;
    this.maxLocalZ = opts.maxLocalZ ?? null;
    this.phase = opts.phase ?? 0;
    this.windScale = opts.windScale ?? 1.0;

    this.pos = new Float32Array(this.count * 3);
    this.prev = new Float32Array(this.count * 3);
    this.rest = new Float32Array(this.count * 3);
    this.pinned = new Uint8Array(this.count);

    const uvs = new Float32Array(this.count * 2);
    const indices: number[] = [];

    for (let r = 0; r < this.rows; r++) {
      const v = r / opts.segY; // 0 = top, 1 = bottom
      for (let c = 0; c < this.cols; c++) {
        const u = c / opts.segX; // 0 = left, 1 = right
        const idx = r * this.cols + c;

        // For 'left' pinned flags, extend along +X from hoist x = 0, centered vertically around y = 0
        // For 'top' pinned curtains/scarves/ties, center horizontally around x = 0, hang downward along -Y from y = 0
        const px = opts.pinEdge === 'left' ? u * opts.width : (u - 0.5) * opts.width;
        const py = opts.pinEdge === 'left' ? (0.5 - v) * opts.height : -v * opts.height;
        const pz = 0;

        this.pos[idx * 3] = px;
        this.pos[idx * 3 + 1] = py;
        this.pos[idx * 3 + 2] = pz;
        this.prev[idx * 3] = px;
        this.prev[idx * 3 + 1] = py;
        this.prev[idx * 3 + 2] = pz;
        this.rest[idx * 3] = px;
        this.rest[idx * 3 + 1] = py;
        this.rest[idx * 3 + 2] = pz;

        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = 1 - v;

        if ((opts.pinEdge === 'left' && c === 0) || (opts.pinEdge === 'top' && r === 0)) {
          this.pinned[idx] = 1;
        }
      }
    }

    const addConstraint = (a: number, b: number) => {
      const dx = this.rest[b * 3] - this.rest[a * 3];
      const dy = this.rest[b * 3 + 1] - this.rest[a * 3 + 1];
      const dz = this.rest[b * 3 + 2] - this.rest[a * 3 + 2];
      this.constraints.push({ a, b, rest: Math.hypot(dx, dy, dz) });
    };

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        // Structural constraints
        if (c < this.cols - 1) addConstraint(i, i + 1);
        if (r < this.rows - 1) addConstraint(i, i + this.cols);
        // Shear constraints (prevent diagonal collapse)
        if (c < this.cols - 1 && r < this.rows - 1) {
          addConstraint(i, i + this.cols + 1);
          addConstraint(i + 1, i + this.cols);
        }
        // Triangles
        if (c < this.cols - 1 && r < this.rows - 1) {
          const i0 = i;
          const i1 = i + 1;
          const i2 = i + this.cols;
          const i3 = i + this.cols + 1;
          indices.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    this.geometry.computeVertexNormals();

    this.mesh = new THREE.Mesh(this.geometry, opts.material);
    this.mesh.castShadow = Boolean(opts.castShadow);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /**
   * Advances Verlet cloth simulation by `dt` seconds with smooth wind turbulence & optional external inertia.
   */
  public step(
    dt: number,
    time: number,
    windX: number,
    windY: number,
    windZ: number,
    accelX = 0,
    accelY = 0,
    accelZ = 0,
  ): void {
    const safeDt = Math.min(0.032, Math.max(0.004, dt));
    const dtSq = safeDt * safeDt;
    const damp = this.damping;
    const ws = this.windScale;

    for (let i = 0; i < this.count; i++) {
      if (this.pinned[i]) continue;
      const i3 = i * 3;
      const x = this.pos[i3];
      const y = this.pos[i3 + 1];
      const z = this.pos[i3 + 2];

      const vx = (x - this.prev[i3]) * damp;
      const vy = (y - this.prev[i3 + 1]) * damp;
      const vz = (z - this.prev[i3 + 2]) * damp;

      this.prev[i3] = x;
      this.prev[i3 + 1] = y;
      this.prev[i3 + 2] = z;

      // Multi-harmonic organic wind ripple across cloth surface
      const ripple =
        Math.sin(time * 4.2 + x * 2.8 + y * 2.2 + this.phase) * 0.55 +
        Math.cos(time * 6.8 + x * 4.1 - y * 3.1 + this.phase * 1.4) * 0.45;
      const gust = 0.72 + 0.48 * Math.sin(time * 1.35 + this.phase * 0.7);

      const fx = (windX * gust + ripple * 0.65 * windZ) * ws + accelX;
      const fy = this.gravity + windY * ws + accelY;
      const fz = (windZ * gust + ripple * 2.15) * ws + accelZ;

      this.pos[i3] = x + vx + fx * dtSq;
      this.pos[i3 + 1] = y + vy + fy * dtSq;
      this.pos[i3 + 2] = z + vz + fz * dtSq;
    }

    // Distance & shear constraint relaxation
    for (let iter = 0; iter < this.iterations; iter++) {
      for (let k = 0; k < this.constraints.length; k++) {
        const c = this.constraints[k];
        const a3 = c.a * 3;
        const b3 = c.b * 3;

        const dx = this.pos[b3] - this.pos[a3];
        const dy = this.pos[b3 + 1] - this.pos[a3 + 1];
        const dz = this.pos[b3 + 2] - this.pos[a3 + 2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;
        const diff = (dist - c.rest) / dist;

        const pinA = this.pinned[c.a];
        const pinB = this.pinned[c.b];

        if (!pinA && !pinB) {
          const hdx = dx * 0.5 * diff;
          const hdy = dy * 0.5 * diff;
          const hdz = dz * 0.5 * diff;
          this.pos[a3] += hdx;
          this.pos[a3 + 1] += hdy;
          this.pos[a3 + 2] += hdz;
          this.pos[b3] -= hdx;
          this.pos[b3 + 1] -= hdy;
          this.pos[b3 + 2] -= hdz;
        } else if (pinA && !pinB) {
          this.pos[b3] -= dx * diff;
          this.pos[b3 + 1] -= dy * diff;
          this.pos[b3 + 2] -= dz * diff;
        } else if (!pinA && pinB) {
          this.pos[a3] += dx * diff;
          this.pos[a3 + 1] += dy * diff;
          this.pos[a3 + 2] += dz * diff;
        }
      }

      // Simple soft body / floor constraints
      if (this.floorY !== null || this.minLocalZ !== null || this.maxLocalZ !== null) {
        for (let i = 0; i < this.count; i++) {
          if (this.pinned[i]) continue;
          const i3 = i * 3;
          if (this.floorY !== null && this.pos[i3 + 1] < this.floorY) {
            this.pos[i3 + 1] = this.floorY;
          }
          if (this.minLocalZ !== null && this.pos[i3 + 2] < this.minLocalZ) {
            this.pos[i3 + 2] = this.minLocalZ;
          }
          if (this.maxLocalZ !== null && this.pos[i3 + 2] > this.maxLocalZ) {
            this.pos[i3 + 2] = this.maxLocalZ;
          }
        }
      }
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  /** Helper returning the tip displacement magnitude (useful for tests/tuning) */
  public getCornerTip(out = _tmpV): THREE.Vector3 {
    const last = (this.count - 1) * 3;
    return out.set(this.pos[last], this.pos[last + 1], this.pos[last + 2]);
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}
