const layer = document.getElementById('layer');

let audioContext = null;
let oscillator = null;
let gainNode = null;
let beepInterval = null;
let activeAnimations = [];
let renderGeneration = 0;

function stopSound() {
  if (beepInterval) {
    clearInterval(beepInterval);
    beepInterval = null;
  }

  if (oscillator) {
    oscillator.stop();
    oscillator.disconnect();
    oscillator = null;
  }

  if (gainNode) {
    gainNode.disconnect();
    gainNode = null;
  }

  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
}

function pulse() {
  if (!gainNode || !audioContext) return;
  const now = audioContext.currentTime;
  gainNode.gain.cancelScheduledValues(now);
  gainNode.gain.setValueAtTime(0, now);
  gainNode.gain.linearRampToValueAtTime(0.12, now + 0.01);
  gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
}

function startSound() {
  stopSound();

  audioContext = new window.AudioContext();
  oscillator = audioContext.createOscillator();
  gainNode = audioContext.createGain();

  oscillator.type = 'triangle';
  oscillator.frequency.value = 740;
  oscillator.connect(gainNode);
  gainNode.connect(audioContext.destination);

  oscillator.start();
  pulse();

  beepInterval = window.setInterval(pulse, 450);
}

function clearDanmaku() {
  renderGeneration += 1;

  for (const animation of activeAnimations) {
    animation.cancel();
  }
  activeAnimations = [];

  layer.classList.remove('active');
  layer.innerHTML = '';
  stopSound();
  setIgnoreMouse(true);
}

function dismissReminder() {
  clearDanmaku();
  window.timerApi.dismissReminder();
}

// 跟踪当前覆盖层的鼠标穿透状态，避免重复 IPC 调用
let _ignoringMouse = true;

function setIgnoreMouse(ignore) {
  if (ignore !== _ignoringMouse) {
    _ignoringMouse = ignore;
    window.timerApi.setIgnoreMouseEvents(ignore);
  }
}

// 鼠标在弹幕元素上时关闭穿透（允许点击关闭），其他区域穿透到下层窗口
document.addEventListener('mousemove', (e) => {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setIgnoreMouse(!(el && el.classList.contains('danmaku')));
});

function spawnDanmaku(text, settings) {
  clearDanmaku();
  const generation = renderGeneration;

  const count    = Math.max(1, Number(settings.count    || 6));
  const speed    = Math.max(60, Number(settings.speed   || 280));
  const sparsity = Math.max(0.1, Math.min(1, Number(settings.sparsity || 0.1)));
  const parsedFontSize = Number(settings.fontSize);
  const fontSize = Math.min(Math.floor(window.innerHeight), Math.max(16, Number.isFinite(parsedFontSize) ? parsedFontSize : 64));

  const laneGap    = Math.max(2, Math.round(fontSize * 0.08));
  const laneHeight = fontSize + laneGap;
  const totalLanes = Math.max(1, Math.floor((window.innerHeight + laneGap) / laneHeight));

  // ── 用探针元素在 DOM 里量出真实文字宽度 ──────────────────────────
  const probe = document.createElement('div');
  probe.className = 'danmaku';
  probe.textContent = text;
  probe.style.cssText = `font-size:${fontSize}px;line-height:1;white-space:nowrap;visibility:hidden;position:absolute;top:-9999px;left:0`;
  layer.appendChild(probe);
  const textWidth = Math.max(16, probe.getBoundingClientRect().width);
  probe.remove();

  if (generation !== renderGeneration) return;

  // ── 计算使用的行数（activeLaneCount）────────────────────────────
  // sparsity 决定弹幕在垂直方向上铺多大范围的屏幕
  //   sparsity=0.1 → 仅用 ~10% 的屏幕行，弹幕集中
  //   sparsity=1.0 → 全屏所有行均可使用，弹幕分散
  const activeLaneCount = Math.max(1, Math.min(totalLanes, Math.round(totalLanes * sparsity)));

  // 从全屏均匀采样 activeLaneCount 行，带轻微随机抖动，保证分散覆盖
  const selectedLanes = [];
  const step = totalLanes / activeLaneCount;
  for (let i = 0; i < activeLaneCount; i++) {
    const base   = Math.round(i * step);
    const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(step * 0.4)));
    selectedLanes.push(Math.min(totalLanes - 1, base + jitter));
  }
  selectedLanes.sort(() => Math.random() - 0.5); // 打乱让行序随机

  // ── 生成 count 条弹幕，轮流分配到各行 ──────────────────────────
  // 同一行的多条按时序错开，间距 = textWidth * spacing 系数 / speed
  const laneCounters  = new Array(activeLaneCount).fill(0);
  const itemsToAnimate = [];

  for (let i = 0; i < count; i++) {
    const laneIdx     = i % activeLaneCount;
    const lane        = selectedLanes[laneIdx];
    const laneOrderIdx = laneCounters[laneIdx];
    laneCounters[laneIdx]++;

    const item = document.createElement('div');
    item.className = 'danmaku';
    item.textContent = text;
    item.style.top        = `${lane * laneHeight}px`;
    item.style.fontSize   = `${fontSize}px`;
    item.style.lineHeight = '1';
    item.style.whiteSpace = 'nowrap';
    item.style.color      = settings.color || '#ffe082';
    item.style.visibility = 'hidden';
    item.style.textShadow = settings.shadow ? '0 3px 10px rgba(0,0,0,0.8)' : 'none';
    item.style.transform = `translateX(${window.innerWidth + 24}px)`;
    item.addEventListener('click', dismissReminder);
    layer.appendChild(item);

    if (generation !== renderGeneration) {
      layer.innerHTML = '';
      return;
    }

    const startX   = window.innerWidth + 24;
    const endX     = -(textWidth + 40);           // 确保完全滚出左侧
    const distance = startX - endX;
    const duration = Math.max(2200, (distance / speed) * 1000);

    // 同行错开：相邻两条间距 = textWidth * (1.2~1.5) 个像素 ÷ speed = 毫秒数
    const spacingPx = textWidth * (1.2 + Math.random() * 0.3);
    const laneDelay = Math.round(laneOrderIdx * spacingPx / speed * 1000);

    item.style.transform = `translateX(${startX}px)`;
    itemsToAnimate.push({ item, endX, duration, delay: laneDelay });
  }

  if (itemsToAnimate.length > 0 && generation === renderGeneration) {
    layer.classList.add('active');

    requestAnimationFrame(() => {
      if (generation !== renderGeneration) return;

      for (const { item, endX, duration, delay } of itemsToAnimate) {
        const startX = Number(item.style.transform.replace(/[^-\d.]/g, '')) || window.innerWidth;
        item.style.visibility = 'visible';

        const animation = item.animate(
          [{ transform: item.style.transform }, { transform: `translateX(${endX}px)` }],
          { duration, delay, easing: 'linear', fill: 'both' },
        );

        activeAnimations.push(animation);
        animation.onfinish = () => {
          if (generation !== renderGeneration) return;
          item.remove();
          activeAnimations = activeAnimations.filter((a) => a !== animation);
        };
      }
    });
  }

  // 延迟 1 秒播放音效，先出弹幕再出声
  if (settings.sound) {
    window.setTimeout(() => {
      if (generation === renderGeneration) startSound();
    }, 1000);
  }
}

window.timerApi.onReminder((payload) => {
  if (!payload) {
    clearDanmaku();
    return;
  }
  spawnDanmaku(payload.text || '时间到了', payload.settings || {});

  // 本地 15 秒保险兜底：确保弹幕最终一定被清空
  const localGen = renderGeneration;
  window.setTimeout(() => {
    if (renderGeneration === localGen) clearDanmaku();
  }, 15000);
});
