// GLSL for the four custom materials. No texture files: everything is a data texture.
export const terrainVert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const terrainFrag = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform sampler2D uTypes;   // nearest: integer type id (water masks, obstacles)
uniform sampler2D uInfo;    // linear: R height, G moisture, B type, A cost
uniform sampler2D uCost;    // heatmap for the cost lens
uniform float uSize;
uniform float uCell;
uniform float uHalf;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uAmbient;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;
uniform float uLens;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  return 0.55 * vnoise(p) + 0.28 * vnoise(p * 2.03) + 0.17 * vnoise(p * 4.01);
}

void main() {
  vec2 uv = (vWorld.xz + uHalf) / (uSize * uCell);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard;

  vec4 info = texture2D(uInfo, uv);
  float h = info.r * 100.0 - 20.0;
  float moist = info.g;
  float t = floor(texture2D(uTypes, uv).r * 255.0 + 0.5);

  // smooth normals from the height field instead of the triangle facets
  vec2 tx = vec2(1.0 / uSize);
  float hR = texture2D(uInfo, uv + vec2(tx.x, 0.0)).r * 100.0 - 20.0;
  float hL = texture2D(uInfo, uv - vec2(tx.x, 0.0)).r * 100.0 - 20.0;
  float hD = texture2D(uInfo, uv + vec2(0.0, tx.y)).r * 100.0 - 20.0;
  float hU = texture2D(uInfo, uv - vec2(0.0, tx.y)).r * 100.0 - 20.0;
  vec3 n = normalize(vec3(hL - hR, 2.0 * uCell, hU - hD));

  float macro = fbm(vWorld.xz * 0.055);
  float micro = fbm(vWorld.xz * 0.85);
  n = normalize(n + vec3((micro - 0.5) * 0.12, 0.0, (macro - 0.5) * 0.10));
  float slope = 1.0 - n.y;

  vec3 sand   = vec3(0.80, 0.73, 0.51);
  vec3 grass  = vec3(0.27, 0.45, 0.19);
  vec3 forest = vec3(0.11, 0.25, 0.12);
  vec3 swamp  = vec3(0.28, 0.24, 0.15);
  vec3 rock   = vec3(0.41, 0.39, 0.37);

  vec3 col = mix(sand, grass, smoothstep(1.0, 3.2, h));
  col = mix(col, forest, smoothstep(0.40, 0.60, moist) * smoothstep(2.5, 6.0, h));
  col = mix(col, swamp, smoothstep(0.60, 0.74, moist) * (1.0 - smoothstep(2.0, 5.0, h)) * 0.9);
  col = mix(col, rock, smoothstep(0.30, 0.52, slope));

  if (t > 4.5 && t < 5.5) col = mix(col, vec3(0.09, 0.18, 0.32), 0.88);   // deep floor
  if (t > 3.5 && t < 4.5) col = mix(col, vec3(0.33, 0.50, 0.48), 0.55);   // shallow bed
  if (t > 6.5) col = mix(vec3(0.12, 0.12, 0.14), vec3(0.30), micro);       // painted obstacle

  // foam along the waterline masks the per-cell coastline stepping
  float shore = smoothstep(0.55, 0.0, abs(h));
  col = mix(col, vec3(0.88, 0.92, 0.94), shore * (0.25 + 0.35 * micro));

  // large tonal patches + fine grain
  col *= 0.84 + 0.24 * macro + 0.12 * micro;
  col += vec3(0.03, 0.02, 0.0) * smoothstep(0.55, 0.85, moist);

  if (uLens > 0.5) {
    float ct = clamp((texture2D(uCost, uv).r - 0.2) / 0.8, 0.0, 1.0);
    bool blocked = (t > 4.5 && t < 5.5) || t > 5.5;
    vec3 heat = blocked ? vec3(0.10, 0.11, 0.13)
      : ct < 0.5 ? mix(vec3(0.16, 0.78, 0.30), vec3(0.95, 0.86, 0.18), ct / 0.5)
      : mix(vec3(0.95, 0.86, 0.18), vec3(0.92, 0.16, 0.10), (ct - 0.5) / 0.5);
    col = mix(col, heat, 0.85);
  }

  vec3 viewDir = normalize(cameraPosition - vWorld);
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 fillCol = mix(uSkyColor, vec3(0.34, 0.44, 0.74), 0.45 + 0.55 * uNight);
  vec3 fill = fillCol * 0.38 * (0.55 + 0.45 * n.y);
  vec3 light = uAmbient * mix(vec3(1.0), uSkyColor, 0.5) + fill + uSunColor * diff;

  // wet sheen on swamp and along the waterline
  float wet = max(smoothstep(0.58, 0.76, moist) * (1.0 - smoothstep(2.0, 5.0, h)),
                  smoothstep(0.10, 0.0, abs(h)) * 0.8);
  float spec = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 40.0);

  vec3 outc = col * light + uSunColor * spec * wet * 0.35;
  outc *= smoothstep(-6.0, 6.0, h) * 0.35 + 0.65;   // cheap valley AO

  float dist = length(vWorld.xz - cameraPosition.xz);
  outc = mix(outc, uFogColor, smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(outc, 1.0);
}
`;

export const overlayVert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const overlayFrag = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform sampler2D uOverlay;
uniform float uSize;
uniform float uCell;
uniform float uHalf;
uniform float uTime;
uniform float uNight;
uniform float uCompare;
uniform vec3 uTint;

void main() {
  vec2 c = floor((vWorld.xz + uHalf) / uCell);
  if (c.x < 0.0 || c.y < 0.0 || c.x > uSize - 1.0 || c.y > uSize - 1.0) discard;

  vec4 s = texture2D(uOverlay, (c + 0.5) / uSize);
  float state = floor(s.r * 255.0 + 0.5);
  if (state < 0.5) discard;

  float order = s.g;
  float prog = s.b;

  // uCompare = 2: three algorithms on one map only reads if we draw just the paths
  if (uCompare > 1.5 && state < 2.5) discard;

  vec3 col;
  float alpha = 0.80 + 0.18 * uNight;

  if (state > 2.5) {
    float flow = 0.55 + 0.45 * sin(prog * 16.0 - uTime * 3.5);
    col = mix(vec3(1.0, 0.52, 0.10), uTint, 0.15 + 0.55 * min(uCompare, 1.0)) * (1.0 + 0.45 * flow);
    alpha = min(1.0, alpha + 0.15);
    if (uCompare > 1.5) alpha = 1.0;
  } else if (state > 1.5) {
    vec3 indigo = mix(vec3(0.16, 0.15, 0.58), vec3(0.52, 0.62, 1.0), order);
    col = mix(indigo, uTint, 0.18 + 0.62 * uCompare) * (0.65 + 0.55 * order);
    // stacking three layers would hide the map: keep compare-mode fills translucent
    alpha *= 1.0 - 0.6 * uCompare;
  } else {
    float pulse = 0.5 + 0.5 * sin(uTime * 6.0 + order * 6.2831);
    col = mix(vec3(1.0, 0.84, 0.20), uTint, 0.45 * uCompare) * (0.85 + 0.55 * pulse);
    alpha += 0.1;
  }
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

export const waterVert = /* glsl */ `
varying vec3 vWorld;
uniform float uTime;
void main() {
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  wp.y += 0.10 * sin(wp.x * 0.18 + uTime * 1.1) + 0.07 * sin(wp.z * 0.23 - uTime * 0.9);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const waterFrag = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform sampler2D uTypes;
uniform sampler2D uInfo;
uniform float uSize;
uniform float uCell;
uniform float uHalf;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSkyColor;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 uv = (vWorld.xz + uHalf) / (uSize * uCell);
  bool inside = uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0;
  float t = inside ? floor(texture2D(uTypes, uv).r * 255.0 + 0.5) : 5.0;
  float bed = inside ? texture2D(uInfo, uv).r * 100.0 - 20.0 : -20.0;
  float depth = clamp(-bed, 0.0, 12.0);

  // two rows of travelling ripples -> perturbed surface normal
  float r1 = sin(vWorld.x * 0.33 + uTime * 0.9) * cos(vWorld.z * 0.27 - uTime * 0.7);
  float r2 = sin(vWorld.x * 0.95 - uTime * 1.4) * cos(vWorld.z * 1.07 + uTime * 1.2);
  float r3 = sin((vWorld.x + vWorld.z) * 1.9 + uTime * 2.1);
  vec3 n = normalize(vec3(r1 * 0.10 + r2 * 0.05 + r3 * 0.02, 1.0, r2 * 0.08 + r3 * 0.02));

  vec3 deep = vec3(0.035, 0.13, 0.28);
  vec3 shelf = vec3(0.16, 0.52, 0.50);
  vec3 base = mix(deep, shelf, smoothstep(6.0, 0.4, depth));

  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(dot(v, n), 0.0, 1.0), 4.0);
  base = mix(base, uSkyColor, fres * 0.75);

  float spec = pow(max(dot(reflect(-uSunDir, n), v), 0.0), 90.0);
  base += uSunColor * spec * (0.55 + 0.9 * (1.0 - uNight));

  // foam where the water gets thin
  float foam = smoothstep(1.4, 0.05, depth) * (0.55 + 0.45 * sin(vWorld.x * 2.1 + vWorld.z * 1.7 + uTime * 2.4));
  base = mix(base, vec3(0.92, 0.96, 1.0), clamp(foam, 0.0, 0.55));
  base *= 0.94 + 0.12 * hash21(floor(vWorld.xz * 6.0));
  base *= 0.78 + 0.30 * (1.0 - uNight);

  float dist = length(vWorld.xz - cameraPosition.xz);
  base = mix(base, uFogColor, smoothstep(uFogNear, uFogFar, dist));
  float a = mix(0.55, 0.88, smoothstep(0.0, 8.0, depth)) + fres * 0.15;
  gl_FragColor = vec4(base, clamp(a, 0.0, 0.97));
}
`;

export const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const skyFrag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSkyColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  return 0.5 * vnoise(p) + 0.27 * vnoise(p * 2.07) + 0.15 * vnoise(p * 4.11) + 0.08 * vnoise(p * 8.2);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(uHorizonColor, uSkyColor * 0.72, pow(clamp(d.y, 0.0, 1.0), 0.55));

  // clouds: fBm sampled on a plane above the camera, drifting slowly
  vec2 cp = d.xz / max(d.y, 0.10) * 0.55 + vec2(uTime * 0.004, uTime * 0.0016);
  float c = fbm(cp * 1.6);
  float cloudMask = smoothstep(0.52, 0.86, c) * smoothstep(0.0, 0.22, d.y) * (1.0 - 0.85 * uNight);
  vec3 cloudCol = mix(vec3(0.72, 0.76, 0.82), vec3(1.0), smoothstep(0.55, 0.95, c));
  col = mix(col, cloudCol * (0.35 + 0.75 * (1.0 - uNight)), cloudMask * 0.75);

  float glow = pow(max(dot(d, uSunDir), 0.0), 24.0) + 0.35 * pow(max(dot(d, uSunDir), 0.0), 4.0);
  col += uSunColor * glow * 0.9;

  float stars = step(0.9992, hash21(floor(d.xz * 900.0))) * smoothstep(0.0, 0.3, d.y);
  col += vec3(stars) * uNight * 0.9;
  gl_FragColor = vec4(col, 1.0);
}
`;
