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
  const density  = Math.max(0.1, Math.min(1, Number(settings.sparsity || 0.1)));
  const parsedFontSize = Number(settings.fontSize);
  const fontSize = Math.min(Math.floor(window.innerHeight), Math.max(16, Number.isFinite(parsedFontSize) ? parsedFontSize : 64));

  const laneGap    = Math.max(2, Math.round(fontSize * 0.08));
  const laneHeight = fontSize + laneGap;
  const totalLanes = Math.max(1, Math.floor((window.innerHeight + laneGap) / laneHeight));
  const screenWidth = window.innerWidth;
  const entryX = screenWidth + 24;

  // ── 用探针元素在 DOM 里量出真实文字宽度 ──────────────────────────
  const probe = document.createElement('div');
  probe.className = 'danmaku';
  probe.textContent = text;
  probe.style.cssText = `font-size:${fontSize}px;line-height:1;white-space:nowrap;visibility:hidden;position:absolute;top:-9999px;left:0`;
  layer.appendChild(probe);
  const textWidth = Math.max(16, probe.getBoundingClientRect().width);
  probe.remove();

  if (generation !== renderGeneration) return;

  // ── 行选择：从全屏均匀采样 activeLaneCount 行 ──────────────────
  const activeLaneCount = Math.max(1, Math.min(totalLanes, Math.round(totalLanes * density)));

  const selectedLanes = [];
  const step = totalLanes / activeLaneCount;
  for (let i = 0; i < activeLaneCount; i++) {
    const base   = Math.round(i * step);
    const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(step * 0.4)));
    selectedLanes.push(Math.min(totalLanes - 1, base + jitter));
  }
  selectedLanes.sort(() => Math.random() - 0.5);

  // ── 行调度状态 ─────────────────────────────────────────────────
  const laneTailExitTime = new Float64Array(activeLaneCount);

  // 列间距：由密度控制，density 越大间距越小
  //   density=0.1 → gapPx ≈ fontSize * 2.2
  //   density=0.5 → gapPx ≈ fontSize * 0.8
  //   density=1.0 → gapPx ≈ fontSize * 0.3
  const gapPx = fontSize * (0.3 + 1.9 * Math.pow(1 - density, 1.5));
  // 每行独立随机抖动间距 (±30%)
  const laneGapJitter = new Float64Array(activeLaneCount);
  for (let i = 0; i < activeLaneCount; i++) {
    laneGapJitter[i] = 0.7 + Math.random() * 0.6; // 0.7x ~ 1.3x
  }

  const now = performance.now();
  const endX = -(textWidth + 40);
  const distance = entryX - endX;

  // ── 生成 count 条弹幕 ──────────────────────────────────────────
  const itemsToAnimate = [];

  for (let i = 0; i < count; i++) {
    // 贪心选行：挑"尾部最早离开入口"的行
    let bestLane = 0;
    let bestTime = laneTailExitTime[0];
    for (let j = 1; j < activeLaneCount; j++) {
      if (laneTailExitTime[j] < bestTime) {
        bestTime = laneTailExitTime[j];
        bestLane = j;
      }
    }

    const lane = selectedLanes[bestLane];

    // 速度微调 ±10%
    const speedFactor = 0.9 + Math.random() * 0.2;
    const danmakuSpeed = speed * speedFactor;
    const duration = Math.max(2200, Math.round((distance / danmakuSpeed) * 1000));

    // 延迟：该行有前序弹幕时等其尾部离开
    const delay = Math.max(0, bestTime - now);

    // ── 起始 X 位置：第一轮各行错开，后续轮从右侧进入 ──────────
    let startX;
    if (delay === 0) {
      // 第一轮：按行索引错开初始位置，屏幕内散布
      const staggerOffset = Math.round(bestLane * screenWidth * 0.4 / Math.max(1, activeLaneCount - 1));
      startX = Math.max(textWidth, entryX - staggerOffset);
    } else {
      startX = entryX;
    }

    // 更新尾部离开时间
    const tailReachEntryMs = Math.round((textWidth / distance) * duration);
    const rowGapMs = Math.round((gapPx * laneGapJitter[bestLane]) / danmakuSpeed * 1000);
    laneTailExitTime[bestLane] = now + delay + tailReachEntryMs + rowGapMs;

    // 创建 DOM 元素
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
    item.style.transform  = `translateX(${startX}px)`;
    item.addEventListener('click', dismissReminder);
    layer.appendChild(item);

    if (generation !== renderGeneration) {
      layer.innerHTML = '';
      return;
    }

    itemsToAnimate.push({ item, endX, duration, delay });
  }

  // ── 启动动画 ───────────────────────────────────────────────────
  if (itemsToAnimate.length > 0 && generation === renderGeneration) {
    layer.classList.add('active');

    requestAnimationFrame(() => {
      if (generation !== renderGeneration) return;

      for (const { item, endX, duration, delay } of itemsToAnimate) {
        const startX = Number(item.style.transform.replace(/[^-\d.]/g, '')) || screenWidth;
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
