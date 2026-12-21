// 專輯架的草地：WebGL2 一次畫出數萬根草葉，風和雲影在 shader 裡即時計算。
(() => {
  const canvas = document.getElementById('grass');
  if (!canvas) return;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return; // 不支援時保留 CSS 的草地色

  const SEGMENTS = 5;
  const TRAIL = 24;       // 記住游標最近走過的幾個點
  const LIFE = 1.8;       // 撥動後草晃多久（秒）
  const vertex = `#version 300 es
  precision highp float;
  uniform vec2 size;      // 畫布的 CSS 尺寸
  uniform vec2 grid;      // 每列幾根、列距
  uniform float time;
  uniform vec4 trail[${TRAIL}];  // x, y, 水平揮動方向, 經過時間點
  out vec3 color;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    int cols = int(grid.x);
    vec2 cell = vec2(gl_InstanceID % cols, gl_InstanceID / cols);   // 由上（遠）往下（近）畫
    float a = hash(cell), b = hash(cell + 17.1), c = hash(cell + 41.7), d = hash(cell + 73.3);
    vec2 base = vec2((cell.x + a * 1.6 - .3) * size.x / grid.x, cell.y * grid.y + (b - .5) * 9.);
    float depth = clamp(base.y / size.y, 0., 1.);
    float clump = noise(base / 46.);
    float meadow = noise(base / 190. + 3.7);

    float len = mix(15., 46., depth) * (.55 + .7 * c) * (.65 + .75 * clump);
    float width = mix(1.7, 3.8, depth) * (.7 + .6 * d);

    // 風：一波一波掃過整片草地，再加上每根草自己的細微抖動
    float gust = noise(vec2(base.x / 230. - time * .55, base.y / 170. - time * .16));
    gust = smoothstep(.3, .85, gust);
    float flutter = sin(time * (1.5 + c) + a * 6.283 + base.x * .012);
    float bend = (d - .5) * .8 + (clump - .5) * .7 + gust * .75 + flutter * (.06 + .1 * gust);

    // 游標撥草：往兩旁推開，再像彈簧一樣晃回來
    float swing = 0., touched = 0.;
    vec2 middle = base - vec2(0, len * .5);
    for (int i = 0; i < ${TRAIL}; i++) {
      float age = time - trail[i].w;
      if (age < 0. || age > ${LIFE}) continue;
      vec2 away = middle - trail[i].xy;
      float near = 1. - smoothstep(20., 125., length(away));
      if (near <= 0.) continue;
      float push = clamp(away.x / 30. + trail[i].z, -1., 1.);
      float fade = exp(-age * 2.4) * smoothstep(0., .09, age) * (1. - age / ${LIFE});
      float wave = near * push * fade * cos((age - .09) * (9. + 3. * a));
      if (abs(wave) > abs(swing)) swing = wave;
      touched = max(touched, near * fade);
    }
    bend = mix(bend, 0., touched * .6) + swing * 2.9;

    float t = float(gl_VertexID / 2) / ${SEGMENTS}.;
    float side = float(gl_VertexID % 2) - .5;
    float angle = bend * t * 1.25;
    vec2 pos = base + vec2(sin(angle), -cos(angle)) * len * t;
    pos.x += side * width * (1. - t * t * .92);

    vec3 root = vec3(.260, .420, .130);
    vec3 cool = vec3(.520, .740, .290);
    vec3 warm = vec3(.730, .860, .390);
    vec3 tip = mix(cool, warm, smoothstep(.3, .75, meadow + (a - .5) * .45));
    tip = mix(tip, vec3(.82, .84, .52), step(.95, b) * .5);        // 零星的枯草
    color = mix(root, tip, pow(t, .8)) * (.92 + .18 * d);
    color += vec3(.16, .18, .10) * gust * t * t;                   // 草被吹彎時反光
    color += vec3(.05, .06, .02) * side * t;
    color += vec3(.22, .24, .12) * touched * t * t;                // 撥到的地方亮一點

    // 雲影慢慢飄過，和天空呼應
    float cloud = smoothstep(.42, .72, noise(vec2(base.x / 420. - time * .07, base.y / 300.)));
    color *= mix(1.08, .93, cloud) * mix(.99, 1.04, depth);

    gl_Position = vec4(pos.x / size.x * 2. - 1., 1. - pos.y / size.y * 2., 0, 1);
  }`;

  const fragment = `#version 300 es
  precision highp float;
  in vec3 color;
  out vec4 outColor;
  void main() { outColor = vec4(color, 1); }`;

  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(shader));
      return;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  const uniform = name => gl.getUniformLocation(program, name);
  const uSize = uniform('size'), uGrid = uniform('grid'), uTime = uniform('time'), uTrail = uniform('trail');
  const trail = new Float32Array(TRAIL * 4).fill(-100);
  let next = 0, previous = null, stirredAt = -100;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let count = 0, visible = false, frame = 0, last = 0;

  function draw(now) {
    gl.clearColor(.30, .47, .15, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uTime, now / 1000);
    gl.uniform4fv(uTrail, trail);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, count);
  }

  function loop(now) {
    frame = 0;
    if (!visible || document.hidden) return;
    // 平常約 30fps，撥草時提高到 60fps 讓晃動順一點
    if (now - last >= (now / 1000 - stirredAt < LIFE ? 15 : 32)) { last = now; draw(now); }
    if (!still.matches) frame = requestAnimationFrame(loop);
  }
  const start = () => { if (!frame && visible && count) frame = requestAnimationFrame(loop); };

  const crate = canvas.parentElement;
  crate.addEventListener('pointermove', event => {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    if (previous && Math.hypot(x - previous.x, y - previous.y) < 16) return;
    const dx = previous ? x - previous.x : 0;
    previous = { x, y };
    stirredAt = performance.now() / 1000;
    trail.set([x, y, Math.max(-.8, Math.min(.8, dx / 30)), stirredAt], next * 4);
    next = (next + 1) % TRAIL;
    start();
  });
  crate.addEventListener('pointerleave', () => { previous = null; });

  new ResizeObserver(([entry]) => {
    const { width: w, height: h } = entry.contentRect;
    if (!w || !h) return;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const cols = Math.ceil(w / 4.2), rowGap = 5.4, rows = Math.ceil((h + 50) / rowGap);
    count = cols * rows;
    gl.uniform2f(uSize, w, h);
    gl.uniform2f(uGrid, cols, rowGap);
    last = 0;
    draw(performance.now());
    start();
  }).observe(canvas);

  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); }).observe(canvas);
  document.addEventListener('visibilitychange', start);
  still.addEventListener('change', start);
})();
