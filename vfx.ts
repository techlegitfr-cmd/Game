import * as THREE from 'three';

export interface NightEnvResult {
  envMap: THREE.Texture;
  skyDome: THREE.Mesh;
  moonGroup: THREE.Group;
  starPoints: THREE.Points;
  update: (time: number) => void;
  dispose: () => void;
}

/**
 * Generates a procedural Night HDRI-like environment map (via PMREMGenerator from a high-dynamic-range emissive scene)
 * plus a lush moonlit equirectangular sky dome with Milky Way haze, glowing Moon disc, and shader-twinkling starfield.
 */
export function createNightHDRIEnvironment(renderer: THREE.WebGLRenderer): NightEnvResult {
  // 1) HDR-contrast reflection scene baked into PMREM mipmapped texture
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x90c8fa);

  // Bright daytime cerulean sky dome gradient panel
  const zenith = new THREE.Mesh(
    new THREE.SphereGeometry(24, 24, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3a8ce8), side: THREE.BackSide }),
  );
  envScene.add(zenith);

  // Bright HDR Daylight Sun disc (drives crisp specular highlights on steel benches, glass & tiles!)
  const hdrSun = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(6.2, 5.6, 4.4), side: THREE.DoubleSide }),
  );
  hdrSun.position.set(-14, 18, -12);
  hdrSun.lookAt(0, 0, 0);
  envScene.add(hdrSun);

  // Warm bright daylight horizon band
  const horizonRing = new THREE.Mesh(
    new THREE.CylinderGeometry(20, 20, 6.0, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.86, 0.92, 0.98), side: THREE.BackSide }),
  );
  horizonRing.position.y = 0.8;
  envScene.add(horizonRing);

  // Soft sunlit courtyard ground bounce hemisphere
  const groundBounce = new THREE.Mesh(
    new THREE.CircleGeometry(22, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.56, 0.46), side: THREE.DoubleSide }),
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -4.0;
  envScene.add(groundBounce);

  // Soft white daytime bounce cards for natural interior/window specular fill
  const dayCardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.35, 2.2) });
  [
    [12, 3.5, 12],
    [-12, 3.5, 10],
    [0, 3.2, -14],
    [14, 3.2, -6],
  ].forEach(([lx, ly, lz]) => {
    const card = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 8), dayCardMat);
    card.position.set(lx, ly, lz);
    envScene.add(card);
  });

  const envRT = pmrem.fromScene(envScene, 0.02);
  const envMap = envRT.texture;
  pmrem.dispose();

  // Dispose temporary envScene resources
  envScene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry.dispose();
      if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
      else m.material.dispose();
    }
  });

  // 2) Visible Night Sky Dome with smooth custom GLSL twilight gradient & Milky Way band
  const skyUniforms = {
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Bright sunny Indian morning sky: azure zenith -> clear blue mid -> warm sunlit horizon haze
        vec3 zenithCol = vec3(0.16, 0.47, 0.88);
        vec3 midCol = vec3(0.42, 0.72, 0.96);
        vec3 horizonCol = vec3(0.86, 0.93, 0.99);

        vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.28, h));
        col = mix(col, zenithCol, smoothstep(0.24, 0.88, h));

        // Realistic warm daylight solar atmospheric scattering & glowing sun halo
        vec3 sunDir = normalize(vec3(-0.46, 0.62, -0.64));
        float sDot = max(0.0, dot(d, sunDir));
        col += vec3(1.0, 0.91, 0.68) * pow(sDot, 8.0) * 0.32;
        col += vec3(1.0, 0.96, 0.82) * pow(sDot, 72.0) * 0.85;

        // Soft drifting sunlit white cumulus clouds
        if (d.y > 0.02) {
          vec2 cuv = d.xz / (d.y + 0.22) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
          float n1 = noise(cuv);
          float n2 = noise(cuv * 2.35 + vec2(3.1, 1.7));
          float cl = smoothstep(0.46, 0.76, n1 * 0.68 + n2 * 0.32);
          vec3 cloudCol = mix(vec3(0.86, 0.90, 0.96), vec3(1.0, 0.99, 0.95), smoothstep(0.48, 0.78, n1));
          col = mix(col, cloudCol, cl * 0.78 * smoothstep(0.02, 0.16, d.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(140, 48, 32), skyMat);

  // 3) Bright Daytime Sun Disc (reuses moonGroup slot cleanly)
  const moonGroup = new THREE.Group();
  const sunPos = new THREE.Vector3(-48, 66, -66);
  moonGroup.position.copy(sunPos);
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(4.8, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff8dc }),
  );
  moonGroup.add(sunDisc);
  const sunHalo = new THREE.Mesh(
    new THREE.SphereGeometry(8.5, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide,
    }),
  );
  moonGroup.add(sunHalo);

  // 4) Twinkling Shader Starfield (1100 stars on sky dome shell)
  const starCount = 1100;
  const starPos = new Float32Array(starCount * 3);
  const starColor = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);

  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(THREE.MathUtils.clamp(0.08 + Math.random() * 0.92, -1, 1));
    const r = 128 + (Math.random() - 0.5) * 8;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    // Subtle stellar temperature tints (blue-white / pure white / pale amber)
    const tint = Math.random();
    if (tint < 0.35) {
      starColor[i * 3] = 0.76; starColor[i * 3 + 1] = 0.86; starColor[i * 3 + 2] = 1.0;
    } else if (tint < 0.8) {
      starColor[i * 3] = 0.98; starColor[i * 3 + 1] = 0.98; starColor[i * 3 + 2] = 1.0;
    } else {
      starColor[i * 3] = 1.0; starColor[i * 3 + 1] = 0.88; starColor[i * 3 + 2] = 0.72;
    }
    starSize[i] = 1.6 + Math.pow(Math.random(), 2.2) * 4.5;
    starPhase[i] = Math.random() * Math.PI * 2;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));

  const starUniforms = { uTime: { value: 0 } };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.55 + 0.45 * sin(uTime * 2.1 + aPhase);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.8 + 0.35 * vTwinkle);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vColor, pow(glow, 1.8) * vTwinkle);
      }
    `,
  });
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.frustumCulled = false;
  starPoints.visible = false;

  return {
    envMap,
    skyDome,
    moonGroup,
    starPoints,
    update: (time: number) => {
      skyUniforms.uTime.value = time;
      starUniforms.uTime.value = time;
    },
    dispose: () => {
      envMap.dispose();
      envRT.dispose();
      skyDome.geometry.dispose();
      (skyDome.material as THREE.Material).dispose();
      sunDisc.geometry.dispose();
      (sunDisc.material as THREE.Material).dispose();
      sunHalo.geometry.dispose();
      (sunHalo.material as THREE.Material).dispose();
      starGeo.dispose();
      starMat.dispose();
    },
  };
}

/**
 * Creates a smooth GLSL Fresnel-softened additive Volumetric Light Cone mesh.
 * Cone apex is at (0, 0, 0) pointing downward along -Y (can be rotated to aim anywhere).
 */
export function createVolumetricBeam(
  topRadius: number,
  bottomRadius: number,
  height: number,
  color: number,
  opacity = 0.18,
  radialSegments = 28,
): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, height, radialSegments, 1, true);
  // Shift so apex sits at origin (0,0,0) and beam extends down to -height
  geo.translate(0, -height * 0.5, 0);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // Axial falloff (strong near emitter at vUv.y=1, smoothly fades to 0 at vUv.y=0)
        float axial = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
        // Fresnel edge softening so cone silhouette never looks harsh
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.75);
        // Subtle animated dust shimmer inside volumetric beam
        float shimmer = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 1.4 + vUv.x * 12.0);
        float alpha = axial * edge * uOpacity * shimmer;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  return { mesh, mat };
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  r: number;
  g: number;
  b: number;
}

/**
 * Unified GPU-friendly Particle System:
 * - Moonlit ambient dust motes across corridors & courtyard
 * - Golden pulsing fireflies around campus lawns & trees
 * - Hot billowing steam particles rising from the Indoor Samosa Canteen
 * - Dynamic spark bursts (Steel Tiffin impact, Key & Samosa pickups)
 */
export class CampusParticleSystem {
  public readonly group = new THREE.Group();

  private dustPoints: THREE.Points;
  private fireflyPoints: THREE.Points;
  private steamPoints: THREE.Points;
  private quality: 'low' | 'medium' | 'max' = 'max';
  private hadActiveBurst = false;

  private dustGeo: THREE.BufferGeometry;
  private dustMat: THREE.PointsMaterial;
  private dustBase: Float32Array;

  private fireflyGeo: THREE.BufferGeometry;
  private fireflyMat: THREE.ShaderMaterial;
  private fireflyBase: Float32Array;

  private steamGeo: THREE.BufferGeometry;
  private steamMat: THREE.PointsMaterial;
  private steamPhase: Float32Array;
  private steamPos: Float32Array;

  private readonly maxBurst = 140;
  private burstPool: BurstParticle[] = [];
  private burstGeo: THREE.BufferGeometry;
  private burstMat: THREE.PointsMaterial;
  private burstPositions: Float32Array;
  private burstColors: Float32Array;

  constructor(glowTex: THREE.CanvasTexture, steamTex: THREE.CanvasTexture) {
    // 1) Floating moonlit dust motes (420 particles)
    const dustCount = 420;
    const dustPos = new Float32Array(dustCount * 3);
    this.dustBase = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      const x = (Math.random() - 0.5) * 52;
      const y = 0.6 + Math.random() * 6.5;
      const z = (Math.random() - 0.5) * 50;
      dustPos[i * 3] = x; dustPos[i * 3 + 1] = y; dustPos[i * 3 + 2] = z;
      this.dustBase[i * 3] = x; this.dustBase[i * 3 + 1] = y; this.dustBase[i * 3 + 2] = z;
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    this.dustMat = new THREE.PointsMaterial({
      map: glowTex,
      size: 0.19,
      color: 0xb7d4ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.dustPoints = new THREE.Points(this.dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);

    // 2) Pulsing golden fireflies around trees & courtyard lawns (85 particles)
    const ffCount = 85;
    const ffPos = new Float32Array(ffCount * 3);
    const ffPhase = new Float32Array(ffCount);
    this.fireflyBase = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      const ring = Math.random();
      const ang = Math.random() * Math.PI * 2;
      const rad = ring < 0.35 ? 3 + Math.random() * 6 : 24 + Math.random() * 14;
      const x = Math.cos(ang) * rad;
      const y = 0.8 + Math.random() * 3.4;
      const z = ring < 0.35 ? 2 + Math.random() * 18 : Math.sin(ang) * rad;
      ffPos[i * 3] = x; ffPos[i * 3 + 1] = y; ffPos[i * 3 + 2] = z;
      this.fireflyBase[i * 3] = x; this.fireflyBase[i * 3 + 1] = y; this.fireflyBase[i * 3 + 2] = z;
      ffPhase[i] = Math.random() * Math.PI * 2;
    }
    this.fireflyGeo = new THREE.BufferGeometry();
    this.fireflyGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    this.fireflyGeo.setAttribute('aPhase', new THREE.BufferAttribute(ffPhase, 1));
    this.fireflyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTex: { value: glowTex },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.9 + aPhase) * 0.7;
          p.y += sin(uTime * 1.3 + aPhase * 1.7) * 0.45;
          p.z += cos(uTime * 0.8 + aPhase * 1.2) * 0.7;
          vAlpha = 0.25 + 0.75 * max(0.0, sin(uTime * 2.4 + aPhase * 3.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(24.0 / max(1.0, -mv.z), 3.0, 22.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uTex, gl_PointCoord);
          gl_FragColor = vec4(vec3(1.0, 0.85, 0.35), tex.a * vAlpha * 0.9);
        }
      `,
    });
    this.fireflyPoints = new THREE.Points(this.fireflyGeo, this.fireflyMat);
    this.fireflyPoints.frustumCulled = false;
    this.group.add(this.fireflyPoints);

    // 3) Hot Samosa Steam rising continuously inside Indoor Samosa Canteen (x=10.8, z=0.0)
    const steamCount = 65;
    this.steamPos = new Float32Array(steamCount * 3);
    this.steamPhase = new Float32Array(steamCount);
    for (let i = 0; i < steamCount; i++) {
      this.steamPhase[i] = Math.random();
      this.steamPos[i * 3] = 10.8 + (Math.random() - 0.5) * 2.8;
      this.steamPos[i * 3 + 1] = 1.25 + this.steamPhase[i] * 2.4;
      this.steamPos[i * 3 + 2] = 0.0 + (Math.random() - 0.5) * 0.9;
    }
    this.steamGeo = new THREE.BufferGeometry();
    this.steamGeo.setAttribute('position', new THREE.BufferAttribute(this.steamPos, 3));
    this.steamMat = new THREE.PointsMaterial({
      map: steamTex,
      size: 0.72,
      color: 0xfff5e4,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.steamPoints = new THREE.Points(this.steamGeo, this.steamMat);
    this.steamPoints.frustumCulled = false;
    this.group.add(this.steamPoints);

    // 4) Dynamic Burst Sparks (Steel Tiffin clang, Key / Samosa pickup bursts)
    this.burstPositions = new Float32Array(this.maxBurst * 3);
    this.burstColors = new Float32Array(this.maxBurst * 3);
    for (let i = 0; i < this.maxBurst; i++) {
      this.burstPositions[i * 3 + 1] = -999; // hidden below ground
    }
    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.burstPositions, 3));
    this.burstGeo.setAttribute('color', new THREE.BufferAttribute(this.burstColors, 3));
    this.burstMat = new THREE.PointsMaterial({
      map: glowTex,
      size: 0.28,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const burst = new THREE.Points(this.burstGeo, this.burstMat);
    burst.frustumCulled = false;
    this.group.add(burst);
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 24): void {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      if (this.burstPool.length >= this.maxBurst) this.burstPool.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 4.8;
      this.burstPool.push({
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 2.2 + Math.random() * 4.2,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.45,
        r: col.r,
        g: col.g,
        b: col.b,
      });
    }
  }

  public setQuality(q: 'low' | 'medium' | 'max'): void {
    this.quality = q;
    this.dustPoints.visible = q !== 'low';
    this.dustMat.opacity = q === 'max' ? 0.42 : 0.24;
    this.fireflyPoints.visible = q !== 'low';
    this.steamPoints.visible = true;
    this.steamMat.opacity = q === 'low' ? 0.2 : 0.32;
  }

  public update(dt: number, time: number): void {
    // Update drifting dust motes only on Max mode (huge CPU savings on Low/Medium)
    if (this.quality === 'max') {
      const dAttr = this.dustGeo.attributes.position as THREE.BufferAttribute;
      const dArr = dAttr.array as Float32Array;
      for (let i = 0; i < dArr.length; i += 3) {
        dArr[i] = this.dustBase[i] + Math.sin(time * 0.28 + i) * 0.8;
        dArr[i + 1] = this.dustBase[i + 1] + Math.sin(time * 0.42 + i * 0.5) * 0.38;
        dArr[i + 2] = this.dustBase[i + 2] + Math.cos(time * 0.25 + i * 0.7) * 0.8;
      }
      dAttr.needsUpdate = true;
    }

    // Update fireflies shader time when visible
    if (this.quality !== 'low') {
      this.fireflyMat.uniforms.uTime.value = time;
    }

    // Update rising Indoor Canteen Samosa steam (inside Right Wing at x=10.8, z=0.0)
    const sAttr = this.steamGeo.attributes.position as THREE.BufferAttribute;
    const sArr = sAttr.array as Float32Array;
    const stepStride = this.quality === 'low' ? 2 : 1;
    for (let i = 0; i < this.steamPhase.length; i += stepStride) {
      this.steamPhase[i] = (this.steamPhase[i] + dt * 0.34) % 1.0;
      const p = this.steamPhase[i];
      sArr[i * 3] = 10.8 + (Math.sin(i * 4.1) * 1.4) + Math.sin(time * 1.4 + i) * (0.25 + p * 0.35);
      sArr[i * 3 + 1] = 1.25 + p * 2.55;
      sArr[i * 3 + 2] = 0.0 + Math.cos(time * 1.1 + i) * (0.22 + p * 0.32);
    }
    sAttr.needsUpdate = true;

    // Update active impact/pickup spark bursts (skip GPU upload completely when idle!)
    const hasBursts = this.burstPool.length > 0;
    if (!hasBursts && !this.hadActiveBurst) return;

    for (let i = this.burstPool.length - 1; i >= 0; i--) {
      const b = this.burstPool[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.burstPool.splice(i, 1);
        continue;
      }
      b.vy -= 9.8 * dt;
      b.x += b.vx * dt;
      b.y = Math.max(0.06, b.y + b.vy * dt);
      b.z += b.vz * dt;
    }
    for (let i = 0; i < this.maxBurst; i++) {
      if (i < this.burstPool.length) {
        const b = this.burstPool[i];
        const fade = 1 - b.life / b.maxLife;
        this.burstPositions[i * 3] = b.x;
        this.burstPositions[i * 3 + 1] = b.y;
        this.burstPositions[i * 3 + 2] = b.z;
        this.burstColors[i * 3] = b.r * fade;
        this.burstColors[i * 3 + 1] = b.g * fade;
        this.burstColors[i * 3 + 2] = b.b * fade;
      } else {
        this.burstPositions[i * 3 + 1] = -999;
      }
    }
    (this.burstGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.hadActiveBurst = this.burstPool.length > 0;
  }

  public dispose(): void {
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.fireflyGeo.dispose();
    this.fireflyMat.dispose();
    this.steamGeo.dispose();
    this.steamMat.dispose();
    this.burstGeo.dispose();
    this.burstMat.dispose();
  }
}
