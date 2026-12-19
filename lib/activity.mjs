/* Working-line state machine.
 *
 * The upstream status line was driven by a terminal UI event stream. AGH moves the
 * runtime facts (phase, running tool, elapsed time, open todos, jobs, context
 * pressure) through data instead of terminal callbacks, so the same folding rules
 * are kept here as a pure function: the caller passes one activity snapshot and
 * gets back the exact line, HUD suffix and elapsed label. Nothing in this module
 * reads a clock, a file or a network, which keeps every rendering deterministic.
 */

export const PHASES = ['thinking', 'streaming', 'tool', 'waiting', 'idle', 'done']

export const LANGUAGES = ['zh', 'en']
export const MODES = ['lively', 'minimal']

/** Frame presets: one visible tick frame sequence each. */
export const FRAME_PRESETS = Object.freeze({
  dots: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
  pulse: ['·', '•', '●', '•'],
  orbit: ['◐', '◓', '◑', '◒'],
  arrow: ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'],
  bar: ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█', '▇', '▆', '▅', '▄', '▃', '▂'],
  compact: ['|', '/', '-', '\\'],
})

export const DEFAULT_PRESET = 'dots'

export const PHRASES = Object.freeze({
  zh: {
    thinking: ['正在琢磨', '脑子里过一遍', '先把思路捋顺', '想清楚再动手'],
    streaming: ['正在输出', '已经开写', '字句正在落地', '往下写着'],
    tool: ['正在运行工具', '工具干着活', '手上有活', '开着工具跑'],
    waiting: ['等你一下', '排队中', '稍等片刻', '在等下一个信号'],
    idle: ['待命中', '先歇一口气', '准备好了'],
    done: ['干完了', '收工', '这一步结束'],
  },
  en: {
    thinking: ['Thinking it through', 'Mulling it over', 'Sorting the plan', 'Working it out'],
    streaming: ['Writing it out', 'Words in flight', 'Composing the answer', 'Drafting'],
    tool: ['Running a tool', 'Hands busy', 'Tool in motion', 'Working the tool'],
    waiting: ['Waiting on you', 'Queued up', 'Holding a moment', 'Waiting for a signal'],
    idle: ['Standing by', 'Taking a breath', 'Ready'],
    done: ['Done', 'Wrapped up', 'Step complete'],
  },
})

export function pick(list, tick = 0) {
  if (!Array.isArray(list) || list.length === 0) return ''
  const index = Math.abs(Math.trunc(Number.isFinite(tick) ? tick : 0)) % list.length
  return list[index]
}

export function clampDetail(value, limit = 40) {
  if (value === undefined || value === null) return ''
  const text = String(value).replace(/\s+/g, ' ').trim()
  const max = Math.max(8, Math.min(120, Number.isFinite(limit) ? Math.trunc(limit) : 40))
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(1, max - 1))}…`
}

export function formatElapsed(ms) {
  const value = Number.isFinite(ms) ? Math.max(0, Math.trunc(ms)) : 0
  const totalSeconds = Math.floor(value / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60)
    return `${hours}h${String(minutes % 60).padStart(2, '0')}m`
  }
  if (minutes > 0) return `${minutes}m${String(seconds).padStart(2, '0')}s`
  if (totalSeconds > 0) return `${totalSeconds}s`
  return `${value}ms`
}

function normalizePhase(phase) {
  return PHASES.includes(phase) ? phase : 'thinking'
}

function normalizeLang(lang) {
  return LANGUAGES.includes(lang) ? lang : 'zh'
}

/**
 * Render one working line.
 *
 * @param {object} input activity snapshot (all keys optional)
 * @returns {{line: string, lead: string, text: string, hud: string, elapsed: string,
 *            phase: string, lang: string, mode: string, frame: string}}
 */
export function renderActivity(input = {}) {
  const phase = normalizePhase(input.phase)
  const lang = normalizeLang(input.lang)
  const mode = MODES.includes(input.mode) ? input.mode : 'lively'
  const lively = mode !== 'minimal'
  const frames = FRAME_PRESETS[input.frames] || FRAME_PRESETS[DEFAULT_PRESET]
  const frame = pick(frames, input.tick ?? 0)
  const zh = lang === 'zh'

  const quiet = phase === 'idle' || phase === 'done'
  const lead = quiet ? (zh ? (phase === 'done' ? '完成' : '待命') : (phase === 'done' ? 'Done' : 'Idle')) : frame

  const detail = clampDetail(input.detail, input.detailLimit)
  const toolName = clampDetail(input.toolName, 32)
  const phrase = input.phrases === false
    ? ''
    : pick(PHRASES[lang][phase], input.tick ?? 0)

  let text
  if (phase === 'tool') {
    text = toolName
      ? (zh ? `运行 ${toolName}` : `Running ${toolName}`)
      : (zh ? '运行工具' : 'Running a tool')
    if (lively && phrase) text = `${text} · ${phrase}`
  } else {
    text = phrase || (zh ? '正在工作' : 'Working')
  }
  if (detail) text = `${text} · ${detail}`

  const elapsedMs = Number.isFinite(input.elapsedMs) ? Math.max(0, input.elapsedMs) : 0
  const elapsed = elapsedMs > 0 ? formatElapsed(elapsedMs) : ''

  const hudParts = []
  if (input.hud !== false) {
    const toolCount = Number.isFinite(input.toolCount) ? Math.max(0, Math.trunc(input.toolCount)) : 0
    const todoOpen = Number.isFinite(input.todoOpen) ? Math.max(0, Math.trunc(input.todoOpen)) : 0
    const jobsRunning = Number.isFinite(input.jobsRunning) ? Math.max(0, Math.trunc(input.jobsRunning)) : 0
    const contextPercent = Number.isFinite(input.contextPercent)
      ? Math.max(0, Math.min(100, Math.trunc(input.contextPercent)))
      : 0
    if (toolCount > 0) hudParts.push(zh ? `工具 ${toolCount}` : `tools ${toolCount}`)
    if (todoOpen > 0) hudParts.push(zh ? `待办 ${todoOpen}` : `todos ${todoOpen}`)
    if (jobsRunning > 0) hudParts.push(zh ? `任务 ${jobsRunning}` : `jobs ${jobsRunning}`)
    if (contextPercent > 0) {
      const warnAt = Number.isFinite(input.contextWarnAt) ? input.contextWarnAt : 80
      const dangerAt = Number.isFinite(input.contextDangerAt) ? input.contextDangerAt : 95
      const marker = contextPercent >= dangerAt ? '!' : contextPercent >= warnAt ? '·' : ''
      hudParts.push(`${zh ? '上下文' : 'ctx'} ${contextPercent}%${marker}`)
    }
  }
  const hud = hudParts.join(' | ')

  const line = [lead, text, elapsed].filter((part) => part).join(' ') + (hud ? `  (${hud})` : '')

  return {
    line,
    lead,
    text,
    hud,
    elapsed,
    phase,
    lang,
    mode,
    frame,
  }
}

export const DEFAULT_SETTINGS = Object.freeze({
  lang: 'zh',
  mode: 'lively',
  phrases: true,
  hud: true,
  frames: DEFAULT_PRESET,
  detailLimit: 40,
  contextWarnAt: 80,
  contextDangerAt: 95,
})

export function normalizeSettings(patch = {}) {
  const settings = { ...DEFAULT_SETTINGS }
  if (LANGUAGES.includes(patch.lang)) settings.lang = patch.lang
  if (MODES.includes(patch.mode)) settings.mode = patch.mode
  if (typeof patch.phrases === 'boolean') settings.phrases = patch.phrases
  if (typeof patch.hud === 'boolean') settings.hud = patch.hud
  if (patch.frames && FRAME_PRESETS[patch.frames]) settings.frames = patch.frames
  if (Number.isFinite(patch.detailLimit)) {
    settings.detailLimit = Math.max(8, Math.min(120, Math.trunc(patch.detailLimit)))
  }
  if (Number.isFinite(patch.contextWarnAt)) {
    settings.contextWarnAt = Math.max(0, Math.min(100, Math.trunc(patch.contextWarnAt)))
  }
  if (Number.isFinite(patch.contextDangerAt)) {
    settings.contextDangerAt = Math.max(0, Math.min(100, Math.trunc(patch.contextDangerAt)))
  }
  if (settings.contextDangerAt < settings.contextWarnAt) {
    settings.contextDangerAt = settings.contextWarnAt
  }
  return settings
}
