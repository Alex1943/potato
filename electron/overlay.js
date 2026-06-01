const layer = document.getElementById('layer');

let audioContext = null;
let oscillator = null;
let gainNode = null;
let beepInterval = null;
let activeAnimations = [];
let activeTimeouts = [];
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

  for (const timer of activeTimeouts) {
    clearTimeout(timer);
  }
  activeTimeouts = [];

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

function pickLaneIndicesStratified(totalLanes, laneCount) {
  if (totalLanes <= 1 || laneCount <= 1) return [0];
  const step = totalLanes / laneCount;
  const indices = [];
  for (let i = 0; i < laneCount; i++) {
    const base = i * step;
    const jitter = (Math.random() - 0.5) * step * 0.45;
    const idx = Math.max(0, Math.min(totalLanes - 1, Math.round(base + jitter)));
    indices.push(idx);
  }

  // 去重后补齐（极端情况下 step/jitter 可能导致重复）
  const uniq = Array.from(new Set(indices));
  while (uniq.length < laneCount) {
    const candidate = Math.floor(Math.random() * totalLanes);
    if (!uniq.includes(candidate)) uniq.push(candidate);
  }

  // 打乱，避免第一批弹幕在 y 上顺序对齐
  uniq.sort(() => Math.random() - 0.5);
  return uniq.slice(0, laneCount);
}

function measureTextWidth(text, fontSize) {
  const probe = document.createElement('div');
  probe.className = 'danmaku';
  probe.textContent = text;
  probe.style.cssText = `font-size:${fontSize}px;line-height:1;white-space:nowrap;visibility:hidden;position:absolute;top:-9999px;left:0`;
  layer.appendChild(probe);
  const width = Math.max(16, probe.getBoundingClientRect().width);
  probe.remove();
  return width;
}

function scheduleTimer(fn, delay) {
  const id = window.setTimeout(() => {
    activeTimeouts = activeTimeouts.filter((timer) => timer !== id);
    fn();
  }, delay);
  activeTimeouts.push(id);
}

function spawnSingleDanmaku({
  text,
  color,
  shadow,
  fontSize,
  speed,
  textWidth,
  laneY,
  generation,
  delayMs,
}) {
  if (generation !== renderGeneration) return;

  const item = document.createElement('div');
  item.className = 'danmaku';
  item.textContent = text;
  item.style.top = `${laneY}px`;
  item.style.fontSize = `${fontSize}px`;
  item.style.lineHeight = '1';
  item.style.whiteSpace = 'nowrap';
  item.style.color = color;
  item.style.opacity = '0';
  item.style.textShadow = shadow ? '0 3px 10px rgba(0,0,0,0.8)' : 'none';
  item.addEventListener('click', dismissReminder);

  const startX = window.innerWidth + 32;
  const endX = -(textWidth + 40);
  const distance = startX - endX;
  const duration = Math.max(2500, (distance / speed) * 1000);

  item.style.transform = `translate3d(${startX}px, 0, 0)`;
  layer.appendChild(item);

  scheduleTimer(() => {
    if (generation !== renderGeneration || !item.isConnected) return;

    requestAnimationFrame(() => {
      if (generation !== renderGeneration || !item.isConnected) return;
      item.style.opacity = '1';

      const animation = item.animate(
        [{ transform: `translate3d(${startX}px, 0, 0)` }, { transform: `translate3d(${endX}px, 0, 0)` }],
        { duration, easing: 'linear', fill: 'forwards' },
      );

      activeAnimations.push(animation);
      animation.onfinish = () => {
        item.remove();
        activeAnimations = activeAnimations.filter((a) => a !== animation);
      };
    });
  }, Math.max(0, delayMs));
}

function spawnDanmaku(text, settings) {
  clearDanmaku();
  const generation = renderGeneration;

  const count = Math.max(1, Number(settings.count || 6));
  const speed = Math.max(60, Number(settings.speed || 280));
  const sparsity = Math.max(0.1, Math.min(1, Number(settings.sparsity || 0.1)));
  const parsedFontSize = Number(settings.fontSize);
  const fontSize = Math.min(
    Math.floor(window.innerHeight),
    Math.max(16, Number.isFinite(parsedFontSize) ? parsedFontSize : 64),
  );

  const laneGap = Math.max(4, Math.round(fontSize * 0.14));
  const laneHeight = fontSize + laneGap;
  const totalLanes = Math.max(1, Math.floor((window.innerHeight + laneGap) / laneHeight));

  // 留白不要通过“删掉某些行”实现，避免出现整行空白条纹
  // 这里只根据弹幕总量决定用多少个 y 轨道来分散，sparsity 只控制密度（时间间隔）
  const laneCount = Math.max(1, Math.min(totalLanes, count));
  const laneIndices = pickLaneIndicesStratified(totalLanes, laneCount);
  const textWidth = measureTextWidth(text, fontSize);
  const color = settings.color || '#ffe082';
  const shadow = Boolean(settings.shadow);

  if (generation !== renderGeneration) return;
  layer.classList.add('active');

  // sparsity 控制“整体密度/节奏”，而不是控制“哪些行被允许使用”
  // sparsity 越小（留白越多）=> 间隔越大 => 并发越少（密度下降）
  const blankFactor = 1 - sparsity; // 0..0.9
  const densityTimeMultiplier = Math.max(1, Math.min(3.5, 1 + blankFactor * 1.6));

  // 计算同一轨道的最小安全分离时间，避免同轨重叠
  const minSepRatio = 1.25; // 再加固：尽量保证前后文本左边界间距 >= 文本宽度
  const maxSepRatio = 1.5;
  const sepRatio = minSepRatio + Math.random() * (maxSepRatio - minSepRatio);
  const sepPx = Math.max(16, textWidth * sepRatio);
  const sepTimeBaseMs = Math.round((sepPx / speed) * 1000);
  const sepTimeMs = Math.max(240, Math.round(sepTimeBaseMs * densityTimeMultiplier));

  // 每个轨道一个随机初始偏移，避免第一排/首帧整齐对齐
  const laneInitialOffset = {};
  const laneSep = {};
  for (const laneIndex of laneIndices) {
    laneInitialOffset[laneIndex] = Math.floor(Math.random() * 800);
    // 在同一轨道内部保持固定分离；避免出现小于 sepTimeMs 的下探导致重叠
    const perLaneMul = 1 + Math.random() * 0.12;
    laneSep[laneIndex] = Math.max(240, Math.round(sepTimeMs * perLaneMul));
  }

  const laneCounters = new Array(totalLanes).fill(0);

  const maxY = Math.max(0, window.innerHeight - fontSize);
  const yJitterRange = laneGap * 0.55; // 轨道内轻微错位，避免行对齐又不跨行

  for (let i = 0; i < count; i++) {
    const laneIndex = laneIndices[i % laneCount];
    const orderOnLane = laneCounters[laneIndex]++;

    const laneYCenter = laneIndex * laneHeight;
    const laneJitter = (Math.random() - 0.5) * yJitterRange;
    const laneY = Math.max(0, Math.min(maxY, laneYCenter + laneJitter));

    const delayMs = laneInitialOffset[laneIndex] + orderOnLane * laneSep[laneIndex];

    spawnSingleDanmaku({
      text,
      color,
      shadow,
      fontSize,
      speed,
      textWidth,
      laneY,
      generation,
      delayMs,
    });
  }

  if (settings.sound) {
    scheduleTimer(() => {
      if (generation === renderGeneration) startSound();
    }, 900 + Math.floor(Math.random() * 200));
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
