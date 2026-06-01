const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const isDev = !app.isPackaged;
let mainWindow = null;
let overlayWindow = null;
let tray = null;
let isQuitting = false;

const DEFAULT_CONFIG = {
  tasks: [
    { id: 'work-default', type: 'work', title: '工作', durationMinutes: 25 },
    { id: 'rest-default', type: 'rest', title: '休息', durationMinutes: 5 },
  ],
  loopTasks: true,
  settings: {
    workText: '工作阶段已开始，专注冲刺',
    restText: '休息阶段已开始，放松一下',
    color: '#ffe082',
    fontSize: 64,
    count: 6,
    speed: 280,
    sparsity: 0.1,
    shadow: true,
    sound: true,
  },
};

const runtime = {
  tasks: [...DEFAULT_CONFIG.tasks],
  loopTasks: DEFAULT_CONFIG.loopTasks,
  settings: { ...DEFAULT_CONFIG.settings },
  running: false,
  currentTaskIndex: 0,
  secondsLeft: DEFAULT_CONFIG.tasks[0].durationMinutes * 60,
};

let ticker = null;
let reminderVisible = false;
let reminderAutoStopTimer = null;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'focus-danmaku-config.json');
}

function loadConfig() {
  const configPath = getConfigPath();
  try {
    if (!fs.existsSync(configPath)) {
      return;
    }

    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (Array.isArray(parsed.tasks) && parsed.tasks.length > 0) {
      runtime.tasks = sanitizeTasks(parsed.tasks);
    }
    if (typeof parsed.loopTasks === 'boolean') {
      runtime.loopTasks = parsed.loopTasks;
    }
    if (parsed.settings && typeof parsed.settings === 'object') {
      runtime.settings = { ...DEFAULT_CONFIG.settings, ...sanitizeSettings(parsed.settings) };
    }

    runtime.currentTaskIndex = 0;
    runtime.secondsLeft = getTaskDurationSeconds(runtime.tasks[0]);
  } catch (error) {
    console.error('Failed to load config', error);
  }
}

function saveConfig() {
  const configPath = getConfigPath();
  try {
    const data = {
      tasks: runtime.tasks,
      loopTasks: runtime.loopTasks,
      settings: runtime.settings,
    };
    fs.writeFileSync(configPath, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    console.error('Failed to save config', error);
  }
}

function sanitizeTasks(rawTasks) {
  const result = [];
  for (const task of rawTasks) {
    const safeType = task.type === 'rest' ? 'rest' : 'work';
    const safeDuration = Number.isFinite(Number(task.durationMinutes))
      ? Math.max(0.1, Math.min(300, Math.round(Number(task.durationMinutes) * 10) / 10))
      : 25;
    const safeTitle = typeof task.title === 'string' ? task.title.slice(0, 32) : '';
    result.push({
      id: typeof task.id === 'string' && task.id ? task.id : `${safeType}-${Date.now()}-${Math.random()}`,
      type: safeType,
      title: safeTitle,
      durationMinutes: safeDuration,
    });
  }

  return result.length > 0 ? result : [...DEFAULT_CONFIG.tasks];
}

function sanitizeSettings(raw) {
  const safe = { ...DEFAULT_CONFIG.settings };

  if (typeof raw.workText === 'string') safe.workText = raw.workText.slice(0, 120);
  if (typeof raw.restText === 'string') safe.restText = raw.restText.slice(0, 120);
  if (typeof raw.color === 'string') safe.color = raw.color;

  const fontSize = Number(raw.fontSize);
  if (Number.isFinite(fontSize)) safe.fontSize = Math.max(16, Math.min(2000, Math.round(fontSize)));

  const count = Number(raw.count);
  if (Number.isFinite(count)) safe.count = Math.max(1, Math.min(30, Math.round(count)));

  const speed = Number(raw.speed);
  if (Number.isFinite(speed)) safe.speed = Math.max(60, Math.min(1600, Math.round(speed)));

  const sparsity = Number(raw.sparsity);
  if (Number.isFinite(sparsity)) safe.sparsity = Math.max(0.1, Math.min(1, Math.round(sparsity * 10) / 10));

  if (typeof raw.shadow === 'boolean') safe.shadow = raw.shadow;
  if (typeof raw.sound === 'boolean') safe.sound = raw.sound;

  return safe;
}

function getTaskDurationSeconds(task) {
  return Math.max(1, Math.round(Number(task.durationMinutes || 1) * 60));
}

function getCurrentTask() {
  return runtime.tasks[runtime.currentTaskIndex] || runtime.tasks[0] || null;
}

function getStateSnapshot() {
  return {
    tasks: runtime.tasks,
    loopTasks: runtime.loopTasks,
    settings: runtime.settings,
    running: runtime.running,
    currentTaskIndex: runtime.currentTaskIndex,
    secondsLeft: runtime.secondsLeft,
    currentTask: getCurrentTask(),
    reminderVisible,
  };
}

function emitState() {
  const payload = getStateSnapshot();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('timer:state-updated', payload);
  }
}

function emitReminder(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('timer:reminder', payload);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('timer:reminder', payload);
  }
}

function showReminderForTask(task) {
  if (!task) return;

  if (reminderVisible) {
    emitReminder(null);
  }
  clearReminderAutoStop();

  const text = task.type === 'rest' ? runtime.settings.restText : runtime.settings.workText;
  const payload = {
    text,
    type: task.type,
    settings: runtime.settings,
  };

  reminderVisible = true;
  ensureOverlayWindow();
  overlayWindow.showInactive();
  overlayWindow.moveTop();
  emitReminder(payload);
  scheduleReminderAutoStop();
  emitState();
}

function hideReminder() {
  clearReminderAutoStop();
  reminderVisible = false;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.hide();
  }
  emitReminder(null);
  emitState();
}

function clearReminderAutoStop() {
  if (reminderAutoStopTimer) {
    clearTimeout(reminderAutoStopTimer);
    reminderAutoStopTimer = null;
  }
}

function scheduleReminderAutoStop() {
  clearReminderAutoStop();
  reminderAutoStopTimer = setTimeout(() => {
    hideReminder();
  }, 15000);
}

function advanceTask() {
  if (!runtime.tasks.length) {
    runtime.running = false;
    runtime.secondsLeft = 0;
    emitState();
    return;
  }

  const nextTaskIndex = runtime.currentTaskIndex + 1;

  if (nextTaskIndex >= runtime.tasks.length) {
    if (!runtime.loopTasks) {
      runtime.running = false;
      runtime.secondsLeft = 0;
      if (reminderVisible) {
        emitReminder(null);
      }
      clearReminderAutoStop();
      reminderVisible = true;
      ensureOverlayWindow();
      const activeDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      overlayWindow.setBounds(activeDisplay.bounds);
      overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);
      overlayWindow.showInactive();
      overlayWindow.moveTop();
      emitReminder({
        text: '任务列表已完成，点击任意弹幕关闭提醒',
        type: 'done',
        settings: runtime.settings,
      });
      scheduleReminderAutoStop();
      emitState();
      return;
    }

    runtime.currentTaskIndex = 0;
  } else {
    runtime.currentTaskIndex = nextTaskIndex;
  }

  runtime.secondsLeft = getTaskDurationSeconds(runtime.tasks[runtime.currentTaskIndex]);
  showReminderForTask(runtime.tasks[runtime.currentTaskIndex]);
  saveConfig();
}

function startTicker() {
  if (ticker) return;

  ticker = setInterval(() => {
    if (!runtime.running) return;

    runtime.secondsLeft -= 1;

    if (runtime.secondsLeft <= 0) {
      advanceTask();
    }

    emitState();
  }, 1000);
}

function stopTicker() {
  if (!ticker) return;
  clearInterval(ticker);
  ticker = null;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: 'Focus Danmaku Timer',
    width: 1400,
    height: 1000,
    minWidth: 1000,
    minHeight: 720,
    show: false,
    frame: false,
    transparent: true,
    titleBarStyle: 'hidden',
    roundedCorners: true,
    autoHideMenuBar: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  const distEntry = path.join(__dirname, '..', 'dist', 'index.html');
  const rendererUrl = process.env.VITE_DEV_SERVER_URL;
  if (rendererUrl) {
    mainWindow.loadURL(rendererUrl);
  } else if (fs.existsSync(distEntry)) {
    mainWindow.loadFile(distEntry);
  } else if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    throw new Error(`Renderer entry not found: ${distEntry}`);
  }

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('minimize', (event) => {
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', false);
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });

  tray = new Tray(icon);
  tray.setToolTip('Focus Danmaku Timer');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '打开主界面',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: '隐藏主界面',
      click: () => {
        if (mainWindow) {
          mainWindow.hide();
        }
      },
    },
    {
      type: 'separator',
    },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function ensureOverlayWindow() {
  const activeDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setBounds(activeDisplay.bounds);
    overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    return;
  }

  overlayWindow = new BrowserWindow({
    x: activeDisplay.bounds.x,
    y: activeDisplay.bounds.y,
    width: activeDisplay.bounds.width,
    height: activeDisplay.bounds.height,
    frame: false,
    transparent: true,
    show: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function bindIpc() {
  ipcMain.handle('timer:get-state', () => getStateSnapshot());

  ipcMain.handle('timer:start', () => {
    if (!runtime.tasks.length) {
      return getStateSnapshot();
    }
    runtime.running = true;
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('timer:pause', () => {
    runtime.running = false;
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('timer:reset', () => {
    runtime.running = false;
    runtime.currentTaskIndex = 0;
    runtime.secondsLeft = getTaskDurationSeconds(runtime.tasks[0] || { durationMinutes: 1 });
    hideReminder();
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('timer:update-tasks', (_, tasks) => {
    runtime.tasks = sanitizeTasks(Array.isArray(tasks) ? tasks : []);
    runtime.currentTaskIndex = 0;
    runtime.secondsLeft = getTaskDurationSeconds(runtime.tasks[0]);
    saveConfig();
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('timer:update-settings', (_, settings) => {
    runtime.settings = { ...runtime.settings, ...sanitizeSettings(settings || {}) };
    if (reminderVisible) {
      const task = getCurrentTask();
      const text = task?.type === 'rest' ? runtime.settings.restText : runtime.settings.workText;
      emitReminder({
        text,
        type: task?.type || 'work',
        settings: runtime.settings,
      });
    }
    saveConfig();
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('timer:update-loop-mode', (_, loopTasks) => {
    runtime.loopTasks = Boolean(loopTasks);
    saveConfig();
    emitState();
    return getStateSnapshot();
  });

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle('window:is-maximized', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    return mainWindow.isMaximized();
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.on('timer:dismiss-reminder', () => {
    hideReminder();
  });

  ipcMain.on('overlay:set-ignore-mouse', (_, ignore) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    }
  });
}

app.whenReady().then(() => {
  loadConfig();
  createMainWindow();
  createTray();
  bindIpc();
  startTicker();
});

app.on('activate', () => {
  if (!mainWindow) {
    createMainWindow();
  }
  if (mainWindow) {
    mainWindow.show();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  clearReminderAutoStop();
  stopTicker();
});

app.on('window-all-closed', () => {
  // Keep app alive in tray on Windows.
});
