/* pi-working-activity — live working line for AGH sessions.
 *
 * Upstream kept one working-activity state machine for the terminal status line:
 * short bilingual phase copy, the tool in flight, elapsed time and a compact
 * context/todo/job HUD. The conversion keeps that state machine and publishes it on
 * AGH surfaces that exist on the host:
 *
 *   - `projections`: on every turn and tool event the plugin folds a workingActivity
 *     projection (phase, running tool, tool count, turn start) that the host keeps in
 *     the session event log, so the line is derived from real activity instead of
 *     being typed by hand;
 *   - `tools`: read-only renderers turn the projection (or an explicit snapshot) into
 *     one deterministic line, and one effect tool persists settings through the
 *     host-owned profile store (`ctx.store`);
 *   - `skills`: one bundled skill explaining when to quote the line and how to tune it.
 *
 * No network access, no terminal dependency: every surface returns readable text and a
 * missing store or an unknown event falls back to a defined state.
 */

import { readFileSync } from 'node:fs'
import {
  DEFAULT_SETTINGS,
  FRAME_PRESETS,
  LANGUAGES,
  MODES,
  PHASES,
  formatElapsed,
  normalizeSettings,
  renderActivity,
} from './lib/activity.mjs'

const Kind = Symbol.for('TypeBox.Kind')

const str = (options = {}) => ({ [Kind]: 'String', type: 'string', ...options })
const num = (options = {}) => ({ [Kind]: 'Number', type: 'number', ...options })
const bool = (options = {}) => ({ [Kind]: 'Boolean', type: 'boolean', ...options })
const obj = (properties, required = []) => ({
  [Kind]: 'Object',
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

const EMPTY = obj({})

const text = (value) => ({ content: [{ type: 'text', text: String(value) }] })
const failure = (value) => ({ content: [{ type: 'text', text: String(value) }], isError: true })

const SKILL_BODY_URL = new URL('./skills/working-activity/SKILL.md', import.meta.url)

export const ACTIVITY_PROJECTION_KEY = 'working.activity'

/** Projection state: the smallest snapshot needed to render a live line. */
export function createActivityProjection() {
  return {
    name: ACTIVITY_PROJECTION_KEY,
    stateVersion: 1,
    maxStateBytes: 8192,
    inputEventTypes: ['session/start', 'turn/start', 'turn/end', 'tool/call', 'tool/result'],
    stateSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['phase', 'toolName', 'detail', 'toolCount', 'turnStartedAt'],
      properties: {
        phase: { type: 'string' },
        toolName: { type: 'string' },
        detail: { type: 'string' },
        toolCount: { type: 'number' },
        turnStartedAt: { type: ['number', 'null'] },
      },
    },
    init: () => ({ phase: 'idle', toolName: '', detail: '', toolCount: 0, turnStartedAt: null }),
    apply(state, event) {
      const data = event && typeof event === 'object' && event.data && typeof event.data === 'object' ? event.data : {}
      const type = event && typeof event === 'object' ? event.type : null
      if (type === 'session/start') {
        return { ...state, phase: 'idle', toolName: '', detail: '', toolCount: 0, turnStartedAt: null }
      }
      if (type === 'turn/start') {
        const startedAt = typeof data.at === 'number' ? data.at : Date.now()
        return { ...state, phase: 'thinking', toolName: '', detail: '', toolCount: 0, turnStartedAt: startedAt }
      }
      if (type === 'turn/end') return { ...state, phase: 'done', toolName: '', detail: '', turnStartedAt: null }
      if (type === 'tool/call') {
        const toolName = typeof data.name === 'string' ? data.name : typeof data.tool === 'string' ? data.tool : ''
        const detail = typeof data.detail === 'string' ? data.detail : ''
        return { ...state, phase: 'tool', toolName, detail, toolCount: state.toolCount + 1 }
      }
      if (type === 'tool/result') return { ...state, phase: 'thinking', toolName: '', detail: '' }
      return state
    },
  }
}

function storeOf(ctx) {
  return ctx && ctx.store && typeof ctx.store.get === 'function' ? ctx.store : null
}

function readSettings(store) {
  if (!store) return { settings: { ...DEFAULT_SETTINGS }, saved: false, warning: 'profile store unavailable' }
  try {
    const raw = store.get('settings')
    if (!raw || typeof raw !== 'object') return { settings: { ...DEFAULT_SETTINGS }, saved: false }
    return { settings: normalizeSettings(raw), saved: true }
  } catch (err) {
    return {
      settings: { ...DEFAULT_SETTINGS },
      saved: false,
      warning: `settings unreadable: ${(err && err.message) || err}`,
    }
  }
}

function writeSettings(store, patch) {
  if (!store) return { settings: normalizeSettings(patch), saved: false, warning: 'profile store unavailable' }
  const settings = store.transaction(() => {
    const current = readSettings(store).settings
    const next = normalizeSettings({ ...current, ...patch })
    store.set('settings', next)
    return next
  })
  return { settings, saved: true }
}

function describeSettings({ settings, saved, warning }) {
  return [
    `Working activity settings (${saved ? 'saved in the profile store' : 'defaults'})`,
    ...(warning ? [`warning: ${warning}`] : []),
    ...Object.entries(settings).map(([key, value]) => `${key}: ${JSON.stringify(value)}`),
    '',
    `phases: ${PHASES.join(', ')}`,
    `frame presets: ${Object.keys(FRAME_PRESETS).join(', ')}`,
  ].join('\n')
}

async function projectionState(ctx) {
  const projections = ctx && ctx.projections
  if (projections && typeof projections.read === 'function') {
    const owner = (ctx.self && typeof ctx.self.extId === 'string' && ctx.self.extId) || `ext:${name}/main`
    try {
      const result = await projections.read(`${owner}/${ACTIVITY_PROJECTION_KEY}`)
      if (result && result.status === 'available' && result.value && typeof result.value === 'object') {
        return result.value
      }
    } catch {
      // fall through to the profile store
    }
  }
  const store = storeOf(ctx)
  if (!store) return null
  try {
    const value = store.get(ACTIVITY_PROJECTION_KEY)
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

async function snapshotFor(args, ctx) {
  const store = storeOf(ctx)
  const merged = { ...((await projectionState(ctx)) || {}) }
  for (const [key, value] of Object.entries(args)) {
    if (value !== undefined && value !== null) merged[key] = value
  }
  if (typeof merged.turnStartedAt === 'number' && merged.elapsedMs === undefined) {
    merged.elapsedMs = Math.max(0, Date.now() - merged.turnStartedAt)
  }
  const saved = readSettings(store).settings
  for (const key of ['lang', 'mode', 'phrases', 'hud', 'frames', 'detailLimit', 'contextWarnAt', 'contextDangerAt']) {
    if (merged[key] === undefined) merged[key] = saved[key]
  }
  if (!merged.phase) merged.phase = 'idle'
  return merged
}

function buildLineTool() {
  return {
    name: 'working_activity_line',
    description:
      'Render one working-activity line from the workingActivity projection plus optional overrides (phase, running tool, detail, elapsed time, tool/todo/job counts, context pressure, language and mode). Read-only and deterministic.',
    parameters: obj({
      phase: str({ enum: PHASES, description: 'Current phase; defaults to the projected phase.' }),
      toolName: str({ description: 'Tool currently executing, if any.' }),
      detail: str({ description: 'Path, command or pattern to show beside the line.' }),
      elapsedMs: num({ description: 'Elapsed time for the current turn, in milliseconds.' }),
      toolCount: num({ description: 'Tools used so far in this turn.' }),
      todoOpen: num({ description: 'Open todo items.' }),
      jobsRunning: num({ description: 'Background jobs currently running.' }),
      contextPercent: num({ description: 'Context pressure in percent, 0-100.' }),
      contextWarnAt: num({ description: 'Warning threshold in percent; default 80.' }),
      contextDangerAt: num({ description: 'Danger threshold in percent; default 95.' }),
      lang: str({ enum: LANGUAGES, description: 'Line language; zh by default.' }),
      mode: str({ enum: MODES, description: 'lively adds the phrase flourish; minimal keeps functional labels.' }),
      phrases: bool({ description: 'Whether playful copy is used; default true.' }),
      hud: bool({ description: 'Whether the compact counts/context suffix is appended; default true.' }),
      frames: str({ enum: Object.keys(FRAME_PRESETS), description: 'Frame preset name; default dots.' }),
      detailLimit: num({ description: 'Maximum detail length, 8-120; default 40.' }),
      tick: num({ description: 'Frame/phrase cursor; increment to animate.' }),
    }),
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    async execute(args, ctx) {
      try {
        const input = args && typeof args === 'object' ? args : {}
        const rendered = renderActivity(await snapshotFor(input, ctx))
        return text(JSON.stringify(rendered, null, 2))
      } catch (err) {
        return failure(`Could not render the working line: ${(err && err.message) || err}`)
      }
    },
  }
}

function buildFramesTool() {
  return {
    name: 'working_activity_frames',
    description:
      'List the frame presets and phases available to the working line, plus the exact elapsed-time formatting rules. Read-only.',
    parameters: EMPTY,
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    async execute() {
      try {
        const presets = Object.entries(FRAME_PRESETS).map(([name, frames]) => ({ name, frames }))
        return text(JSON.stringify({
          phases: PHASES,
          presets,
          languages: LANGUAGES,
          modes: MODES,
          elapsedExamples: [0, 900, 12_000, 65_000, 3_600_000].map((ms) => ({
            ms,
            label: formatElapsed(ms),
          })),
        }, null, 2))
      } catch (err) {
        return failure(`Could not list frame presets: ${(err && err.message) || err}`)
      }
    },
  }
}

function buildSettingsTool() {
  return {
    name: 'working_activity_settings',
    description:
      'Read the persisted working-activity settings (language, mode, phrases, HUD, frame preset, thresholds, detail limit) from the AGH profile store. Read-only; never writes.',
    parameters: EMPTY,
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    async execute(_args, ctx) {
      try {
        return text(describeSettings(readSettings(storeOf(ctx))))
      } catch (err) {
        return failure(`Could not read working-activity settings: ${(err && err.message) || err}`)
      }
    },
  }
}

function buildConfigureTool() {
  return {
    name: 'working_activity_configure',
    description:
      'Update the persisted working-activity settings in the AGH profile store. Only supplied keys change; values are clamped to their documented ranges. Returns the merged settings.',
    parameters: obj({
      lang: str({ enum: LANGUAGES }),
      mode: str({ enum: MODES }),
      phrases: bool(),
      hud: bool(),
      frames: str({ enum: Object.keys(FRAME_PRESETS) }),
      detailLimit: num({ description: '8-120.' }),
      contextWarnAt: num({ description: '0-100.' }),
      contextDangerAt: num({ description: '0-100; never below the warning threshold.' }),
    }),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
    },
    async execute(args, ctx) {
      try {
        const patch = args && typeof args === 'object' ? args : {}
        return text(describeSettings(writeSettings(storeOf(ctx), patch)))
      } catch (err) {
        return failure(`Could not save working-activity settings: ${(err && err.message) || err}`)
      }
    },
  }
}

export const name = 'pi-working-activity'
export const inject = ['tools', 'skills', 'projections']

/**
 * Register the workingActivity projection, the line renderers and the bundled skill.
 *
 * @param {object} ctx AGH plugin context (tools, skills and projections surfaces).
 */
export function apply(ctx) {
  ctx.projections.register(createActivityProjection())
  for (const tool of [buildLineTool(), buildFramesTool(), buildSettingsTool(), buildConfigureTool()]) {
    ctx.tools.register(tool)
  }
  ctx.skills.register({
    name: 'working-activity',
    description: 'Render and persist a live working line: phase copy, running tool, elapsed time, compact HUD and frame presets.',
    body: readSkillBody(),
  })
}

export const main = { name, inject, apply }

function readSkillBody() {
  try {
    return readFileSync(SKILL_BODY_URL, 'utf8')
  } catch {
    return '# Working activity\n\nRender a working line with working_activity_line and persist knobs with working_activity_configure.'
  }
}
