# Design System & Style Guide: Editorial Warmth & Precision

## 1. Rules
- **Styling/Layout Only**: Never touch API calls, auth, routing, data logic, types, backend, or static export configuration.
- **Environment & Execution**: Windows cmd only. Never read `.env` or secret files. No git commits.
- **Dependencies**: No new dependencies except the 4 self-hosted fonts (`@fontsource/anton`, `@fontsource/pinyon-script`, `@fontsource-variable/archivo`, `@fontsource/space-mono`).
- **Media**: No image or video files. All iconography and motifs are inline SVG (<1.5KB each).
- **Process**: Read only files that must change, write each file once, no screenshots, no polish pass, exactly one `npm run build` at the end.
- **Fail-Safe**: Same error twice = STOP, report in 8 lines max. Final summary 8 lines max.

---

## 2. Engine (Homepage & Interactive Performance)
- **Scroll Engine**: One passive scroll listener throttled by `requestAnimationFrame` writes CSS variable `--p` (0 to 1) on each section. Zero React state updates per frame.
- **GPU Accelerated**: Animate `transform` and `opacity` only.
- **Backdrop Filter**: `backdrop-filter` is permitted on navigation only.
- **Lifecycle & Visibility**: Animations pause offscreen and when the browser tab is hidden (`document.hidden`).
- **Accessibility**: `prefers-reduced-motion` results in static layouts with no motion.
- **Mobile Phones (<=760px)**: Max 8 3D objects, no pointer parallax.
- **Pinned Sections**: 300vh scroll tracks with sticky inner containers; never trap or hijack scroll.

---

## 3. Typography & Fonts
Self-hosted via Fontsource packages:
- **`--font-display` (Anton)**: UPPERCASE, line-height 0.95; used for headings, big numbers, metric values, and logo mark.
- **`--font-script` (Pinyon Script)**: Accent phrases (one accent phrase per hero, rendered in Poppy).
- **`--font-body` (Archivo)**: All body text, descriptions, table contents, and inputs.
- **`--font-mono` (Space Mono)**: Captions, timestamps, code snippets, and badge tags like `[ VERIFIED · ID ]`.
- **Nav & Labels**: Archivo 600, 13px, uppercase, tracking 0.1em (`tracking-[0.1em] text-[13px] font-semibold uppercase`).
- **Font Stack Purge**: Remove all other fonts and `system-ui` fallback stacks.

---

## 4. Color Palette & Design Tokens
All colors are defined as CSS variables with corresponding Tailwind utility tokens. No hardcoded hex values in component markup.

### Light Mode
- **Page Background (`--bg`)**: `#FBF4DC`
- **Paper / Surface (`--paper`)**: `#FFFBEF`
- **Sand / Secondary Surface (`--sand`)**: `#F1E6C8`
- **Ink / Primary Text (`--ink`)**: `#1E1512`
- **Muted / Secondary Text (`--muted`)**: `#6B5E55`
- **Line / Border Hairline (`--line`)**: `rgba(30, 21, 18, 0.12)`

### Hues & Accents
- **Poppy (`poppy`)**: `#D7261E` (hover `#B01E17`; **ONLY** primary button color; text on it `#FFF8E8`)
- **Tangerine (`tangerine`)**: `#F28C28`
- **Gold (`gold`)**: `#E8B923`
- **Cerulean (`cerulean`)**: `#A5BCD6` (deep `#5F86B5`, pale `#E1EAF4`)
- **Teal (`teal`)**: `#1F7A87` (text on it: cream `#FFF8E8`)
- **Sage (`sage`)**: `#8FA05A` (pale `#E3E9C9`)
- **Pink (`pink`)**: `#F29CC0` (pale `#FBDDEA`)
- **Peach (`peach`)**: `#F8D9BC`
- **Yellow (`yellow`)**: `#F5EFC6`
- **Wine (`wine`)**: `#5C1118` (destructive actions, dark accents)
- **Night (`night`)**: `#0F1A30` (night-2: `#16264A`)

### Readability & Contrast Rules
- Text on **tangerine, gold, sage, pink, peach, cerulean, yellow** MUST be **ink** (`#1E1512`).
- **NEVER** use tangerine, gold, or pink as text on cream / paper.
- Text on **poppy** and **teal** is cream (`#FFF8E8`).

### Dark Mode
- **Background (`--bg`)**: `#14100F`
- **Paper / Surface (`--paper`)**: `#1E1816`
- **Sand / Elevated (`--sand`)**: `#2A211E`
- **Ink / Text (`--ink`)**: `#FBF4DC`
- **Muted (`--muted`)**: `rgba(251, 244, 220, 0.62)`
- **Line (`--line`)**: `rgba(251, 244, 220, 0.12)`
- **Chips**: Hue at 18% opacity with cream text.
- **Shadows**: Borders only, no shadows in dark mode.

### Accent Per Page (`data-hue`)
Pages define `data-hue` on their container, dynamically setting `--accent`, `--accent-soft`, and `--accent-ink`:
- `/dashboard`: `tangerine`
- `/clients`, `/agent-activity`: `teal`
- `/import`, `/whatsapp`: `sage`
- `/review`: `pink`
- `/opportunities`: `gold`
- `/commissions`: `wine`
- `/search`: `cerulean`
- `/command-center`, `/ai-builder`: `night`
- `/developers`: `night`
- `/settings`: `teal`

### Chart Series Color Order
1. `--accent` (Page accent)
2. `cerulean-deep` (`#5F86B5`)
3. `tangerine` (`#F28C28`)
4. `sage` (`#8FA05A`)
5. `pink` (`#F29CC0`)

---

## 5. Homepage Design Patterns

Specific to `src/components/landing/` — supplement the general engine rules in §2.

### 3D Cube Verb Flipper (Hero)
- **Faces**: 4 (Reconcile / Remember / Reply / Build); each face `i` is `rotateX(90deg × i) translateZ(halfHeight)`.
- **Interval**: 2200ms between flips.
- **Transition**: 800ms, `cubic-bezier(.77, 0, .18, 1)`.
- **Mechanics**: The cube wrapper applies `rotateX(-90deg × step)` on a keyframe; `perspective: 1200px; transform-style: preserve-3d`.
- **Reduced motion**: Static, shows first verb only.

### S-Curve 3D Objects (`Objects3D`)
- **Count**: 10 total (4 gold coins, 1 tangerine % coin, 2 rings (teal + poppy), 2 cerulean cubes (6 faces), 1 gem polygon).
- **Layout**: Objects placed along a wide S-curve path using absolute positioning; 3 depth layers (`z-index` + `scale` for parallax feel).
- **Pointer tilt**: Up to ±8° `rotateX` / `rotateY` via `mousemove` on the section wrapper; disabled on mobile (≤760px).
- **Sparkles**: 20 `::before` / `::after` CSS sparkle pseudo-elements scattered around objects.
- **Mobile cap**: max 8 objects rendered, no pointer parallax.

### Pinned Section Pattern (Takeover & Steps)
Each pinned section uses a **300vh scroll track**:
```css
.section { height: 300vh; }
.inner   { position: sticky; top: 0; height: 100vh; overflow: hidden; }
```
`--p` (0–1) drives all child animations via `calc()`. Never traps or hijacks scroll.

### Dual AgentCube 3D Boxes
- **Perspective**: `1600px; transform-style: preserve-3d` on each box wrapper.
- **Face placement**: `rotateX(90deg × i) translateZ(boxHalfHeight)` for each face `i`.
- **Step rotation**: Box applies `rotateX(-90deg × step)` over **900ms**, `cubic-bezier(.77, 0, .18, 1)`.
- **Stagger**: Right box starts its rotation **80ms** after the left box.
- **Controls**: Dot indicators (left), circular ↑↓ arrow buttons (right), keyboard (↑/↓), touch swipe, mouse-wheel snap while in viewport (never traps scroll globally).
- **Auto-advance**: Steps forward every 4s until the user interacts.
- **Reduced motion**: Crossfade between faces instead of rotate.
- **Mobile (≤760px)**: Stacked vertically, single box per row.

---

## 5. Shape, Component Styles & Elevation
- **Cards**: `rounded-[24px]` (24px radius), 1px line border (`var(--line)`), shadow `0 10px 30px rgba(30,21,18,.07)` in light mode (zero shadow in dark mode).
- **Controls**: Pill radius (`rounded-full`) for buttons, chips, badges, and tabs.
- **Buttons**:
  - *Primary*: Poppy (`#D7261E`), cream text (`#FFF8E8`), hover Poppy Dark (`#B01E17`).
  - *Secondary*: 1.5px ink outline (`border-[1.5px] border-ink bg-transparent text-ink hover:bg-sand/40`).
  - *Destructive*: Wine (`#5C1118`) with cream text.
- **Tabs**: Active tab is an ink pill (`bg-ink text-paper`).
- **Progress Bar**: Track is `sand`, fill is `--accent`.
- **Focus Ring**: `2px solid var(--poppy)` (`#D7261E`).
- **StatCard**: Tinted with soft pastel backgrounds (`accent-soft`, `peach`, `cerulean-pale`, `sage-pale`, `pink-pale`, `yellow`), with big metric numbers rendered in uppercase Anton (`font-display`).

---

## 6. Motifs & Visual Elements (`Art.tsx`)
Inline SVG only, flat token fills, <1.5KB each:
- `leaf`
- `monstera`
- `five-petal flower`
- `fern`
- `arch-frame`
- `sun`
- `squiggle`
- `rupee coin`
- `sparkle`

Pattern components:
- `Marquee`: Giant repeating Anton uppercase words, CSS marquee loop, pauses offscreen / reduced-motion.
- `TiltedCard`: Paper card rotated -4deg with mono label row (`[ VERIFIED · ID ]`).
- `Sticker`: Rotated pill with mono or display label.
- `ArchCard`: Arch-top card (top radius arched, bottom rounded 24px).
