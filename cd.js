// 首屏的 CD：用 WebGL 逐像素算出反射、繞射虹光與磨損
(() => {
  const canvas = document.getElementById('cd');
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  const SIZE = 2048;

  // 盤面印刷（albedo）與雷射燙印範圍（foil）
  function artwork() {
    const make = () => {
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      const x = c.getContext('2d');
      x.scale(SIZE / 1000, SIZE / 1000);
      x.textAlign = 'center';
      x.textBaseline = 'alphabetic';
      return [c, x];
    };
    const [albedo, a] = make();
    const [foil, f] = make();
    const sans = '"Taipei Sans TC", "PingFang TC", sans-serif';
    const serif = '"DM Serif Display", "Times New Roman", serif';

    a.fillStyle = '#c6c3bd';
    a.fillRect(0, 0, 1000, 1000);
    f.fillStyle = '#000';
    f.fillRect(0, 0, 1000, 1000);

    // 大標：直接用原版 Logo（只取有內容的範圍），加一點陰影讓白字在淺色盤面上看得見
    if (logo.naturalWidth) {
      a.save();
      a.shadowColor = 'rgba(0, 0, 0, .55)';
      a.shadowBlur = 16;            // 陰影單位是畫布像素
      a.shadowOffsetY = 4;
      a.drawImage(logo, 132, 308, 1642, 370, 240, 128, 520, 520 * 370 / 1642);
      a.restore();
    }
    a.fillStyle = '#2c2c30';
    a.textAlign = 'center';

    // 左側：小張黑白影像與符號
    const shade = a.createLinearGradient(100, 420, 205, 515);
    shade.addColorStop(0, '#2c2c30');
    shade.addColorStop(0.55, '#9b9a98');
    shade.addColorStop(1, '#3a3a3e');
    a.fillStyle = shade;
    a.fillRect(100, 425, 100, 90);
    for (let i = 0; i < 900; i++) {
      a.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${Math.random() * 0.25})`;
      a.fillRect(100 + Math.random() * 97, 425 + Math.random() * 87, 3, 3);
    }
    a.strokeStyle = '#56565a';
    a.lineWidth = 3;
    a.beginPath();
    a.moveTo(232, 425); a.lineTo(262, 535);
    a.moveTo(224, 462); a.lineTo(276, 450);
    a.stroke();
    a.font = `400 26px ${sans}`;
    a.fillStyle = '#56565a';
    a.fillText('✳  ◎  △', 160, 558);

    // 右側
    a.save();
    a.translate(-20, -140);
    a.font = `italic 400 44px ${serif}`;
    a.fillText('Mood ≫ Mix', 832, 482);
    for (let x = 776, i = 0; x < 888; i++) {
      const w = 2 + ((i * 7) % 5);
      a.fillRect(x, 505, w, 30);
      x += w + 3 + (i % 3);
    }
    a.restore();

    // 右下角：手繪 DJ 塗鴉，印在盤面上，超出盤緣的部分自然裁掉。
    // 用色彩增值疊上去，紙的白色會透出盤面，只留下線條
    if (sketch.naturalWidth) {
      a.save();
      a.globalCompositeOperation = 'multiply';
      a.translate(815, 683);          // 以塗鴉中心為軸
      a.rotate(-15 * Math.PI / 180);  // 往左轉 15 度
      a.drawImage(sketch, 130, 350, 1400, 1650, -193, -227, 386, 386 * 1650 / 1400);
      a.restore();
    }

    // 下方小字
    a.font = `700 24px ${sans}`;
    a.fillText('CoolJam', 500, 772);
    a.font = `400 19px ${sans}`;
    a.fillText('drive · alone · blue · focus', 500, 806);
    a.fillText('2026 © All moods reserved', 500, 832);
    a.beginPath();
    a.roundRect(432, 852, 136, 32, 16);
    a.fill();
    a.fillStyle = '#c6c3bd';
    a.font = `400 17px ${sans}`;
    a.fillText('pass it on', 500, 874);
    return [albedo, foil];
  }

  const logo = new Image();
  logo.src = 'logo.webp';

  const sketch = new Image();
  sketch.src = 'dj.webp';

  const ready = () => Promise.allSettled([
    logo.decode(),
    sketch.decode(),
    document.fonts.load('700 100px "Taipei Sans TC"', 'CoolJam'),
    document.fonts.load('400 20px "Taipei Sans TC"', 'drive alone blue focus All moods reserved pass it on'),
    document.fonts.load('italic 400 44px "DM Serif Display"', 'Mood Mix'),
  ]);

  // 沒有 WebGL 時，至少顯示平面的盤面
  if (!gl) {
    ready().then(() => {
      const x = canvas.getContext('2d');
      canvas.width = canvas.height = 1000;
      x.beginPath();
      x.arc(500, 500, 480, 0, Math.PI * 2);
      x.arc(500, 500, 62, 0, Math.PI * 2, true);
      x.clip();
      x.drawImage(artwork()[0], 0, 0, 1000, 1000);
    });
    return;
  }

  const vertex = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p; gl_Position = vec4(p, 0., 1.); }';
  const fragment = `
  precision highp float;
  varying vec2 uv;
  uniform mat3 rot;          // 盤面座標 → 世界座標
  uniform vec3 light;        // 主光方向
  uniform float px;          // 一個像素的大小
  uniform sampler2D art, foilMap;

  const float H = 0.016;     // 半厚度

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+1.), f.x), f.y);
  }
  float fbm(vec2 p){ return .5*noise(p) + .25*noise(p*2.03) + .125*noise(p*4.1) + .0625*noise(p*8.2); }

  // 攝影棚環境：上亮下暗，加兩盞長條柔光燈
  float box(vec2 p, vec2 size, float soft){
    vec2 d = abs(p) - size;
    return 1. - smoothstep(-soft, soft, max(d.x, d.y));
  }
  vec3 env(vec3 d){
    vec3 c = mix(vec3(.16,.19,.24), vec3(.70,.80,.95), smoothstep(-.6, .8, d.y));
    c += box(d.xy - vec2(-.45,.35), vec2(.13,.55), .16) * .55;
    c += box(d.xy - vec2(.62,-.05), vec2(.05,.70), .10) * .40;
    c -= box(d.xy - vec2(.18,.10), vec2(.09,.80), .22) * .24;
    return c;
  }

  vec3 spectrum(float nm){
    float r = exp(-pow((nm-610.)/55., 2.)) + .25*exp(-pow((nm-420.)/28., 2.));
    float g = exp(-pow((nm-540.)/48., 2.));
    float b = exp(-pow((nm-462.)/40., 2.));
    return vec3(r, g, b);
  }

  // 光碟軌道的繞射：虹光沿半徑方向展開
  vec3 diffraction(vec2 radial, vec3 h){
    vec2 tang = vec2(-radial.y, radial.x);
    float u = abs(dot(h.xy, radial));
    float v = dot(h.xy, tang);
    float lobe = exp(-v*v*38.);
    vec3 c = vec3(0.);
    for (int m = 1; m <= 3; m++) c += spectrum(1600.*u/float(m)) / (1. + .35*float(m-1));
    return c * lobe;
  }

  vec4 face(vec2 p, vec3 dir){
    float r = length(p);
    vec2 radial = p / max(r, .0001);
    vec3 N = rot[2];
    vec3 V = -dir;
    vec3 refl = env(reflect(dir, N));
    vec3 L2 = normalize(vec3(.72, -.35, .6));
    vec3 h1 = normalize(light + V) * rot;   // 轉回盤面座標
    vec3 h2 = normalize(L2 + V) * rot;
    float fres = pow(1. - max(dot(N, V), 0.), 4.);
    float diff = max(dot(N, light), 0.);
    float grain = hash(floor(p * 620.));

    // 鏡面鋁層（外緣與內圈）
    float grooves = noise(vec2(r * 420., 1.));
    vec2 aniso = vec2(dot(h1.xy, radial), dot(h1.xy, vec2(-radial.y, radial.x)));
    float sheen = exp(-aniso.y*aniso.y*14.);
    vec3 metal = refl * (.62 + .10*grooves) + sheen * .20
               + diffraction(radial, h1) * .75 + diffraction(radial, h2) * .40;

    vec3 col; float alpha = 1.;

    // 印刷層：霧面紙白 + 一層薄薄的亮膜
    vec3 ink = texture2D(art, p * .5 + .5).rgb;
    float foil = texture2D(foilMap, p * .5 + .5).r;
    float grime = fbm(p * 3.3 + 7.);
    vec3 paper = ink * (.66 + .34*diff) * (.93 + .12*grime) + (grain - .5) * .045;
    paper = mix(paper, paper * refl * 1.35, .38);
    paper = paper * .95 + pow(max(dot(N, normalize(light + V)), 0.), 24.) * .05 + fres * .18;
    vec3 holo = spectrum(430. + 260. * fract(dot(p, vec2(1.7, .9)) + dot(h1.xy, vec2(2.2, 1.4))));
    paper = mix(paper, .42 + .55*holo + sheen*.1, foil * .85);

    // 刮痕與邊緣掉漆
    vec2 q = mat2(.83, -.56, .56, .83) * p;
    float scratch = smoothstep(.80, .93, noise(vec2(q.x*6., q.y*260.))) * smoothstep(.55, .8, noise(q*4.));
    float fine = smoothstep(.83, .95, noise(vec2(p.x*220., p.y*5.))) * smoothstep(.6, .85, noise(p*3.+3.));
    paper += (scratch + fine * .7) * .16;
    float edge = .958 - .028 * pow(fbm(p * 14.), 2.) - .012 * step(.6, noise(p * 70.)) * noise(p * 9.);
    float printed = smoothstep(edge + px, edge - px, r) * smoothstep(.348 - px, .348 + px, r);
    col = mix(metal, paper, printed);
    col = mix(col, col * .62, smoothstep(.006, 0., abs(r - edge)) * .6);

    // 中央透明塑膠
    if (r < .325) {
      float ridge = smoothstep(.008, 0., abs(r-.305)) + smoothstep(.006, 0., abs(r-.232))
                  + smoothstep(.009, 0., abs(r-.158)) + smoothstep(.005, 0., abs(r-.128));
      float groove = smoothstep(.006, 0., abs(r-.290)) + smoothstep(.01, 0., abs(r-.215)) + smoothstep(.006, 0., abs(r-.170));
      vec3 clear = refl * .82 + sheen * .12 + diffraction(radial, h1) * .12;
      col = clear + ridge * (.18 + .22*sheen) - groove * .20;
      alpha = .42 + ridge * .5 + groove * .35 + fres;
      if (r > .232) { col = mix(col, metal, .30); alpha += .22; }
    }
    col += smoothstep(.006, 0., abs(r-.334)) * .25 - smoothstep(.005, 0., abs(r-.346)) * .18;
    col += smoothstep(.007, 0., abs(r-.992)) * .30 - smoothstep(.006, 0., abs(r-.974)) * .08;

    alpha = clamp(alpha, 0., 1.) * smoothstep(1. + px, 1. - px, r) * smoothstep(.125 - px, .125 + px, r);
    return vec4(clamp(col, 0., 1.) * alpha, alpha);
  }

  // 盤緣與中心孔的側面
  vec4 wall(vec3 o, vec3 d, float radius){
    float a = dot(d.xy, d.xy), b = dot(o.xy, d.xy), c = dot(o.xy, o.xy) - radius*radius;
    float disc = b*b - a*c;
    if (disc < 0.) return vec4(0.);
    float s = sqrt(disc);
    float t = radius > .5 ? (-b - s)/a : (-b + s)/a;
    vec3 p = o + d*t;
    if (abs(p.z) > H) return vec4(0.);
    vec3 n = rot * vec3((radius > .5 ? 1. : -1.) * p.xy/radius, 0.);
    float stripe = smoothstep(.25, .0, abs(p.z/H - .15));
    vec3 col = env(reflect(rot*d, n)) * .72 + stripe * .22;
    return vec4(clamp(col, 0., 1.), 1.);
  }

  void main(){
    vec3 eye = vec3(0., 0., 5.);
    vec3 dir = normalize(vec3(uv * 1.08, 0.) - eye);
    vec3 o = eye * rot, d = dir * rot;    // 轉到盤面座標
    vec4 top = vec4(0.);
    float t = (H - o.z) / d.z;
    vec2 p = o.xy + d.xy * t;
    if (length(p) < 1. + px) top = face(p, dir);
    vec4 side = wall(o, d, 1.);
    if (length(p) < .125 + px) side = wall(o, d, .125);
    gl_FragColor = top + side * (1. - top.a);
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
  const uniform = name => gl.getUniformLocation(program, name);
  const uRot = uniform('rot'), uLight = uniform('light'), uPx = uniform('px');

  function upload(unit, name, image) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.uniform1i(uniform(name), unit);
  }

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let px = 0, py = 0, x = 0, y = 0, visible = true;
  addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    px = (event.clientX / innerWidth) * 2 - 1;
    py = (event.clientY / innerHeight) * 2 - 1;
  });

  function draw(time) {
    const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
    if (canvas.width !== size) canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
    const t = still.matches ? 0 : time / 1000;
    x += (px - x) * 0.05;
    y += (py - y) * 0.05;
    const rx = -0.42 + y * 0.22 + Math.sin(t * 0.55) * 0.07;
    const ry = -0.38 + x * 0.34 + Math.sin(t * 0.4) * 0.12;
    const rz = 0.14 + Math.sin(t * 0.3) * 0.05;
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
    // Ry · Rx · Rz，欄優先
    gl.uniformMatrix3fv(uRot, false, [
      cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz,
      -cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz,
      sy * cx, -sx, cy * cx,
    ]);
    const l = [-0.55 + x * 0.6 + Math.sin(t * 0.35) * 0.25, 0.55 - y * 0.4, 0.62];
    const n = Math.hypot(...l);
    gl.uniform3f(uLight, l[0] / n, l[1] / n, l[2] / n);
    gl.uniform1f(uPx, 2.4 / size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  ready().then(() => {
    const [albedo, foil] = artwork();
    upload(0, 'art', albedo);
    upload(1, 'foilMap', foil);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
    const frame = time => {
      requestAnimationFrame(frame);
      if (visible && (!still.matches || canvas.width < 400)) draw(time);
    };
    draw(0);
    requestAnimationFrame(frame);
  });
})();
