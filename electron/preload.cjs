const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const wrapped = (_, payload) => callback(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

contextBridge.exposeInMainWorld('timerApi', {
  getState: () => ipcRenderer.invoke('timer:get-state'),
  start: () => ipcRenderer.invoke('timer:start'),
  pause: () => ipcRenderer.invoke('timer:pause'),
  reset: () => ipcRenderer.invoke('timer:reset'),
  updateTasks: (tasks) => ipcRenderer.invoke('timer:update-tasks', tasks),
  updateSettings: (settings) => ipcRenderer.invoke('timer:update-settings', settings),
  updateLoopMode: (loopTasks) => ipcRenderer.invoke('timer:update-loop-mode', loopTasks),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  dismissReminder: () => ipcRenderer.send('timer:dismiss-reminder'),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('overlay:set-ignore-mouse', ignore),
  onStateUpdated: (callback) => subscribe('timer:state-updated', callback),
  onReminder: (callback) => subscribe('timer:reminder', callback),
  onWindowMaximizedChanged: (callback) => subscribe('window:maximized-changed', callback),
});
