// gl-engine.js — a small WebGL1 renderer written for this game.
// One shader family: lambert sun + hemisphere ambient + distance fog for
// solid geometry, plus sky-dome, animated water and emissive modes.
// Vertices are interleaved [x,y,z, nx,ny,nz, r,g,b].

import { matIdentity } from './math3d.js';

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
uniform mat4 uModel;
uniform mat4 uViewProj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  gl_Position = uViewProj * world;
}`;

const FRAG = `
precision mediump float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform vec3 uCameraPos;
uniform float uTime;
uniform float uMode;      // 0 lambert, 1 sky, 2 water, 3 emissive, 4 ghost
uniform float uAlpha;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform float uNight;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(uCameraPos - vWorld);
  float dist = length(uCameraPos - vWorld);
  vec3 color;
  float alpha = uAlpha;

  if (uMode > 0.5 && uMode < 1.5) {
    // Sky dome: vertical gradient with a warm sun glow and disc.
    vec3 dir = normalize(vWorld - uCameraPos);
    float h = clamp(dir.y, -0.08, 1.0);
    color = mix(uSkyHorizon, uSkyTop, pow(max(h, 0.0), 0.55));
    float sunAmount = max(dot(dir, normalize(uSunDir)), 0.0);
    color += uSunColor * (pow(sunAmount, 18.0) * 0.38 + pow(sunAmount, 220.0) * 0.85);
    color += uSunColor * smoothstep(0.9993, 0.9997, sunAmount) * 1.6;
    if (uNight > 0.5) {
      // Star field: hashed cells on the dome, fading toward the horizon,
      // plus a pale moon disc where the key light sits.
      vec2 sp = vec2(atan(dir.z, dir.x) * 46.0, dir.y * 110.0);
      vec2 cell = floor(sp);
      vec2 cellUv = fract(sp) - 0.5;
      float star = step(0.994, hash(cell)) * smoothstep(0.42, 0.05, length(cellUv))
        * smoothstep(0.04, 0.35, dir.y);
      float twinkle = 0.75 + 0.25 * sin(uTime * 2.7 + hash(cell + 7.0) * 40.0);
      color += vec3(0.85, 0.90, 1.0) * star * twinkle * 0.9;
      color += vec3(0.82, 0.87, 0.98) * smoothstep(0.99955, 0.99985, sunAmount) * 1.35;
      color += vec3(0.45, 0.52, 0.75) * pow(sunAmount, 90.0) * 0.35;
    }
    gl_FragColor = vec4(color, 1.0);
    return;
  }

  if (uMode > 1.5 && uMode < 2.5) {
    // Water: layered moving sparkle, fresnel toward the horizon colour.
    vec2 p = vWorld.xz * 0.028;
    float w1 = hash(floor(p + vec2(uTime * 0.55, uTime * 0.22)));
    float w2 = hash(floor(p * 2.7 - vec2(uTime * 0.8, 0.0)));
    float sparkle = smoothstep(0.93, 1.0, w1 * 0.6 + w2 * 0.55);
    float fresnel = pow(1.0 - max(viewDir.y, 0.0), 2.0);
    vec3 deep = vColor;
    vec3 shallow = mix(vColor, uSkyHorizon, 0.55);
    color = mix(deep, shallow, fresnel * 0.8);
    color += uSunColor * sparkle * 0.34;
    vec3 halfDir = normalize(normalize(uSunDir) + viewDir);
    color += uSunColor * pow(max(dot(n, halfDir), 0.0), 90.0) * 0.9;
  } else if (uMode > 2.5 && uMode < 3.5) {
    color = vColor; // emissive: rings, lamps, beacons' cores
  } else {
    float diff = max(dot(n, normalize(uSunDir)), 0.0);
    vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
    color = vColor * (ambient + uSunColor * diff);
    // gentle specular sheen so painted metal and canopy glass catch the sun
    vec3 halfDir = normalize(normalize(uSunDir) + viewDir);
    color += uSunColor * pow(max(dot(n, halfDir), 0.0), 42.0) * 0.16;
    if (uMode > 3.5) alpha = uAlpha; // ghost: translucent, still lit
  }

  float fog = smoothstep(uFogRange.x, uFogRange.y, dist);
  color = mix(color, uFogColor, fog);
  gl_FragColor = vec4(color, alpha);
}`;

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false })
      || canvas.getContext('experimental-webgl');
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.program = this.buildProgram(VERT, FRAG);
    this.attribs = {
      pos: gl.getAttribLocation(this.program, 'aPos'),
      normal: gl.getAttribLocation(this.program, 'aNormal'),
      color: gl.getAttribLocation(this.program, 'aColor'),
    };
    this.uniforms = {};
    for (const name of ['uModel', 'uViewProj', 'uSunDir', 'uSunColor', 'uSkyAmbient',
      'uGroundAmbient', 'uFogColor', 'uFogRange', 'uCameraPos', 'uTime', 'uMode',
      'uAlpha', 'uSkyTop', 'uSkyHorizon', 'uNight']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    this.viewProj = matIdentity();
    this.cameraPos = { x: 0, y: 0, z: 0 };
    this.time = 0;
    this.resize();
  }

  buildProgram(vertSrc, fragSrc) {
    const gl = this.gl;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error('Shader failed: ' + gl.getShaderInfoLog(sh));
      }
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link failed: ' + gl.getProgramInfoLog(prog));
    }
    return prog;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (this.gl.canvas.width !== w || this.gl.canvas.height !== h) {
      this.gl.canvas.width = w;
      this.gl.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this.aspect = w / h;
  }

  // Upload a Float32Array of interleaved vertices; returns a drawable mesh.
  upload(vertices) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    return { buffer, count: vertices.length / 9 };
  }

  // Dynamic mesh (particles): fixed capacity, rewritten each frame.
  uploadDynamic(capacityVerts) {
    const gl = this.gl;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, capacityVerts * 9 * 4, gl.DYNAMIC_DRAW);
    return { buffer, count: 0, capacity: capacityVerts };
  }
  rewriteDynamic(mesh, vertices) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
    mesh.count = vertices.length / 9;
  }

  beginFrame(viewProj, cameraPos, palette, time) {
    const gl = this.gl;
    this.viewProj = viewProj;
    this.cameraPos = cameraPos;
    this.time = time;
    gl.clearColor(palette.fog[0], palette.fog[1], palette.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);
    const u = this.uniforms;
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniform3f(u.uCameraPos, cameraPos.x, cameraPos.y, cameraPos.z);
    gl.uniform3fv(u.uSunDir, palette.sunDir);
    gl.uniform3fv(u.uSunColor, palette.sunColor);
    gl.uniform3fv(u.uSkyAmbient, palette.skyAmbient);
    gl.uniform3fv(u.uGroundAmbient, palette.groundAmbient);
    gl.uniform3fv(u.uFogColor, palette.fog);
    gl.uniform2f(u.uFogRange, palette.fogNear, palette.fogFar);
    gl.uniform3fv(u.uSkyTop, palette.skyTop);
    gl.uniform3fv(u.uSkyHorizon, palette.skyHorizon);
    gl.uniform1f(u.uNight, palette.night || 0);
    gl.uniform1f(u.uTime, time);
  }

  draw(mesh, model, mode = 0, alpha = 1) {
    if (!mesh || mesh.count === 0) return;
    const gl = this.gl;
    gl.uniformMatrix4fv(this.uniforms.uModel, false, model);
    gl.uniform1f(this.uniforms.uMode, mode);
    gl.uniform1f(this.uniforms.uAlpha, alpha);
    if (alpha < 1) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    const stride = 9 * 4;
    gl.enableVertexAttribArray(this.attribs.pos);
    gl.vertexAttribPointer(this.attribs.pos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.attribs.normal);
    gl.vertexAttribPointer(this.attribs.normal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(this.attribs.color);
    gl.vertexAttribPointer(this.attribs.color, 3, gl.FLOAT, false, stride, 24);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (alpha < 1) {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
  }
}

export const MODE = { LIT: 0, SKY: 1, WATER: 2, EMISSIVE: 3, GHOST: 4 };
