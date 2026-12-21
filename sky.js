// 首屏背景：藍天白雲（WebGL 即時繪製，雲會慢慢飄）
(() => {
  const canvas = document.getElementById('sky');
  const gl = canvas.getContext('webgl', { antialias: false });
  if (!gl) return;   // 沒有 WebGL 時，用 CSS 的天空漸層

  const vertex = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
  const fragment = `
  precision highp float;
  uniform vec2 size;
  uniform float time;

  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
  }
  float fbm(vec2 p){
    float v = 0., a = .5;
    for (int i = 0; i < 6; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; }
    return v;
  }
  // 雲的濃度：大團塊決定位置，細節扭曲出蓬鬆邊緣
  float density(vec2 p){
    vec2 warp = vec2(fbm(p * 1.7 + 3.1), fbm(p * 1.7 + 8.4));
    float shape = fbm(p + warp * .7);
    return smoothstep(.43, .74, shape + .10 * (noise(p * .6 + 5.) - .5));
  }

  void main(){
    vec2 uv = gl_FragCoord.xy / size;
    vec2 p = vec2(uv.x * size.x / size.y, uv.y);
    vec3 sky = mix(vec3(.70, .85, .97), vec3(.36, .63, .93), smoothstep(0., .55, uv.y));
    sky = mix(sky, vec3(.13, .42, .82), smoothstep(.55, 1., uv.y));

    vec2 q = p * vec2(1.9, 2.5) + vec2(time * .012 + 2.3, .7);
    float d = density(q);
    // 往光源方向取樣一次，做出雲的亮面與陰影
    float above = density(q + vec2(-.07, .11));
    vec3 cloud = mix(vec3(1.), vec3(.72, .79, .90), clamp(above * .85 + d * .25 - .15, 0., 1.));
    vec3 col = mix(sky, cloud, d * .96);

    // 高空薄雲
    float wisp = smoothstep(.52, .85, fbm(vec2(p.x * 1.4 + time * .006, p.y * 6.)));
    col = mix(col, vec3(.93, .96, 1.), wisp * .28 * (1. - d));

    col += (hash(gl_FragCoord.xy) - .5) / 255.;
    gl_FragColor = vec4(col, 1.);
  }`;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const uSize = gl.getUniformLocation(program, 'size');
  const uTime = gl.getUniformLocation(program, 'time');

  // 雲本來就柔，用較低解析度畫，省電
  function draw(time) {
    const scale = Math.min(1, 900 / Math.max(canvas.clientWidth, 1));
    const w = Math.round(canvas.clientWidth * scale);
    const h = Math.round(canvas.clientHeight * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uSize, w, h);
    gl.uniform1f(uTime, time / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true, last = 0;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
  addEventListener('resize', () => draw(last));
  draw(0);
  const frame = time => {
    requestAnimationFrame(frame);
    if (!visible || still.matches || time - last < 66) return;   // 約每秒 15 張
    last = time;
    draw(time);
  };
  requestAnimationFrame(frame);
})();
