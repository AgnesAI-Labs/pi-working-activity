# pi-working-activity (AGH)

A live working line for AGH sessions: playful bilingual phase copy, the running tool,
elapsed time, a compact context/todo/job HUD and selectable frame presets.

Upstream animated a terminal status line from its own terminal event stream. The
conversion keeps the same working-activity state machine and publishes it on AGH
surfaces that the host exposes:

- `projections` — the plugin registers the `working.activity` projection, which folds
  `session/start`, `turn/start`, `turn/end`, `tool/call` and `tool/result` events into
  the current phase, running tool, tool count and turn start. The line is therefore
  derived from real session activity instead of being typed by hand.
- `working_activity_line` — render one deterministic line from the projection, with
  optional overrides (phase, tool, detail, elapsed, HUD counts, language, mode, tick).
- `working_activity_frames` — list phases, frame presets and elapsed-time formatting.
- `working_activity_settings` — read the persisted settings from the AGH profile store.
- `working_activity_configure` — merge and persist a settings patch in that store.
- the bundled `working-activity` skill, registered with its full body.

Settings use the host-owned profile store (`ctx.store`); the plugin provides no file-system paths of its own. A missing store or an unknown event falls back to
defined defaults instead of failing. No network access and no terminal dependency.

## License

MIT — see [LICENSE](LICENSE).
