import { useEffect, useMemo, useState } from 'react'
import './App.css'

type TaskType = 'work' | 'rest'

type TaskItem = {
  id: string
  type: TaskType
  title: string
  durationMinutes: number
}

type ReminderSettings = {
  workText: string
  restText: string
  color: string
  fontSize: number
  count: number
  speed: number
  sparsity: number
  shadow: boolean
  sound: boolean
}

type TimerState = {
  tasks: TaskItem[]
  loopTasks: boolean
  settings: ReminderSettings
  running: boolean
  currentTaskIndex: number
  secondsLeft: number
  currentTask: TaskItem | null
  reminderVisible: boolean
}

const fallbackSettings: ReminderSettings = {
  workText: '工作阶段已开始，专注冲刺',
  restText: '休息阶段已开始，放松一下',
  color: '#ffe082',
  fontSize: 64,
  count: 6,
  speed: 280,
  sparsity: 0.1,
  shadow: true,
  sound: true,
}

const fallbackTasks: TaskItem[] = [
  { id: 'work-default', type: 'work', title: '工作', durationMinutes: 25 },
  { id: 'rest-default', type: 'rest', title: '休息', durationMinutes: 5 },
]

function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds)
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function createTask(type: TaskType): TaskItem {
  return {
    id: `${type}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    type,
    title: type === 'work' ? '工作' : '休息',
    durationMinutes: type === 'work' ? 25 : 5,
  }
}

// 数字输入框：输入期间不校验，onBlur 时才求値并更新
function NumericInput({
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  const [display, setDisplay] = useState(() => String(value))
  useEffect(() => {
    setDisplay(String(value))
  }, [value])
  return (
    <input
      type="number"
      value={display}
      min={min}
      max={max}
      step={step}
      onChange={(e) => setDisplay(e.target.value)}
      onBlur={() => {
        const v = Number(display)
        const clamped = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min
        setDisplay(String(clamped))
        onChange(clamped)
      }}
    />
  )
}

function App() {
  const [state, setState] = useState<TimerState>({
    tasks: fallbackTasks,
    loopTasks: true,
    settings: fallbackSettings,
    running: false,
    currentTaskIndex: 0,
    secondsLeft: fallbackTasks[0].durationMinutes * 60,
    currentTask: fallbackTasks[0],
    reminderVisible: false,
  })

  const [draftTasks, setDraftTasks] = useState<TaskItem[]>(fallbackTasks)
  const [draftSettings, setDraftSettings] = useState<ReminderSettings>(fallbackSettings)
  const [isMaximized, setIsMaximized] = useState(false)
  const hasApi = useMemo(() => typeof window.timerApi !== 'undefined', [])

  useEffect(() => {
    if (!hasApi) return

    let mounted = true
    window.timerApi.getState().then((snapshot) => {
      if (!mounted) return
      setState(snapshot)
      setDraftTasks(snapshot.tasks)
      setDraftSettings(snapshot.settings)
    })

    const unsubscribe = window.timerApi.onStateUpdated((snapshot) => {
      setState(snapshot)
    })

    window.timerApi.isWindowMaximized().then((value) => setIsMaximized(value))
    const unsubscribeWindowState = window.timerApi.onWindowMaximizedChanged((maximized) => {
      setIsMaximized(maximized)
    })

    return () => {
      mounted = false
      unsubscribe()
      unsubscribeWindowState()
    }
  }, [hasApi])

  // 自动保存设置
  useEffect(() => {
    if (!hasApi) return
    const timer = setTimeout(() => {
      window.timerApi.updateSettings(draftSettings)
    }, 800)
    return () => clearTimeout(timer)
  }, [draftSettings, hasApi])

  const updateDraftTask = (index: number, patch: Partial<TaskItem>) => {
    setDraftTasks((prev) => prev.map((task, i) => (i === index ? { ...task, ...patch } : task)))
  }

  const applyTasks = async () => {
    if (!hasApi || draftTasks.length === 0) {
      return
    }
    const next = await window.timerApi.updateTasks(draftTasks)
    setState(next)
    setDraftTasks(next.tasks)
  }

  const applySettings = async () => {
    if (!hasApi) return
    const next = await window.timerApi.updateSettings(draftSettings)
    setState(next)
    setDraftSettings(next.settings)
  }

  const applyLoopMode = async (enabled: boolean) => {
    if (!hasApi) return
    const next = await window.timerApi.updateLoopMode(enabled)
    setState(next)
  }

  const start = async () => {
    if (!hasApi) return
    window.timerApi.dismissReminder()
    const next = await window.timerApi.start()
    setState(next)
  }

  const pause = async () => {
    if (!hasApi) return
    window.timerApi.dismissReminder()
    const next = await window.timerApi.pause()
    setState(next)
  }

  const reset = async () => {
    if (!hasApi) return
    window.timerApi.dismissReminder()
    const next = await window.timerApi.reset()
    setState(next)
  }

  return (
    <main className="app-shell">
      <header className="window-titlebar">
        <div className="title-drag">
          <span>Focus Danmaku Timer</span>
          <span className="title-by-cursor">by cursor</span>
        </div>
        <div className="title-actions">
          <button className="title-btn" onClick={() => hasApi && window.timerApi.minimizeWindow()}>
            -
          </button>
          <button className="title-btn" onClick={() => hasApi && window.timerApi.toggleMaximizeWindow()}>
            {isMaximized ? '▢' : '□'}
          </button>
          <button className="title-btn title-btn-close" onClick={() => hasApi && window.timerApi.closeWindow()}>
            ×
          </button>
        </div>
      </header>

      <header className="hero-panel">
        <div className="hero-top">
          <div className="hero-left">
            <p className="eyebrow">Focus Danmaku Timer</p>
            <h1>{state.currentTask?.type === 'rest' ? '休息中' : '专注中'}</h1>
            <div className="controls">
              <button className="btn btn-accent" onClick={start}>
                开始
              </button>
              <button className="btn" onClick={pause}>
                暂停
              </button>
              <button className="btn" onClick={reset}>
                重置
              </button>
            </div>
          </div>
          <p className="countdown">{formatSeconds(state.secondsLeft)}</p>
        </div>
        <p className="status-line">
          当前任务: <strong>{state.currentTask?.title || '未设置'}</strong> | 运行状态:{' '}
          <strong>{state.running ? '计时中' : '已暂停'}</strong> | 弹幕提醒:{' '}
          <strong>{state.reminderVisible ? '显示中' : '未显示'}</strong>
        </p>
      </header>

      <section className="grid">
        <article className="panel">
          <h2>任务列表</h2>
          <p className="panel-tip">按顺序循环执行，可添加工作与休息任务。</p>
          <div className="task-list">
            {draftTasks.map((task, index) => (
              <div className="task-row" key={task.id}>
                <select
                  value={task.type}
                  onChange={(event) => updateDraftTask(index, { type: event.target.value as TaskType })}
                >
                  <option value="work">工作</option>
                  <option value="rest">休息</option>
                </select>
                <input
                  type="text"
                  value={task.title}
                  placeholder="任务名称"
                  maxLength={32}
                  onChange={(event) => updateDraftTask(index, { title: event.target.value })}
                />
                <NumericInput
                  value={task.durationMinutes}
                  min={0.1}
                  max={300}
                  step={0.1}
                  onChange={(v) => updateDraftTask(index, { durationMinutes: v })}
                />
                <span className="unit">分钟</span>
                <button
                  className="danger"
                  onClick={() => setDraftTasks((prev) => prev.filter((_, i) => i !== index))}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
          <div className="row-actions">
            <button className="btn" onClick={() => setDraftTasks((prev) => [...prev, createTask('work')])}>
              添加工作
            </button>
            <button className="btn" onClick={() => setDraftTasks((prev) => [...prev, createTask('rest')])}>
              添加休息
            </button>
            <button className="btn btn-accent" onClick={applyTasks}>
              保存任务
            </button>
          </div>
          <div className="toggle-row loop-block">
            <label>
              <input
                type="checkbox"
                checked={state.loopTasks}
                onChange={(event) => applyLoopMode(event.target.checked)}
              />
              任务列表循环执行
            </label>
          </div>
        </article>

        <article className="panel">
          <h2>弹幕提醒设置</h2>
          <p className="panel-tip">支持文字、颜色、大小、数量、速度、阴影和音效。</p>

          <label>
            工作弹幕文案
            <input
              type="text"
              value={draftSettings.workText}
              maxLength={120}
              onChange={(event) =>
                setDraftSettings((prev) => ({ ...prev, workText: event.target.value }))
              }
            />
          </label>

          <label>
            休息弹幕文案
            <input
              type="text"
              value={draftSettings.restText}
              maxLength={120}
              onChange={(event) =>
                setDraftSettings((prev) => ({ ...prev, restText: event.target.value }))
              }
            />
          </label>

          <div className="setting-row two-columns">
            <label>
              颜色
              <input
                type="color"
                value={draftSettings.color}
                onChange={(event) =>
                  setDraftSettings((prev) => ({ ...prev, color: event.target.value }))
                }
              />
            </label>

            <label>
              字体大小 (px，最大可达全屏高度)
              <NumericInput
                value={draftSettings.fontSize}
                min={16}
                max={2000}
                onChange={(v) => setDraftSettings((prev) => ({ ...prev, fontSize: v }))}
              />
            </label>
          </div>

          <div className="setting-row two-columns">
            <label>
              弹幕数量
              <NumericInput
                value={draftSettings.count}
                min={1}
                max={30}
                onChange={(v) => setDraftSettings((prev) => ({ ...prev, count: v }))}
              />
            </label>

            <label>
              滚动速度 (px/s)
              <NumericInput
                value={draftSettings.speed}
                min={60}
                max={1600}
                onChange={(v) => setDraftSettings((prev) => ({ ...prev, speed: v }))}
              />
            </label>
          </div>

          <div className="setting-row two-columns">
            <label className="sparsity-label">
              <span>画面留白 (0.1~1.0)</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.1}
                  value={draftSettings.sparsity}
                  onChange={(event) =>
                    setDraftSettings((prev) => ({ ...prev, sparsity: Number(event.target.value || 0.1) }))
                  }
                  style={{ flex: 1 }}
                />
                <span style={{ minWidth: '32px', textAlign: 'right' }}>{draftSettings.sparsity.toFixed(1)}</span>
              </div>
            </label>
          </div>

          <div className="toggle-row">
            <label>
              <input
                type="checkbox"
                checked={draftSettings.shadow}
                onChange={(event) =>
                  setDraftSettings((prev) => ({ ...prev, shadow: event.target.checked }))
                }
              />
              启用阴影
            </label>
            <label>
              <input
                type="checkbox"
                checked={draftSettings.sound}
                onChange={(event) =>
                  setDraftSettings((prev) => ({ ...prev, sound: event.target.checked }))
                }
              />
              播放音效
            </label>
          </div>

          <div className="row-actions">
            <button className="btn btn-accent" onClick={applySettings}>
              保存设置
            </button>
            <button className="btn" onClick={() => window.timerApi.dismissReminder()}>
              立即关闭弹幕与音效
            </button>
          </div>
        </article>
      </section>
    </main>
  )
}

export default App
