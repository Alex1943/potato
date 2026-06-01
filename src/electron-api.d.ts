type TaskType = 'work' | 'rest';

type TaskItem = {
  id: string;
  type: TaskType;
  title: string;
  durationMinutes: number;
};

type ReminderSettings = {
  workText: string;
  restText: string;
  color: string;
  fontSize: number;
  count: number;
  speed: number;
  sparsity: number;
  shadow: boolean;
  sound: boolean;
};

type TimerState = {
  tasks: TaskItem[];
  loopTasks: boolean;
  settings: ReminderSettings;
  running: boolean;
  currentTaskIndex: number;
  secondsLeft: number;
  currentTask: TaskItem | null;
  reminderVisible: boolean;
};

type TimerApi = {
  getState: () => Promise<TimerState>;
  start: () => Promise<TimerState>;
  pause: () => Promise<TimerState>;
  reset: () => Promise<TimerState>;
  updateTasks: (tasks: TaskItem[]) => Promise<TimerState>;
  updateSettings: (settings: ReminderSettings) => Promise<TimerState>;
  updateLoopMode: (loopTasks: boolean) => Promise<TimerState>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  isWindowMaximized: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  dismissReminder: () => void;
  onStateUpdated: (callback: (state: TimerState) => void) => () => void;
  onReminder: (callback: (payload: unknown) => void) => () => void;
  onWindowMaximizedChanged: (callback: (maximized: boolean) => void) => () => void;
};

declare global {
  interface Window {
    timerApi: TimerApi;
  }
}

export {};
