"use strict";
// 3D 프랙탈 나무 생성기 — WebGL 1.0
// 32220133 고세중

// ---------- 4x4 행렬 (열 우선, MV.js flatten 결과와 같은 배치) ----------
function mat4() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
function mult(a, b) {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[c * 4 + k];
      r[c * 4 + row] = s;
    }
  return r;
}
function translate(x, y, z) { const m = mat4(); m[12] = x; m[13] = y; m[14] = z; return m; }
function scale(x, y, z) { const m = mat4(); m[0] = x; m[5] = y; m[10] = z; return m; }
function rotateY(deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), m = mat4();
  m[0] = c; m[8] = s; m[2] = -s; m[10] = c; return m;
}
function rotateZ(deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), m = mat4();
  m[0] = c; m[4] = -s; m[1] = s; m[5] = c; return m;
}
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy * Math.PI / 360), m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1;
  m[14] = 2 * far * near / (near - far); return m;
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function normalize(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function lookAt(eye, at, up) {
  const n = normalize(sub(eye, at)), u = normalize(cross(up, n)), v = cross(n, u), m = mat4();
  m[0] = u[0]; m[4] = u[1]; m[8] = u[2];  m[12] = -dot(u, eye);
  m[1] = v[0]; m[5] = v[1]; m[9] = v[2];  m[13] = -dot(v, eye);
  m[2] = n[0]; m[6] = n[1]; m[10] = n[2]; m[14] = -dot(n, eye);
  return m;
}
function xform(m, p) {
  return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
          m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
          m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
}

// ---------- 단위 큐브: 강의 06장 colorCube와 같은 꼭짓점 번호·quad 순서, 단 y는 0~1 (가지가 +y로 뻗음) ----------
const CUBE = [[-.5, 0, .5], [-.5, 1, .5], [.5, 1, .5], [.5, 0, .5],
              [-.5, 0, -.5], [-.5, 1, -.5], [.5, 1, -.5], [.5, 0, -.5]];
const QUADS = [[0, 3, 2, 1], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5], [4, 5, 6, 7], [0, 1, 5, 4]];
const THICK = 0.12;            // 줄기 두께 (길이 1 기준)
const MAX_BRANCHES = 20000;    // 총 가지 수 상한

function countBranches(depth, b) { let n = 0, p = 1; for (let i = 0; i <= depth; i++) { n += p; p *= b; } return n; }
function maxDepthFor(b) { let d = 7; while (d > 0 && countBranches(d, b) > MAX_BRANCHES) d--; return d; }

// 재귀로 모든 가지의 정점을 CPU에서 계산해 배열 하나에 모은다.
// p = { depth, angle, ratio, branches, stem:[r,g,b], tip:[r,g,b] }
function buildTree(p) {
  const n = countBranches(p.depth, p.branches);
  const tris = new Float32Array(n * 36 * 9);   // 위치3 + 법선3 + 색3
  const lines = new Float32Array(n * 2 * 6);   // 위치3 + 색3
  let ti = 0, li = 0, maxY = 1;
  let M = mat4();
  const stack = [];
  const twist = 180 / p.branches;  // 단계마다 자식 방향을 엇갈리게 돌려 평면 나무가 되는 것을 막음

  function color(level) {
    const t = p.depth ? level / p.depth : 0;
    return [0, 1, 2].map(i => p.stem[i] * (1 - t) + p.tip[i] * t);  // mix(stem, tip, t)
  }

  function branch(depth, level) {
    const c = color(level);
    // 1) 현재 가지 그리기: 단위 큐브를 두께만큼 줄여 현재 변환 M을 적용
    const v = CUBE.map(q => xform(mult(M, scale(THICK, 1, THICK)), q));
    for (const [a, b, cc, d] of QUADS) {
      const nrm = normalize(cross(sub(v[b], v[a]), sub(v[cc], v[b])));  // 강의 08장 quad: cross(b−a, c−b)
      for (const k of [a, b, cc, a, cc, d]) { tris.set(v[k], ti); tris.set(nrm, ti + 3); tris.set(c, ti + 6); ti += 9; }
    }
    const s = xform(M, [0, 0, 0]), e = xform(M, [0, 1, 0]);
    lines.set(s, li); lines.set(c, li + 3); lines.set(e, li + 6); lines.set(c, li + 9); li += 12;
    if (e[1] > maxY) maxY = e[1];

    if (depth === 0) return;               // 종료 조건 (divideTriangle의 count === 0 과 같은 구조)
    M = mult(M, translate(0, 1, 0));       // 2) 가지 끝으로 이동
    for (let i = 0; i < p.branches; i++) {
      stack.push(M);                       // 부모 변환 저장
      M = mult(M, rotateY(360 * i / p.branches + twist * level));  // 3) 방향을 나눔
      M = mult(M, rotateZ(p.angle));                               //    벌어짐 각도
      M = mult(M, scale(p.ratio, p.ratio, p.ratio));               // 4) 길이·두께 축소
      branch(depth - 1, level + 1);        // 5) 자식에 같은 과정 반복
      M = stack.pop();                     // 부모 변환 복원
    }
  }
  branch(p.depth, 0);
  return { tris, lines, n, maxY, triVerts: ti / 9, lineVerts: li / 6 };
}

// 행렬 곱 순서가 맞는지 확인하는 자체 검사 (콘솔과 통계 패널에 결과 표시)
function selfTest() {
  const ok = [];
  ok.push(countBranches(6, 4) === 5461 && countBranches(7, 4) === 21845 && maxDepthFor(4) === 6 && maxDepthFor(3) === 7);
  const t = buildTree({ depth: 1, angle: 30, ratio: 0.7, branches: 3, stem: [0, 0, 0], tip: [1, 1, 1] });
  ok.push(t.n === 4 && t.lineVerts === 8 && t.triVerts === 4 * 36);
  for (let k = 1; k < 4; k++) {
    const s = t.lines.subarray(k * 12, k * 12 + 3), e = t.lines.subarray(k * 12 + 6, k * 12 + 9);
    const d = sub(e, s), len = Math.hypot(d[0], d[1], d[2]);
    ok.push(Math.hypot(s[0], s[1] - 1, s[2]) < 1e-5);                              // 자식은 부모 끝(0,1,0)에서 시작
    ok.push(Math.abs(len - 0.7) < 1e-5);                                            // 길이 = 비율
    ok.push(Math.abs(Math.acos(d[1] / len) * 180 / Math.PI - 30) < 1e-3);           // 수직과 이루는 각 = 가지 각도
  }
  // 모든 면 법선이 바깥(외향)을 향함: 법선 · (면 중심 − 큐브 중심) > 0
  for (let f = 0; f < 6; f++) {
    const o = f * 6 * 9, center = [0, 0, 0];
    for (let k = 0; k < 6; k++) for (let j = 0; j < 3; j++) center[j] += t.tris[o + k * 9 + j] / 6;
    ok.push(dot(t.tris.subarray(o + 3, o + 6), sub(center, [0, 0.5, 0])) > 0);
  }
  const pass = ok.every(Boolean);
  console.assert(pass, "selfTest failed", ok);
  return pass;
}

// ---------- WebGL ----------
// 강의 08장 '단편 조명 shader'와 같은 구조 (수정 Phong 모델, 단편별 shading)
const VS = `
attribute vec3 vPosition; attribute vec3 vNormal; attribute vec3 vColor;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform vec4 lightPosition;           // 카메라 좌표계에 고정된 광원
varying vec3 N, L, E, fColor;
void main() {
  vec3 pos = (modelViewMatrix * vec4(vPosition, 1.0)).xyz;
  L = normalize(lightPosition.xyz - pos);
  E = -pos;
  N = normalize((modelViewMatrix * vec4(vNormal, 0.0)).xyz);   // w = 0: 벡터이므로 이동은 적용 안 됨
  fColor = vColor;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPosition, 1.0);
}`;
const FS = `
precision mediump float;
uniform bool lighting;
uniform vec4 lightAmbient, lightDiffuse, lightSpecular;
uniform float shininess;
varying vec3 N, L, E, fColor;
void main() {
  if (!lighting) { gl_FragColor = vec4(fColor, 1.0); return; }
  vec4 material = vec4(fColor, 1.0);      // 물질의 주변광·확산 계수 = 정점 색
  vec3 NN = normalize(N), LL = normalize(L);
  vec3 H = normalize(LL + normalize(E));  // 중간 벡터 h = (l + v) / |l + v|
  vec4 ambient = lightAmbient * material;
  float Kd = max(dot(LL, NN), 0.0);
  vec4 diffuse = Kd * lightDiffuse * material;
  float Ks = pow(max(dot(NN, H), 0.0), shininess);
  vec4 specular = Ks * lightSpecular;
  if (dot(LL, NN) < 0.0) specular = vec4(0.0, 0.0, 0.0, 1.0);
  gl_FragColor = vec4((ambient + diffuse + specular).rgb, 1.0);
}`;

const canvas = document.getElementById("gl-canvas");
const gl = canvas.getContext("webgl", { antialias: true, preserveDrawingBuffer: true });
if (!gl) alert("WebGL을 사용할 수 없습니다.");

function compile(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const program = gl.createProgram();
gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
gl.useProgram(program);

const loc = {
  pos: gl.getAttribLocation(program, "vPosition"),
  nrm: gl.getAttribLocation(program, "vNormal"),
  col: gl.getAttribLocation(program, "vColor"),
  mv: gl.getUniformLocation(program, "modelViewMatrix"),
  proj: gl.getUniformLocation(program, "projectionMatrix"),
  light: gl.getUniformLocation(program, "lighting"),
  lightPos: gl.getUniformLocation(program, "lightPosition"),
};
const triBuf = gl.createBuffer(), lineBuf = gl.createBuffer();
gl.enable(gl.DEPTH_TEST);   // Z-buffer 은면 제거
// 광원·물질 속성 (강의 08장 lightAmbient/Diffuse/Specular, materialShininess)
gl.uniform4fv(gl.getUniformLocation(program, "lightAmbient"), [0.35, 0.35, 0.35, 1]);
gl.uniform4fv(gl.getUniformLocation(program, "lightDiffuse"), [0.75, 0.75, 0.75, 1]);
gl.uniform4fv(gl.getUniformLocation(program, "lightSpecular"), [0.25, 0.25, 0.25, 1]);
gl.uniform1f(gl.getUniformLocation(program, "shininess"), 32.0);

// ---------- UI 상태 ----------
const $ = id => document.getElementById(id);
const state = { rotating: true, lines: false, lighting: true, theta: 0, tree: null };
const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255);

// URL 파라미터로 초기값 지정 (보고서 그림을 같은 조건으로 재현하기 위함)
// 예: index.html?depth=6&branches=3&mode=lines&rotate=0&theta=40
const q = new URLSearchParams(location.search);
for (const [k, v] of q) {
  const el = $(k);
  if (el && el.tagName === "INPUT") el.value = el.type === "color" && v[0] !== "#" ? "#" + v : v;
}
if (q.get("rotate") === "0") state.rotating = false;
if (q.get("mode") === "lines") state.lines = true;
if (q.get("light") === "0") state.lighting = false;
if (q.has("theta")) state.theta = +q.get("theta");

function rebuild() {
  const b = +$("branches").value;
  $("depth").max = maxDepthFor(b);               // 가지가 너무 많아지면 반복 횟수 최대값을 낮춤
  if (+$("depth").value > +$("depth").max) $("depth").value = $("depth").max;
  const t0 = performance.now();
  state.tree = buildTree({
    depth: +$("depth").value, angle: +$("angle").value, ratio: +$("ratio").value,
    branches: b, stem: hex($("stem").value), tip: hex($("tip").value),
  });
  state.buildMs = performance.now() - t0;
  gl.bindBuffer(gl.ARRAY_BUFFER, triBuf);  gl.bufferData(gl.ARRAY_BUFFER, state.tree.tris, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, state.tree.lines, gl.STATIC_DRAW);
  updateLabels();
}

function updateLabels() {
  for (const id of ["depth", "angle", "ratio", "branches", "speed", "dist"]) $(id + "Val").textContent = $(id).value;
  $("rotateBtn").textContent = state.rotating ? "회전 끄기" : "회전 켜기";
  $("modeBtn").textContent = state.lines ? "직육면체 모드로" : "선 모드로";
  $("lightBtn").textContent = state.lighting ? "조명 끄기" : "조명 켜기";
  $("lightBtn").disabled = state.lines;
}

// 강의 04장 슬라이더 이벤트 리스너. onchange는 손을 뗄 때만 발생하므로, 끄는 동안 즉시 반영되도록 oninput 사용
for (const id of ["depth", "angle", "ratio", "branches", "stem", "tip"]) $(id).oninput = rebuild;
for (const id of ["speed", "dist", "bg"]) $(id).oninput = updateLabels;
$("rotateBtn").onclick = () => { state.rotating = !state.rotating; updateLabels(); };
$("modeBtn").onclick = () => { state.lines = !state.lines; updateLabels(); };
$("lightBtn").onclick = () => { state.lighting = !state.lighting; updateLabels(); };

function resize() {
  canvas.width = window.innerWidth - 260;
  canvas.height = window.innerHeight;
  gl.viewport(0, 0, canvas.width, canvas.height);
}
window.addEventListener("resize", resize);

// ---------- 렌더 루프 ----------
let last = performance.now(), frames = 0, fpsTime = last, fps = 0;
const testPass = selfTest();
const requestAnimFrame = window.requestAnimationFrame.bind(window);  // webgl-utils.js의 requestAnimFrame과 같은 역할

function render(now) {
  const dt = (now - last) / 1000; last = now;
  if (state.rotating) state.theta += +$("speed").value * dt;

  const bg = hex($("bg").value);
  gl.clearColor(bg[0], bg[1], bg[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const t = state.tree, dist = +$("dist").value;
  const at = [0, t.maxY * 0.5, 0];
  const eye = [0, at[1] + dist * 0.45, dist];      // 비스듬히 내려다보는 시점
  const mv = mult(lookAt(eye, at, [0, 1, 0]), rotateY(state.theta));  // 매 프레임 바뀌는 것은 회전 각도뿐
  gl.uniformMatrix4fv(loc.mv, false, mv);
  gl.uniformMatrix4fv(loc.proj, false, perspective(45, canvas.width / canvas.height, 0.1, 200));
  gl.uniform4fv(loc.lightPos, [-5, 10, 8, 1]);   // w = 1: 위치가 있는 점 광원

  if (state.lines) {
    gl.uniform1i(loc.light, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 24, 0);  gl.enableVertexAttribArray(loc.pos);
    gl.vertexAttribPointer(loc.col, 3, gl.FLOAT, false, 24, 12); gl.enableVertexAttribArray(loc.col);
    gl.disableVertexAttribArray(loc.nrm);
    gl.drawArrays(gl.LINES, 0, t.lineVerts);
  } else {
    gl.uniform1i(loc.light, state.lighting ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, triBuf);
    gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 36, 0);  gl.enableVertexAttribArray(loc.pos);
    gl.vertexAttribPointer(loc.nrm, 3, gl.FLOAT, false, 36, 12); gl.enableVertexAttribArray(loc.nrm);
    gl.vertexAttribPointer(loc.col, 3, gl.FLOAT, false, 36, 24); gl.enableVertexAttribArray(loc.col);
    gl.drawArrays(gl.TRIANGLES, 0, t.triVerts);
  }

  frames++;
  if (now - fpsTime >= 1000) {
    fps = frames * 1000 / (now - fpsTime); frames = 0; fpsTime = now;
    $("stats").innerHTML =
      `가지 수: ${t.n.toLocaleString()}<br>` +
      `정점 수: ${(state.lines ? t.lineVerts : t.triVerts).toLocaleString()}<br>` +
      `생성 시간: ${state.buildMs.toFixed(1)} ms<br>` +
      `FPS: ${fps.toFixed(1)}<br>` +
      `자체 검사: ${testPass ? "통과" : "실패"}`;
    window.stats = { fps, branches: t.n, buildMs: state.buildMs };
  }
  requestAnimFrame(render);
}

resize();
rebuild();
requestAnimFrame(render);
