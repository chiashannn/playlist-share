// 滑鼠移動時，沿路冒出往上飄的音符。
(() => {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const notes = ['♪', '♫', '♬', '♩'];
  const colors = ['#fa4303'];   // Logo 的橘紅色
  let last = null, count = 0;
  const rand = (min, max) => min + Math.random() * (max - min);

  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || still.matches) return;
    const { clientX: x, clientY: y } = event;
    if (last && Math.hypot(x - last.x, y - last.y) < 48) return;   // 每移動一段距離才冒一個
    last = { x, y };

    const note = document.createElement('span');
    note.className = 'cursor-note';
    note.textContent = notes[count % notes.length];
    note.setAttribute('aria-hidden', 'true');
    note.style.cssText = `left:${x + 8}px;top:${y + 4}px;color:${colors[count++ % colors.length]};font-size:${rand(24, 38)}px`;
    // 彈出視窗蓋在最上層，在視窗裡移動時音符要放進視窗才看得到
    (event.target.closest?.('dialog[open]') ?? document.body).append(note);

    const drift = rand(-30, 30), turn = rand(-35, 35);
    note.animate([
      { transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${drift * .3}px), calc(-50% - 14px)) rotate(${turn * .4}deg) scale(1.1)`, opacity: 1, offset: .2 },
      { transform: `translate(calc(-50% + ${drift}px), calc(-50% - ${rand(50, 85)}px)) rotate(${turn}deg) scale(.85)`, opacity: 0 },
    ], { duration: rand(800, 1200), easing: 'ease-out' }).onfinish = () => note.remove();
  }, { passive: true });
})();
