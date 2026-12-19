import * as THREE from 'three';

/** Lightweight glass impression: a translucent shell around a luminous, shaded core. */
export function createCrystalBall() {
  const shellMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: {tint: {value: new THREE.Color()}, opacity: {value: 1}, glow: {value: .85}},
    vertexShader: `
      varying vec3 surfaceNormal;
      varying vec3 eyeDirection;
      void main() {
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        surfaceNormal = normalize(normalMatrix * normal);
        eyeDirection = -point.xyz;
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader: `
      uniform vec3 tint;
      uniform float opacity;
      uniform float glow;
      varying vec3 surfaceNormal;
      varying vec3 eyeDirection;
      void main() {
        vec3 n = normalize(surfaceNormal);
        vec3 v = normalize(eyeDirection);
        float facing = max(dot(n, v), 0.0);
        float rim = pow(1.0 - facing, 2.8);
        vec3 key = normalize(vec3(-0.55, 0.8, 0.85));
        vec3 fill = normalize(vec3(0.8, 0.3, 0.35));
        float highlight = pow(max(dot(n, normalize(key + v)), 0.0), 100.0);
        float reflection = pow(max(dot(n, normalize(fill + v)), 0.0), 48.0);
        vec3 color = mix(tint, vec3(1.0), 0.18) * (0.65 + rim * 0.35);
        color = mix(color, vec3(1.0), min(1.0, highlight + reflection * 0.6));
        float alpha = (0.06 + rim * (0.5 + min(glow, 1.5) * 0.13)
          + highlight * 0.86 + reflection * 0.38) * opacity;
        gl_FragColor = vec4(color, min(alpha, 0.95));
        #include <colorspace_fragment>
      }`,
  });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(.083, 40, 28), shellMaterial);
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(.051, 28, 20), new THREE.MeshStandardMaterial({
    color: '#bda0ff', emissive: '#bda0ff', emissiveIntensity: .65,
    roughness: .3, metalness: .05, transparent: true, depthWrite: false,
  }));
  nucleus.renderOrder = 1;
  shell.renderOrder = 3;
  shell.add(nucleus);
  const positions = new Float32Array(28 * 3);
  for (let i = 0; i < 28; i++) {
    const y = 1 - 2 * (i + .5) / 28;
    const angle = i * 2.399963;
    const radius = .061 + (i % 3) * .004;
    positions.set([Math.cos(angle) * Math.sqrt(1 - y * y) * radius, y * radius,
      Math.sin(angle) * Math.sqrt(1 - y * y) * radius], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const dust = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#ffffff', size: .007, transparent: true, opacity: .55, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  dust.renderOrder = 2;
  shell.add(dust);
  return {shell, nucleus, dust};
}
