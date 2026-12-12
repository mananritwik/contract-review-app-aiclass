# Design system

The tokens and rules behind `style.css`. Navy carries structure and actions; orange is the accent that marks what matters (focus, citations, the brand). Everything is tuned for long reading sessions: calm surfaces, high text contrast, generous spacing.

**The one rule:** `style.css` uses only the tokens below. No raw hex colors, font sizes, spacing or radii outside `:root`. If a new value seems needed, add a token here first.

## Color

### Light theme

| Token | Value | Use |
|---|---|---|
| `--navy-900` | `#0b1f3a` | Body text (`--ink`) |
| `--navy-800` | `#13294d` | Primary hover |
| `--navy-700` | `#1b3a6b` | Primary actions, user bubble (`--primary`) |
| `--navy-100` | `#e3e9f3` | Soft navy fills: avatar, chips on hover |
| `--navy-50` | `#eef2f8` | Assistant bubble |
| `--orange-700` | `#b4500b` | Orange **text** (only shade that passes 4.5:1 on white) |
| `--orange-600` | `#d9620c` | Accent **non-text**: focus ring, citation rule, brand mark, spinner (3.7:1 on white) |
| `--orange-50` | `#fff4eb` | Soft orange fills: badge, drag-over |
| `--on-accent` | white (dark theme: `--navy-900`) | Icon or text placed on an orange fill |
| `--gray-bg` | `#f4f6fa` | Page background |
| `--surface` | `#ffffff` | Panels |
| `--surface-2` | `#f7f9fc` | Recessed areas: file card, dropzone |
| `--border` | `#e2e8f0` | Default 1px borders |
| `--border-strong` | `#cbd5e1` | Inputs, dashed dropzone |
| `--muted` | `#52627a` | Secondary text (6.2:1 on white) |
| `--danger` | `#b42318` | Errors |
| `--success` | `#15803d` | Status dot |
| `--success-soft` | `#ecfdf3` | Success icon fill (feedback sent) |
| `--overlay` | `rgba(11, 31, 58, 0.45)` | Modal backdrop |

Dark theme (`prefers-color-scheme: dark`) remaps the same semantic tokens: navy surfaces (`#0a1628` / `#0f1f38`), primary `#2d5aa3`, orange `#f6a15a`, ink `#e6ecf5`, muted `#95a5bd`. Every text pair passes WCAG AA (4.5:1) in both themes; every focus ring and border accent passes 3:1.

### Color rules

- **Navy = structure and action.** Buttons, the send button, user bubbles, headings.
- **Orange = accent, used sparingly.** Focus rings, citation markers, the brand mark, progress. Never as a button fill with white text (fails contrast); never for body text except `--orange-700`.
- **Semantic colors only for meaning.** Red for errors, green for the live status dot.

## Typography

Fonts: **Inter** for UI, **Source Serif 4** for the brand name, headings and quoted contract text (citations), so contract language reads differently from app language.

| Token | Size / line height | Use |
|---|---|---|
| `--text-xs` | 12px / 16px | Captions, hints, labels, badges, avatar initials |
| `--text-sm` | 14px / 20px | Body, buttons, chat, citations |
| `--text-md` | 16px / 24px | Panel titles |
| `--text-lg` | 20px / 28px | Brand name, dropzone title |

Weights: 400 regular, 500 medium (buttons, file name), 600 semibold (titles, labels). Uppercase labels use `--text-xs` with `0.06em` tracking. All line heights sit on the 4px grid.

## Spacing (4px grid)

| Token | Value |
|---|---|
| `--space-1` | 4px |
| `--space-2` | 8px |
| `--space-3` | 12px |
| `--space-4` | 16px |
| `--space-5` | 20px |
| `--space-6` | 24px |
| `--space-8` | 32px |
| `--space-10` | 40px |
| `--space-12` | 48px |
| `--space-14` | 56px |

Every margin, padding, gap and fixed size (icons, buttons, bars) is a multiple of 4. Panel content uses `--space-5` (20px) side padding throughout so edges line up. Fixed heights: top bar and panel headers 56px, send button 36px, avatars 32px.

## Border radius

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 4px | Small inner elements: citations, bubble "tail" corner |
| `--radius-md` | 8px | Controls: buttons, send button, file and brand icons, toast |
| `--radius-lg` | 12px | Containers: panels, composer, dropzone, bubbles |
| `--radius-full` | 9999px | Pills and circles: badge, chips, avatars, dots |

Rules: a nested element never has a larger radius than its container; pick by role (container, control, inner, pill), not by size.

## Borders, elevation, motion

| Token | Value |
|---|---|
| `--border-width` | 1px (all borders) |
| `--border-width-thick` | 2px (dashed dropzone, spinner, focus ring) |
| `--border-width-accent` | 4px (citation left rule) |
| `--shadow-1` | Panels: soft 1px + 4px navy-tinted shadow |
| `--shadow-2` | Modals: 12px 32px navy-tinted shadow |
| `--duration-fast` | 150ms (hover, focus) |
| `--duration-base` | 200ms (toast, message entrance) |

## Forms and modal (Feedback)

- **Modal:** native `<dialog>`, `--modal-width` (520px), `--radius-lg`, `--shadow-2`, `--overlay` backdrop. Header matches panel headers (56px, serif title). Esc, the X and the backdrop close it, except while a submission is in flight.
- **Inputs:** 40px min height, `--border-strong`, `--radius-md`; focus uses the composer treatment (orange border + `--accent-soft` ring). Invalid: `--danger` border and a 12px error line under the field. 16px text under 560px so iOS doesn't zoom.
- **Rating:** five native radios styled as 40px segments (48px on phones); selected = `--primary` fill.
- **Buttons:** new `.btn-secondary` (outlined, used for the navbar Feedback button). Primary shows a spinner and "Sending…" while busy.
- **Form error:** `--danger-soft` banner with `--danger-border` above the fields.

## Chat history

- **Modal:** the Feedback modal pattern at `--modal-width-wide` (720px). A back icon button appears beside the title in a conversation.
- **Contract rows:** full-width ghost buttons. The 40px `PDF` file tile, name (medium, truncated), a 12px muted meta line (questions · last message), an optional orange `badge` ("Open now") and a chevron.
- **Conversation:** rendered with the live chat's own `.message` and `.bubble` components, so saved turns look identical to live ones.
- **States:** loading uses skeleton rows (`--surface-2`, pulsing; static when reduced motion is on); empty and error reuse the dropzone's 56px icon tile, with a danger tint for errors and a primary "Try again" button.
- **Restored conversation in the live thread:** uppercase 12px dividers ("3 earlier questions", "New questions") with `--border` rules on both sides.
- **Phones:** the top bar's Chat history and Feedback buttons become icon-only (each keeps its `aria-label`).
