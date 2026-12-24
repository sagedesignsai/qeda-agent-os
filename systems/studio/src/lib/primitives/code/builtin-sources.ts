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

const DIFF_BEFORE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="b" x2="1" y2="1"><stop stop-color="#111827"/><stop offset="1" stop-color="#334155"/></linearGradient></defs><rect width="1280" height="720" fill="url(#b)"/><rect x="100" y="84" width="1080" height="552" rx="28" fill="#0b1020" stroke="#64748b" stroke-width="4"/><rect x="100" y="84" width="1080" height="58" rx="28" fill="#1e293b"/><circle cx="138" cy="113" r="8" fill="#fb7185"/><circle cx="166" cy="113" r="8" fill="#fbbf24"/><circle cx="194" cy="113" r="8" fill="#34d399"/><rect x="160" y="194" width="360" height="30" rx="15" fill="#64748b"/><rect x="160" y="258" width="620" height="18" rx="9" fill="#475569"/><rect x="160" y="296" width="520" height="18" rx="9" fill="#475569"/><rect x="160" y="384" width="420" height="140" rx="20" fill="#1e293b"/><rect x="620" y="384" width="420" height="140" rx="20" fill="#1e293b"/></svg>`;
const DIFF_AFTER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#172554"/><stop offset="1" stop-color="#155e75"/></linearGradient></defs><rect width="1280" height="720" fill="url(#a)"/><rect x="100" y="84" width="1080" height="552" rx="28" fill="#071525" stroke="#22d3ee" stroke-width="4"/><rect x="100" y="84" width="1080" height="58" rx="28" fill="#0f2943"/><circle cx="138" cy="113" r="8" fill="#fb7185"/><circle cx="166" cy="113" r="8" fill="#fbbf24"/><circle cx="194" cy="113" r="8" fill="#34d399"/><rect x="160" y="194" width="460" height="30" rx="15" fill="#67e8f9"/><rect x="160" y="258" width="620" height="18" rx="9" fill="#94a3b8"/><rect x="160" y="296" width="520" height="18" rx="9" fill="#94a3b8"/><rect x="160" y="384" width="420" height="140" rx="20" fill="#164e63"/><rect x="620" y="384" width="420" height="140" rx="20" fill="#164e63"/><circle cx="1000" cy="208" r="34" fill="#22d3ee"/><path d="m984 208 11 11 22-24" fill="none" stroke="#082f49" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const DEVICE_SCREEN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 840"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#312e81"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs><rect width="420" height="840" fill="url(#s)"/><circle cx="350" cy="120" r="92" fill="#22d3ee" opacity=".34"/><rect x="42" y="180" width="336" height="38" rx="19" fill="#c4b5fd"/><rect x="42" y="254" width="250" height="18" rx="9" fill="#94a3b8"/><rect x="42" y="292" width="290" height="18" rx="9" fill="#64748b"/><rect x="32" y="380" width="356" height="220" rx="24" fill="#1e293b" stroke="#818cf8" stroke-width="3"/><rect x="54" y="622" width="312" height="128" rx="22" fill="#0e7490"/><circle cx="92" cy="682" r="20" fill="#a5f3fc"/><rect x="130" y="668" width="190" height="12" rx="6" fill="#cffafe"/><rect x="130" y="694" width="140" height="10" rx="5" fill="#67e8f9"/></svg>`;

function svgDataUrl(source: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

const DIFF_REVEAL = String.raw`
var api = null;
function clamp01(value) { return Math.max(0, Math.min(1, value)); }
window.setup = function (nextApi) { api = nextApi; };
window.seek = function (t) {
  if (!api) return;
  var ctx = api.ctx, w = api.width, h = api.height;
  var before = api.files['before.svg'], after = api.frame || api.files['after.svg'];
  var progress = clamp01(t / Math.max(0.1, (Number(api.vars.durationMs) || 3200) / 1000));
  var x = w * progress;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(before, 0, 0, w, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, x, h); ctx.clip();
  ctx.drawImage(after, 0, 0, w, h);
  ctx.restore();
  ctx.fillStyle = api.vars.accent || '#22d3ee';
  ctx.fillRect(x - 2, 0, 4, h);
  ctx.font = '700 ' + Math.max(16, Math.round(h * 0.026)) + 'px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(2, 6, 23, .78)';
  ctx.fillRect(24, 24, 116, 34); ctx.fillRect(w - 140, 24, 116, 34);
  ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left'; ctx.fillText('BEFORE', 38, 32);
  ctx.textAlign = 'right'; ctx.fillText('AFTER', w - 38, 32);
};
`;

const DEVICE_TURNTABLE = String.raw`
var api = null;
var gl = null, program = null, buffer = null, texture = null;
var positionLocation, uvLocation, screenLocation, lightLocation, matrixLocation, samplerLocation, uvRectLocation;
function compile(type, source) {
  var shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'device shader compile failed');
  return shader;
}
function multiply(a, b) {
  var out = new Float32Array(16);
  for (var c = 0; c < 4; c += 1) for (var r = 0; r < 4; r += 1) {
    out[c*4+r] = a[r] * b[c*4] + a[4+r] * b[c*4+1] + a[8+r] * b[c*4+2] + a[12+r] * b[c*4+3];
  }
  return out;
}
function addQuad(data, points, brightness, screen) {
  var uv = [[0,0],[1,0],[1,1],[0,1]], order = [0,1,2,0,2,3];
  order.forEach(function (index) {
    data.push(points[index][0], points[index][1], points[index][2], uv[index][0], uv[index][1], brightness, screen);
  });
}
function cubeGeometry() {
  var data = [], x=.48, y=.92, z=.075;
  addQuad(data,[[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]],.82,0);
  addQuad(data,[[x,-y,-z],[-x,-y,-z],[-x,y,-z],[x,y,-z]],.34,0);
  addQuad(data,[[-x,-y,-z],[-x,-y,z],[-x,y,z],[-x,y,-z]],.52,0);
  addQuad(data,[[x,-y,z],[x,-y,-z],[x,y,-z],[x,y,z]],.45,0);
  addQuad(data,[[-x,y,z],[x,y,z],[x,y,-z],[-x,y,-z]],.62,0);
  addQuad(data,[[-x,-y,-z],[x,-y,-z],[x,-y,z],[-x,-y,z]],.42,0);
  addQuad(data,[[-.405,-.78,.077],[.405,-.78,.077],[.405,.78,.077],[-.405,.78,.077]],1,1);
  return new Float32Array(data);
}
window.setup = function (nextApi) {
  api = nextApi;
  gl = api.canvas.getContext('webgl', { alpha:true, antialias:true, preserveDrawingBuffer:true });
  if (!gl) throw new Error('WebGL is unavailable');
  var vertex = 'attribute vec3 a_position; attribute vec2 a_uv; attribute float a_light; attribute float a_screen; uniform mat4 u_mvp; varying vec2 v_uv; varying float v_light; varying float v_screen; void main(){ gl_Position=u_mvp*vec4(a_position,1.0); v_uv=a_uv; v_light=a_light; v_screen=a_screen; }';
  var fragment = 'precision mediump float; uniform sampler2D u_texture; uniform vec4 u_uvRect; varying vec2 v_uv; varying float v_light; varying float v_screen; void main(){ vec4 color=vec4(0.025,0.035,0.06,1.0); if(v_screen>0.5){ vec2 uv=u_uvRect.xy+v_uv*u_uvRect.zw; color=texture2D(u_texture,uv); vec2 q=abs(v_uv-0.5); if(max(q.x,q.y)>.48 && length(max(q-vec2(.40),0.0))>.075) discard; } gl_FragColor=vec4(color.rgb*v_light,color.a); }';
  program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'device shader link failed');
  gl.useProgram(program);
  positionLocation=gl.getAttribLocation(program,'a_position'); uvLocation=gl.getAttribLocation(program,'a_uv');
  lightLocation=gl.getAttribLocation(program,'a_light'); screenLocation=gl.getAttribLocation(program,'a_screen');
  matrixLocation=gl.getUniformLocation(program,'u_mvp'); samplerLocation=gl.getUniformLocation(program,'u_texture');
  uvRectLocation=gl.getUniformLocation(program,'u_uvRect');
  buffer=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.bufferData(gl.ARRAY_BUFFER,cubeGeometry(),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(positionLocation); gl.vertexAttribPointer(positionLocation,3,gl.FLOAT,false,28,0);
  gl.enableVertexAttribArray(uvLocation); gl.vertexAttribPointer(uvLocation,2,gl.FLOAT,false,28,12);
  gl.enableVertexAttribArray(lightLocation); gl.vertexAttribPointer(lightLocation,1,gl.FLOAT,false,28,20);
  gl.enableVertexAttribArray(screenLocation); gl.vertexAttribPointer(screenLocation,1,gl.FLOAT,false,28,24);
  texture=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.uniform1i(samplerLocation,0); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
};
window.seek = function (t) {
  if (!api || !gl) return;
  var w = api.width, h = api.height;
  var screen = api.frame || api.files['device-screen.svg'];
  var angle = t * (Number(api.vars.speed) || 0.65);
  var aspect=w/h, f=1.8, near=.1, far=100;
  var projection=new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)/(near-far),-1, 0,0,(2*far*near)/(near-far),0]);
  var c=Math.cos(angle), s=Math.sin(angle), tilt=Math.cos(.08), tiltS=Math.sin(.08);
  var rotateY=new Float32Array([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]);
  var rotateX=new Float32Array([1,0,0,0, 0,tilt,tiltS,0, 0,-tiltS,tilt,0, 0,0,0,1]);
  var translate=new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,-3.1,1]);
  var mvp=multiply(projection,multiply(translate,multiply(rotateY,rotateX)));
  gl.viewport(0,0,w,h); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(matrixLocation,false,mvp);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texture);
  var iw=screen.videoWidth||screen.naturalWidth||screen.width, ih=screen.videoHeight||screen.naturalHeight||screen.height;
  var imageAspect=iw/Math.max(1,ih), screenAspect=.81/1.56, ux=0, uy=0, uw=1, uh=1;
  if(imageAspect>screenAspect){ uw=screenAspect/imageAspect; ux=(1-uw)/2; }
  else { uh=imageAspect/screenAspect; uy=(1-uh)/2; }
  gl.uniform4f(uvRectLocation,ux,uy,uw,uh);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,screen);
  gl.drawArrays(gl.TRIANGLES,0,42);
};
`;

export function registerBuiltinCodePrimitives(): void {
  registerCodePrimitiveSource('code/aurora', AURORA_SHADER);
  registerCodePrimitiveSource('code/kinetic-type', KINETIC_TYPE);
  registerCodePrimitiveSource('code/particle-intro', PARTICLE_INTRO);
  registerCodePrimitiveSource('code/diff-reveal', DIFF_REVEAL, {
    'before.svg': svgDataUrl(DIFF_BEFORE),
    'after.svg': svgDataUrl(DIFF_AFTER),
  });
  registerCodePrimitiveSource('code/device-turntable', DEVICE_TURNTABLE, {
    'device-screen.svg': svgDataUrl(DEVICE_SCREEN),
  });
}
