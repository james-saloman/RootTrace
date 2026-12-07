# Datacenter Simulator design system

Files: `styles/tokens.css` (variables) · `styles/ui.css` (base components) · `docs/design-system.html` (live style guide) · `index.html` (the app, which only consumes tokens).
The brief asked for React + TS + a `tailwind.config.ts`; this project is a single no-build HTML app, so the same system is delivered as CSS variables, vanilla component CSS, and an inline Tailwind CDN theme that maps to the tokens (`tailwind.config=` in `index.html`).

## Principles
1. Diagram first: chrome is quiet. 2. Colour means state, never decoration (3D bodies are matte slate; only rings, cables, meters, flow dots carry state colour). 3. Dense, tabular numbers (`.num`, mono). 4. Every state = colour + icon + text (`.pill`, `.alarm-row`, legend). 5. Motion explains cause and effect (flow dots, panel slide, value flash); `prefers-reduced-motion` freezes flow dots and removes flashes/pulse.

## Rules
- **Never hardcode hex** in CSS, JS or Tailwind classes. CSS: `var(--token)`. Tailwind: theme names (`text-secondary`, `bg-panel`…). JS/Three.js/canvas: `getToken('--src-utility')` / `tokHex()` (hex tokens only).
- Axis colours `--axis-x/y/z`: camera gizmo only (orientation, not state); letters use `--bg-app` on the filled end.
- Source colours: Utility `--src-utility`, Generator `--src-generator`, Battery `--src-battery`, dead `--state-deenergized`, fault/tripped `--state-fault`, breaker open/closed `--state-open`/`--state-closed`. Severity (ISA-18.2): `--sev-critical/high/medium/low`.
- Use `-bg` / `-border` / `-glow` variants for tinted surfaces; use the `-text` variants when a colour is used **as text** and its base value is below 4.5:1.
- Elevation = surface colour + 1px border. Shadows only on the inspector (`--shadow-panel`) and popovers/modals/toasts (`--shadow-popover`).
- Layout constants: sidebar 280, inspector 400 (340–520), top bar 48, playback bar 56 (`--sidebar-w` …). Below 1024px the sidebar becomes a ☰ overlay and the inspector a bottom sheet. Touch targets 40px on coarse pointers.
- Selection: 2px-style outline in `--accent` in 3D (`Box3Helper`, WebGL lines are 1px so it is doubled) and the same accent as the focus ring in the UI.

## Do / Don't
- Do add a state by adding a pill variant + icon + text. Don't signal state by colour alone.
- Do use `.tile` for readouts (`label`, mono value, unit, trend arrow, flash, optional `.bar`). Don't invent per-feature card styles. One agreed exception: the inspector's "Now" card (`.now`) takes a state stripe, and a border and glow only when abnormal. Its mini-map (`.mm`) uses the source/state tokens, with arrows instead of moving dashes under reduced motion. Preview mode is marked by a dashed `--accent` notice and a muted dead-area outline, never by new colours. Notices over the 3D view go in `#notes` so they stack.

Sidebar: tours side by side, scenarios grouped under short headings, Reset pinned at the bottom. A scenario keeps its name; active = state colour, left bar and `✖`/`◆` text with the next action.

Inspector: sticky header, then cards. Only live information (state sentence, map, feeds) is open by default; written text goes in a `.fold` whose summary row says what is inside (hint or severity pill). Chip lists longer than four fold into `+N more`, never hiding a tripped feed.

Readings tiles: a bar only against a real limit, with the limit written below it. Event hints use `.cause`. Live regions are written only when their content changes. Hidden panels must leave the tab order (`visibility:hidden` or `inert`).
- Do confirm control actions with `ask()` (modal). Don't use `window.confirm`.
- Don't tint 3D bodies by equipment type; don't use `--accent` for state.

## Add a token
1. Add `--name` to `:root` in `styles/tokens.css` (+ light override if it is a colour) and `-bg/-border/-glow` variants for semantic colours.
2. If Tailwind needs it, add it to the `tailwind.config` theme in `index.html` as `var(--name)`.
3. If Three.js/canvas needs it, keep it 6-digit hex and read it with `tokHex('--name')`.
4. Add it to the swatch list in `docs/design-system.html` and re-check contrast below.

## Contrast (WCAG AA, 4.5:1 for text; computed, dark theme)
| Text colour token | app | panel | raised | hover |
|---|---|---|---|---|
| `--text-primary` | 16.04 | 14.86 | 13.61 | 11.99 |
| `--text-secondary` | 7.91 | 7.33 | 6.71 | 5.91 |
| `--text-muted` | 6.19 | 5.74 | 5.25 | 4.63 |
| `--accent` | 8.95 | 8.29 | 7.59 | 6.69 |
| `--src-utility` | 10.61 | 9.83 | 9.00 | 7.93 |
| `--src-generator` | 8.93 | 8.27 | 7.57 | 6.67 |
| `--src-battery` | 7.05 | 6.53 | 5.98 | 5.27 |
| `--state-closed` | 9.98 | 9.24 | 8.46 | 7.46 |
| `--sev-high` | 6.84 | 6.34 | 5.80 | 5.11 |
| `--sev-medium` | 10.00 | 9.26 | 8.48 | 7.47 |
| `--sev-ok` | 8.42 | 7.79 | 7.14 | 6.29 |
| `--state-deenergized-text` | 7.48 | 6.93 | 6.34 | 5.59 |
| `--state-open-text` | 7.48 | 6.93 | 6.34 | 5.59 |
| `--state-fault-text` | 6.93 | 6.42 | 5.88 | 5.18 |
| `--sev-critical-text` | 6.93 | 6.42 | 5.88 | 5.18 |
| `--sev-low-text` | 7.54 | 6.99 | 6.40 | 5.64 |

| Rejected as text (kept for fills/strokes) | app | panel | raised | hover |
|---|---|---|---|---|
| `--text-muted (brief value #66738F)` | 4.03 ✗ | 3.73 ✗ | 3.42 ✗ | 3.01 ✗ |
| `--state-deenergized (as text)` | 2.53 ✗ | 2.34 ✗ | 2.15 ✗ | 1.89 ✗ |
| `--state-open (as text)` | 4.03 ✗ | 3.73 ✗ | 3.42 ✗ | 3.01 ✗ |
| `--state-fault (as text)` | 5.10 | 4.72 | 4.32 ✗ | 3.81 ✗ |
| `--sev-low (as text)` | 5.21 | 4.83 | 4.42 ✗ | 3.90 ✗ |

**Deviations from the brief (to meet AA):** `--text-muted` is `#8593AE` (brief `#66738F` = 3.73:1 on panel). `--state-deenergized`, `--state-open`, `--state-fault`, `--sev-critical`, `--sev-low` keep the brief values for fills, strokes, rings, stripes (graphics need 3:1, and de-energized grey is intentionally dim), and get `-text` variants for text. `--sev-critical` on raised surfaces is 4.32:1 so critical text uses `--sev-critical-text`.

## Delivered vs brief
Delivered in the app: Button (primary/secondary/ghost/danger), IconButton, SegmentedControl (speed), Input/Search + Ctrl/⌘K CommandPalette, Tabs, StatusPill, Card, ReadoutTile (+Bar), Table, AlarmRow, Legend, SidePanel/BottomSheet, Modal, Toast, Tooltip, sparkline-style canvas trends. Not built (no use in this app): Toggle, Slider, Tag/DifficultyChip, Sidebar completed checkmarks, Timeline/Scrubber, radial Gauge, HexByteView, light-theme QA (tokens exist under `[data-theme=light]`, untested).
