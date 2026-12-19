---
name: working-activity
description: Render and persist the live working line (phase copy, running tool, elapsed time, compact HUD, frame presets) for AGH sessions.
---

# Working activity

Use this skill when a session should show, quote or tune its own working line instead of
inventing progress prose.

## Render a line

Call `working_activity_line` with the facts you already have:

- `phase`: `thinking`, `streaming`, `tool`, `waiting`, `idle` or `done`.
- `toolName` / `detail`: the tool in flight and one short path, command or pattern.
- `elapsedMs`: elapsed time for the current turn.
- `toolCount`, `todoOpen`, `jobsRunning`, `contextPercent`: compact HUD inputs.
- `lang`: `zh` or `en`. `mode`: `lively` or `minimal`.
- `tick`: increment on each redraw so the frame and phrase rotate.

The tool is pure: the same input renders the same line, so it is safe to call for a
snapshot, a transcript or a test.

## Presets

`working_activity_frames` lists frame presets (`dots`, `pulse`, `orbit`, `arrow`, `bar`,
`compact`), the six phases and the elapsed-time format examples.

## Live state

The plugin registers the `working.activity` projection: on `turn/start`, `tool/call`,
`tool/result` and `turn/end` events it folds the current phase, running tool, tool count
and turn start. `working_activity_line` reads that state when called without arguments,
so the line follows real activity. Pass `phase`, `toolName`, `detail`, `elapsedMs` or the
HUD counts only to override or to render a historical snapshot.

## Settings

`working_activity_settings` reads the persisted settings from the AGH profile store.
`working_activity_configure` merges a partial patch and saves it there in one transaction.
Supported keys: `lang`, `mode`, `phrases`, `hud`, `frames`, `detailLimit`,
`contextWarnAt`, `contextDangerAt`. Nothing else is persisted.

Keep the line short: one frame, one action, one elapsed label and an optional HUD. Do not
put model-facing instructions or secrets in the detail field.
