/**
 * lib/studio/primitives/code/builtin-sources.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * First-party code primitives.
 *
 * Each source runs inside the sandboxed iframe and must obey the seek contract:
 * `setup(api)` once, then `seek(t, api)` for every sampled frame. No network,
 * no wall clock, no unseeded randomness. The runtime supplies deterministic
 * `Date.now`, `performance.now` and `Math.random` shims.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { registerCodePrimitiveSource } from './sources';

const AURORA_SHADER = String.raw`
// Aurora — a deterministic WebGL background.
var gl = null;
var api = null;
var uTime = null;
var uRes = null;
var uColorA = null;
var uColorB = null;

function hexToRgb(hex) {
  var value = String(hex || '#6366f1').replace('#', '');
  if (value.length === 3) {
    value = value[0] + value[0] + value[1] + value[1] + value[2] + value[2];
  }
  var int = parseInt(value, 16);
  return [
    ((int >> 16) & 255) / 255,
    ((int >> 8) & 255) / 255,
    (int & 255) / 255,
  ];
}

function compile(type, source) {
  var shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'shader compile failed');
  }
  return shader;
}

window.setup = function (nextApi) {
  api = nextApi;
  gl = api.canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('WebGL is unavailable');

  var vertexSource =
    'attribute vec2 a_position;' +
    'void main() { gl_Position = vec4(a_position, 0.0, 1.0); }';

  var fragmentSource =
    'precision mediump float;' +
    'uniform vec2 u_res;' +
    'uniform float u_time;' +
    'uniform vec3 u_a;' +
    'uniform vec3 u_b;' +
    'float wave(vec2 uv, float t) {' +
    '  return sin(uv.x * 3.0 + t * 0.6) + sin(uv.y * 4.0 - t * 0.4) +' +
    '    sin((uv.x + uv.y) * 2.0 + t * 0.3);' +
    '}' +
    'void main() {' +
    '  vec2 uv = gl_FragCoord.xy / u_res;' +
    '  float n = wave(uv * 1.4, u_time);' +
    '  float m = wave(uv * 2.7 + 1.7, u_time * 1.3);' +
    '  float v = smoothstep(-2.0, 2.0, n * 0.6 + m * 0.4);' +
    '  vec3 col = mix(u_a, u_b, v);' +
    '  float vignette = smoothstep(0.95, 0.2, length(uv - 0.5));' +
    '  gl_FragColor = vec4(col * (0.35 + 0.65 * vignette), 1.0);' +
    '}';

  var program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
  }
  gl.useProgram(program);

  var buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  var position = gl.getAttribLocation(program, 'a_position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  uTime = gl.getUniformLocation(program, 'u_time');
  uRes = gl.getUniformLocation(program, 'u_res');
  uColorA = gl.getUniformLocation(program, 'u_a');
  uColorB = gl.getUniformLocation(program, 'u_b');

  var a = hexToRgb(api.vars.accent || '#4f46e5');
  var b = hexToRgb(api.vars.accent2 || '#22d3ee');
  gl.uniform3f(uColorA, a[0], a[1], a[2]);
  gl.uniform3f(uColorB, b[0], b[1], b[2]);
};

window.seek = function (t) {
  if (!gl || !api) return;
  gl.viewport(0, 0, api.width, api.height);
  gl.uniform2f(uRes, api.width, api.height);
  gl.uniform1f(uTime, t);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
};
`;

const KINETIC_TYPE = String.raw`
// Kinetic type — words rise into place with a restrained stagger.
var api = null;

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t) {
  var c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

window.setup = function (nextApi) {
  api = nextApi;
};

window.seek = function (t) {
  if (!api) return;
  var ctx = api.ctx;
  var width = api.width;
  var height = api.height;
  var accent = api.vars.accent || '#a5b4fc';
  var text = String(api.vars.text || 'Built for motion');
  var words = text.split(/\s+/).filter(Boolean);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(8, 11, 22, 1)';
  ctx.fillRect(0, 0, width, height);

  var fontSize = Math.max(24, Math.round(height * 0.12));
  ctx.font = '800 ' + fontSize + 'px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  var gap = fontSize * 0.18;
  var widths = words.map(function (word) {
    return ctx.measureText(word).width;
  });
  var total = widths.reduce(function (sum, value) {
    return sum + value;
  }, 0) + gap * Math.max(0, words.length - 1);

  var x = width / 2 - total / 2;
  var centerY = height * 0.5;
  var stagger = 0.16;
  var span = Math.max(0.6, words.length * stagger + 0.5);

  words.forEach(function (word, index) {
    var local = clamp01((t - index * stagger) / 0.7);
    var eased = easeOutCubic(local);
    var y = centerY + (1 - eased) * fontSize * 0.7;
    ctx.globalAlpha = eased;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(word, x + widths[index] / 2, y);
    x += widths[index] + gap;
  });

  var underline = clamp01((t - span) / 0.5);
  if (underline > 0) {
    ctx.globalAlpha = underline;
    ctx.fillStyle = accent;
    var railWidth = total * underline;
    ctx.fillRect(width / 2 - railWidth / 2, centerY + fontSize * 0.72, railWidth, 6);
  }
  ctx.globalAlpha = 1;
};
`;

const PARTICLE_INTRO = String.raw`
// Particle intro — a deterministic constellation that gathers into a mark.
var api = null;
var particles = [];

function hash(index) {
  var value = Math.sin(index * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

window.setup = function (nextApi) {
  api = nextApi;
  var count = Math.max(40, Math.min(220, Math.round(Number(api.vars.density) || 120)));
  particles = [];
  for (var index = 0; index < count; index += 1) {
    var angle = hash(index) * Math.PI * 2;
    var radius = 0.18 + hash(index + 7) * 0.42;
    particles.push({
      angle: angle,
      radius: radius,
      delay: hash(index + 13) * 0.35,
      size: 1.5 + hash(index + 21) * 3,
    });
  }
};

window.seek = function (t) {
  if (!api) return;
  var ctx = api.ctx;
  var width = api.width;
  var height = api.height;
  var accent = api.vars.accent || '#818cf8';
  var label = String(api.vars.wordmark || 'QEDA');

  ctx.clearRect(0, 0, width, height);
  var gradient = ctx.createRadialGradient(
    width / 2, height / 2, 0,
    width / 2, height / 2, Math.max(width, height) * 0.7,
  );
  gradient.addColorStop(0, 'rgba(30, 41, 59, 1)');
  gradient.addColorStop(1, 'rgba(2, 6, 23, 1)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  var progress = Math.min(1, t / 1.8);
  particles.forEach(function (particle, index) {
    var local = Math.max(0, Math.min(1, (progress - particle.delay) / (1 - particle.delay)));
    var eased = 1 - Math.pow(1 - local, 3);
    var orbit = particle.angle + t * (0.25 + particle.radius * 0.4);
    var distance = particle.radius * Math.min(width, height) * (1 - eased * 0.86);
    var x = width / 2 + Math.cos(orbit) * distance;
    var y = height / 2 + Math.sin(orbit) * distance;
    ctx.globalAlpha = 0.25 + eased * 0.75;
    ctx.fillStyle = index % 7 === 0 ? '#f8fafc' : accent;
    ctx.beginPath();
    ctx.arc(x, y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  });

  var reveal = Math.max(0, Math.min(1, (t - 1.2) / 0.8));
  if (reveal > 0) {
    ctx.globalAlpha = reveal;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 ' + Math.round(height * 0.16) + 'px Inter, system-ui, sans-serif';
    ctx.fillText(label, width / 2, height / 2);
  }
  ctx.globalAlpha = 1;
};
`;

export function registerBuiltinCodePrimitives(): void {
  registerCodePrimitiveSource('code/aurora', AURORA_SHADER);
  registerCodePrimitiveSource('code/kinetic-type', KINETIC_TYPE);
  registerCodePrimitiveSource('code/particle-intro', PARTICLE_INTRO);
}
