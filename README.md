# Focus Danmaku Timer

一个面向 Windows 桌面的番茄钟应用，结合全屏弹幕提醒、任务循环和托盘常驻，适合专注工作与节奏化休息。

A Windows desktop Pomodoro timer with full-screen danmaku reminders, task cycling, and tray persistence for focused work and structured breaks.

## 功能特色 Features

### 1) 番茄钟与任务编排
- 支持工作/休息任务列表，按顺序执行。
- 支持循环模式与非循环模式。
- 支持分钟小数时长（例如 0.1 分钟）。
- 运行中可开始、暂停、重置，并同步状态。

- Ordered work/rest task list execution.
- Loop mode and non-loop mode supported.
- Decimal minute durations (for example, 0.1 min).
- Start, pause, and reset controls with synchronized state.

### 2) 全屏弹幕提醒
- 提醒时启用覆盖层弹幕，支持点击任意弹幕关闭。
- 可配置文案、颜色、字体大小、速度、数量、阴影、音效。
- 支持疏密度参数，控制弹幕在屏幕上的分布范围。
- 15 秒自动清空机制，防止提醒长期占屏。

- Full-screen overlay danmaku with click-to-dismiss behavior.
- Configurable text, color, font size, speed, count, shadow, and sound.
- Sparsity control to adjust how widely messages are distributed.
- Forced auto-clear after 15 seconds to avoid persistent overlays.

### 3) 桌面应用体验
- 自定义无边框窗口与标题栏控制按钮。
- 系统托盘常驻，支持显示/隐藏主界面与退出。
- 主界面设置自动持久化，重启后保留配置。

- Frameless custom window with title-bar controls.
- Tray-resident behavior for show/hide and quit.
- Persistent configuration survives app restarts.

## 技术栈 Tech Stack
- Electron
- React
- TypeScript
- Vite

## 开发运行 Development

```bash
npm install
npm run dev
```

## 生产构建 Build

```bash
npm run build
```

## 生成免安装可执行文件 Portable EXE

```bash
npm run pack:dir
```

输出目录 Output:
- `release/win-unpacked/Focus Danmaku Timer.exe`
