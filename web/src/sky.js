// Day/night sky dome, sun and moon lights, fog and stars driven by the real sun position.
import * as THREE from 'three';

const DAY_ZENITH = new THREE.Color(0x3d86d6), DAY_HORIZON = new THREE.Color(0xcfe6f6);
const DUSK_ZENITH = new THREE.Color(0x2c4a86), DUSK_HORIZON = new THREE.Color(0xf2a462);
const NIGHT_ZENITH = new THREE.Color(0x060b1c), NIGHT_HORIZON = new THREE.Color(0x1a2744);

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.uniforms = {
      zenith: { value: DAY_ZENITH.clone() }, horizon: { value: DAY_HORIZON.clone() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunGlow: { value: 1 },
    };
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 32, 16), // inside the camera far plane (the dome follows the camera)
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.uniforms,
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; uniform float sunGlow; varying vec3 vDir;
          void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, zenith, pow(h, 0.55));
            float s = max(dot(normalize(vDir), sunDir), 0.0);
            c += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.25) * sunGlow;
            if (vDir.y < 0.0) c = horizon * 0.85;
            gl_FragColor = vec4(c, 1.0); }`,
      }),
    );
    dome.renderOrder = -1;
    dome.frustumCulled = false;
    this.dome = dome;
    scene.add(dome);

    // stars
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 950;
      const s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * s * r, Math.abs(u) * r, Math.sin(a) * s * r], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b7a4a, 0.9);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.4;
    const sc = this.sun.shadow.camera;
    sc.left = -140; sc.right = 140; sc.top = 140; sc.bottom = -140; sc.near = 1; sc.far = 900;
    scene.add(this.sun, this.sun.target);
    this.moon = new THREE.DirectionalLight(0x9fb4ff, 0.0);
    scene.add(this.moon, this.moon.target);
    scene.fog = new THREE.Fog(DAY_HORIZON.clone(), 250, 1900);
    this.night = 0;
  }

  setShadows(size, range = 85) {
    this.sun.castShadow = size > 0;
    this.shadowSize = size || 1024;
    const sc = this.sun.shadow.camera;
    sc.left = -range; sc.right = range; sc.top = range; sc.bottom = -range; sc.updateProjectionMatrix();
    this.shadowRange = range;
    if (size > 0) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
  }

  /** Update for a sun azimuth/elevation (degrees) around the focus point. */
  update(azimuth, elevation, focus, camera) {
    const az = (azimuth * Math.PI) / 180, el = (elevation * Math.PI) / 180;
    // compass azimuth -> world: north = -z, east = +x
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.uniforms.sunDir.value.copy(dir);
    const day = THREE.MathUtils.smoothstep(elevation, -6, 8);
    const dusk = Math.max(0, 1 - Math.abs(elevation - 2) / 10) * (elevation > -8 ? 1 : 0);
    this.night = 1 - THREE.MathUtils.smoothstep(elevation, -10, 2);

    const z = NIGHT_ZENITH.clone().lerp(DAY_ZENITH, day).lerp(DUSK_ZENITH, dusk * 0.5);
    const h = NIGHT_HORIZON.clone().lerp(DAY_HORIZON, day).lerp(DUSK_HORIZON, dusk * 0.75);
    this.uniforms.zenith.value.copy(z);
    this.uniforms.horizon.value.copy(h);
    this.uniforms.sunGlow.value = elevation > -3 ? 1 : 0;
    this.scene.fog.color.copy(h);
    this.stars.material.opacity = this.night * 0.9;

    const sunUp = Math.max(0, Math.sin(el));
    this.sun.intensity = 2.4 * THREE.MathUtils.smoothstep(elevation, -2, 12) * (0.6 + 0.4 * sunUp);
    this.sun.color.setHSL(0.09, 0.6, 0.62 + 0.3 * Math.min(1, sunUp * 2));
    this.sun.visible = this.sun.intensity > 0.01;
    this.hemi.intensity = 0.45 + 0.9 * day;
    this.hemi.color.copy(z).lerp(new THREE.Color(0xffffff), 0.55);
    this.moon.intensity = 0.55 * this.night;

    const f = focus;
    // Snap the shadow camera to whole shadow-map texels in light space, so shadows stay
    // still instead of shimmering as you walk.
    const texel = (2 * (this.shadowRange || 85)) / (this.shadowSize || 1024);
    const L = dir.clone().normalize();
    const right = new THREE.Vector3().crossVectors(L, Math.abs(L.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, L);
    const a = f.dot(right), b = f.dot(up);
    const snapped = f.clone().addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(up, Math.round(b / texel) * texel - b);
    this.sun.position.copy(snapped).addScaledVector(L, 400);
    if (this.sun.position.y < 30) this.sun.position.y = 30;
    this.sun.target.position.copy(snapped);
    // snap the shadow frustum to texels so shadows do not shimmer while walking
    this.moon.position.set(f.x - 200, 300, f.z + 120);
    this.moon.target.position.copy(f);
    this.dome.position.copy(camera.position);
    this.stars.position.copy(camera.position);
  }
}
