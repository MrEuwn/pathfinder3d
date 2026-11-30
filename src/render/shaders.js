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
uniform sampler2D uTypes;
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
uniform sampler2D uCost;
uniform float uLens;

vec3 palette(float t) {
  if (t < 0.5) return vec3(0.33, 0.50, 0.24);  // rumput
  if (t < 1.5) return vec3(0.79, 0.74, 0.53);  // pasir
  if (t < 2.5) return vec3(0.16, 0.31, 0.16);  // hutan
  if (t < 3.5) return vec3(0.35, 0.29, 0.19);  // rawa
  if (t < 4.5) return vec3(0.26, 0.55, 0.52);  // air dangkal
  if (t < 5.5) return vec3(0.08, 0.19, 0.32);  // air dalam
  if (t < 6.5) return vec3(0.45, 0.43, 0.41);  // tebing
  return vec3(0.15, 0.15, 0.17);               // penghalang buatan
}

void main() {
  vec2 c = floor((vWorld.xz + uHalf) / uCell);
  if (c.x < 0.0 || c.y < 0.0 || c.x > uSize - 1.0 || c.y > uSize - 1.0) discard;
  float t = floor(texture2D(uTypes, (c + 0.5) / uSize).r * 255.0 + 0.5);

  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;

  vec3 base = palette(t);

  if (uLens > 0.5) {
    // cost/500 -> stretch 100..500 so grass reads green and swamp reads red
    float ct = clamp((texture2D(uCost, (c + 0.5) / uSize).r - 0.2) / 0.8, 0.0, 1.0);
    bool blocked = (t > 4.5 && t < 5.5) || t > 5.5;
    vec3 heat = blocked ? vec3(0.10, 0.11, 0.13)
      : ct < 0.5 ? mix(vec3(0.16, 0.78, 0.30), vec3(0.95, 0.86, 0.18), ct / 0.5)
      : mix(vec3(0.95, 0.86, 0.18), vec3(0.92, 0.16, 0.10), (ct - 0.5) / 0.5);
    base = mix(base, heat, 0.85);
  }

  float grain = fract(sin(dot(c, vec2(41.7, 289.3))) * 43758.5453);
  base *= 0.93 + 0.14 * grain;
  base = mix(base, vec3(0.40, 0.39, 0.37), smoothstep(0.45, 0.9, 1.0 - n.y));

  float diff = max(dot(n, uSunDir), 0.0);
  // sky-dome fill so slopes still read when the sun is down
  vec3 fillCol = mix(uSkyColor, vec3(0.34, 0.44, 0.74), 0.45 + 0.55 * uNight);
  vec3 fill = fillCol * 0.38 * (0.55 + 0.45 * n.y);
  vec3 col = base * (uAmbient * mix(vec3(1.0), uSkyColor, 0.5) + fill + uSunColor * diff);
  float dist = length(vWorld.xz - cameraPosition.xz);
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(col, 1.0);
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
uniform float uSize;
uniform float uCell;
uniform float uHalf;
uniform float uTime;
uniform vec3 uSkyColor;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;

void main() {
  vec2 c = floor((vWorld.xz + uHalf) / uCell);
  bool inside = c.x >= 0.0 && c.y >= 0.0 && c.x <= uSize - 1.0 && c.y <= uSize - 1.0;
  float t = inside ? floor(texture2D(uTypes, (c + 0.5) / uSize).r * 255.0 + 0.5) : 5.0;
  bool shallow = t > 3.5 && t < 4.5;

  vec3 base = shallow ? vec3(0.22, 0.58, 0.56) : vec3(0.05, 0.17, 0.33);
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);
  base = mix(base, uSkyColor, fres * 0.55);
  float wave = sin(vWorld.x * 0.11 + uTime * 0.55) + 0.7 * sin(vWorld.z * 0.085 - uTime * 0.4);
  base += 0.022 * wave * (1.0 - 0.6 * uNight);
  base *= 0.75 + 0.35 * (1.0 - uNight);

  float dist = length(vWorld.xz - cameraPosition.xz);
  base = mix(base, uFogColor, smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(base, shallow ? 0.55 : 0.86);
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

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = mix(uHorizonColor, uSkyColor * 0.72, pow(clamp(d.y, 0.0, 1.0), 0.55));
  float glow = pow(max(dot(d, uSunDir), 0.0), 24.0) + 0.35 * pow(max(dot(d, uSunDir), 0.0), 4.0);
  col += uSunColor * glow * 0.9;
  float stars = step(0.9992, fract(sin(dot(d, vec3(12.3, 41.7, 7.1))) * 43758.5453));
  col += vec3(stars) * uNight * 0.9;
  gl_FragColor = vec4(col, 1.0);
}
`;
