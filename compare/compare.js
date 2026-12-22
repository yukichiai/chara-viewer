(() => {
  'use strict';

  // Supply a data directory and a new revision when a character is ready.
  // Only complete entries are mounted. The same pose clock drives every column.
  const lineup = [
    { name: 'codex（手動）', id: 'codex-manual', revision: '1' },
    { name: 'codex（自動）', id: 'codex-auto', revision: '1' },
    { name: 'gemini（手動）', id: 'gemini-manual', revision: '1' },
    { name: 'gemini（自動）', id: null },
  ].filter(entry => entry.id);

  const $ = selector => document.querySelector(selector);
  const stage = $('#stage');
  const controls = $('.controls');
  const tools = $('.tools');
  const pause = $('#pause');
  const night = $('#night');
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const views = [];
  const home = { yaw: 0, pitch: 0.035, zoom: 1, x: 0, y: 0 };
  const view = { ...home };
  const display = { wire: false, normals: false, toon: false };
  let pose = 0, paused = false, elapsed = 0, last = 0;
  let frame = 0, dirty = true;
  stage.classList.toggle('multiple', lineup.length > 1);

  function positionLabel(panel, m, motion) {
    const { caption, width, height, safeTop } = panel;
    // Project the crown using the same head matrix and camera as the model.
    const a = motion?.cur, i = motion?.head * 12;
    const x = a ? a[i + 1] * .875 + a[i + 3] : 0;
    const y = a ? a[i + 5] * .875 + a[i + 7] : .875;
    const z = a ? a[i + 9] * .875 + a[i + 11] : 0;
    const sx = (1 + m[0]*x + m[4]*y + m[8]*z + m[12]) * width / 2;
    const sy = (1 - m[1]*x - m[5]*y - m[9]*z - m[13]) * height / 2;
    const edge = caption.offsetWidth / 2 + 3;
    caption.style.left = clamp(sx, edge, width - edge) + 'px';
    caption.style.top = clamp(sy - 17, safeTop + caption.offsetHeight, height - 14) + 'px';
  }

  function measure(panel) {
    const { element, caption } = panel;
    const { width, height, top, bottom } = element.getBoundingClientRect();
    const compact = width < 620 || innerWidth <= 880;
    // The shading switches can extend below the header over the left caption.
    const headerBottom = $('header').getBoundingClientRect().bottom;
    const safeTop = top > 0 ? 10 : lineup.length > 1
      ? Math.max(headerBottom, $('.shading').getBoundingClientRect().bottom) + 5
      : compact ? headerBottom + 5 : 15;
    const bottomBar = controls.hidden ? 72 : innerHeight - controls.getBoundingClientRect().top + 17;
    const gap = bottom < innerHeight - 1 ? 12 : bottomBar;
    const above = safeTop + caption.offsetHeight + 18;
    const span = pose === 0 ? .8 : 1.44;
    const reserve = width < 460 && pose === 0 && lineup.length === 1 ? 84 : 20;
    const scale = Math.max(1, Math.min((height - above - gap) / 1.75, (width - reserve) / span));
    Object.assign(panel, { width, height, safeTop, scale, center: (above - gap) / 2 });
    const poster = element.querySelector('.poster');
    poster.style.height = scale * 1.75 * 1.032 + 'px';
    poster.style.top = height / 2 + panel.center - scale * 1.75 * .516 + 'px';
    caption.style.top = height / 2 + panel.center - scale * .875 - 17 + 'px';
    panel.viewer?.resize();
  }

  function paint(now) {
    frame = 0;
    const delta = last ? Math.min(100, now - last) : 0;
    last = now;
    if (!paused) elapsed += delta;
    const blink = elapsed % 4300;
    if (dirty || (!paused && (pose === 1 || (!reduceMotion.matches && blink > 2550 && blink < 3000)))) {
      for (const p of views) {
        if (!p.ready) continue;
        const scale = p.scale * view.zoom;
        const camera = {
          yaw: view.yaw, pitch: view.pitch,
          dist: p.height / (2 * scale * Math.tan(19 * Math.PI / 180)),
          panX: view.x, panY: p.center / scale + view.y + .875 * Math.max(0, 1 - 1 / view.zoom),
        };
        p.viewer.render(camera, pose, pose !== 1 && reduceMotion.matches ? 0 : elapsed, display);
      }
      dirty = false;
    }
    if (!paused && !document.hidden && (pose === 1 || !reduceMotion.matches)) frame = requestAnimationFrame(paint);
  }
  function redraw() {
    dirty = true;
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function layout() {
    views.forEach(measure);
    redraw();
  }
  async function add(character) {
    const element = $('#slot').content.firstElementChild.cloneNode(true);
    const caption = element.querySelector('figcaption');
    const status = element.querySelector('.status');
    caption.textContent = character.name;
    element.querySelector('img').src = 'data/' + character.id + '/poster.webp';
    stage.appendChild(element);
    const p = { element, caption, ready: false };
    views.push(p);
    measure(p);
    try {
      p.viewer = window.createCharaViewer({
        character, canvas: element.querySelector('canvas'), status,
        positionLabel: (matrix, motion) => positionLabel(p, matrix, motion),
      });
      await p.viewer.ready;
      p.ready = true;
      tools.hidden = controls.hidden = $('.shading').hidden = $('#help').hidden = false;
      layout();
      requestAnimationFrame(() => requestAnimationFrame(() => element.classList.add('ready')));
    } catch (err) {
      status.textContent = '3Dを読み込めないため、立ち姿を表示しています';
      console.warn(character.name, err);
    }
  }

  function resetCamera() {
    Object.assign(view, home);
    redraw();
  }
  function zoom(factor) {
    view.zoom = clamp(view.zoom * factor, .6, 4);
    redraw();
  }
  function setPaused(value) {
    paused = value;
    pause.classList.toggle('paused', paused);
    pause.title = paused ? '再生' : '一時停止';
    pause.setAttribute('aria-label', pause.title);
    last = 0;
    redraw();
  }
  for (const button of controls.querySelectorAll('[data-pose]')) {
    button.onclick = () => {
      pose = Number(button.dataset.pose);
      for (const other of controls.querySelectorAll('[data-pose]')) other.setAttribute('aria-pressed', String(button === other));
      elapsed = 0;
      pause.hidden = pose !== 1;
      setPaused(false);
      layout();
    };
  }
  pause.onclick = () => setPaused(!paused);
  $('#plus').onclick = () => zoom(1.2);
  $('#minus').onclick = () => zoom(1 / 1.2);
  $('#reset').onclick = resetCamera;
  $('#mesh').onclick = event => {
    display.wire = !display.wire;
    event.currentTarget.setAttribute('aria-pressed', String(display.wire));
    redraw();
  };
  for (const button of document.querySelectorAll('.shading button')) {
    button.onclick = () => {
      display[button.id] = !display[button.id];
      button.setAttribute('aria-checked', String(display[button.id]));
      redraw();
    };
  }
  night.setAttribute('aria-pressed', String(document.documentElement.hasAttribute('data-night')));
  night.onclick = () => {
    const on = document.documentElement.toggleAttribute('data-night');
    night.setAttribute('aria-pressed', String(on));
    try { localStorage.setItem('chara-viewer.night', on ? '1' : '0'); } catch {}
    redraw();
  };

  const pointers = new Map();
  const spread = () => {
    const [a,b] = pointers.values();
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
  };
  stage.oncontextmenu = e => e.preventDefault();
  stage.onpointerdown = e => {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
  };
  stage.onpointermove = e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const distance = pointers.size === 2 ? spread() : 0;
    pointers.set(e.pointerId, e);
    if (distance) return zoom(spread() / distance);
    const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
    if (e.buttons & 6 || e.shiftKey) {
      const scale = views[0].scale * view.zoom;
      view.x -= dx / scale;
      view.y += dy / scale;
    } else {
      view.yaw -= dx * .009;
      view.pitch = clamp(view.pitch + dy * .007, -1.35, 1.35);
    }
    redraw();
  };
  stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = e => pointers.delete(e.pointerId);
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * .0012));
  }, { passive: false });
  stage.ondblclick = resetCamera;
  stage.onkeydown = e => {
    switch (e.key) {
      case 'ArrowLeft': view.yaw += .15; break;
      case 'ArrowRight': view.yaw -= .15; break;
      case 'ArrowUp': view.pitch = Math.max(-1.35, view.pitch - .12); break;
      case 'ArrowDown': view.pitch = Math.min(1.35, view.pitch + .12); break;
      case 'Home': resetCamera(); break;
      default: return;
    }
    e.preventDefault();
    redraw();
  };
  window.addEventListener('resize', layout);
  document.addEventListener('visibilitychange', () => { last = 0; if (!document.hidden) redraw(); });
  lineup.forEach(add);
})();
