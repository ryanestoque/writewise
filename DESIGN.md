---
name: WriteWise
description: Cursive Handwriting Assessment and Progress Monitoring System
colors:
  primary: "#1b6b63"
  primary-hover: "#145049"
  secondary: "#e4f1ef"
  secondary-foreground: "#145049"
  neutral-bg: "#f7f8f7"
  neutral-surface: "#ffffff"
  neutral-border: "#e3e6e4"
  neutral-text: "#1e2422"
  neutral-muted-text: "#5b6663"
  band-1: "#b6754a"
  band-1-text: "#8f4a21"
  band-2: "#c9a227"
  band-2-text: "#7a4e00"
  band-3: "#7c9b6e"
  band-3-text: "#36542c"
  band-4: "#4a8b5c"
  band-4-text: "#1a4a2b"
  destructive: "#9c4a2f"
typography:
  display:
    fontFamily: "Poppins, sans-serif"
    fontSize: "clamp(2rem, 5vw, 3rem)"
    fontWeight: 600
    lineHeight: 1.15
  headline:
    fontFamily: "Poppins, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
  title:
    fontFamily: "Poppins, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.35
  body:
    fontFamily: "Inter, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Inter, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.02em"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  compact: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "48px"
  3xl: "64px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.neutral-surface}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-foreground}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  card:
    backgroundColor: "{colors.neutral-surface}"
    textColor: "{colors.neutral-text}"
    rounded: "{rounded.xl}"
    padding: "24px"
  input:
    backgroundColor: "{colors.neutral-surface}"
    textColor: "{colors.neutral-text}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  chip-band-1:
    backgroundColor: "rgba(182, 117, 74, 0.15)"
    textColor: "{colors.band-1-text}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
---

# Design System: WriteWise

> ℹ️ **Design Guides Separation:** This root document defines the design tokens, visual system, typography, colors, and component specifications utilized by agentic tooling (e.g. Impeccable). For user journeys, full screen catalog, navigation flows, and interactive state specifications, consult [docs/DESIGN.md](docs/DESIGN.md).

## Overview

**Creative North Star: "The Warm Educational Studio"**

WriteWise is an objective, AI-driven cursive handwriting diagnostic tool bridging teachers and parents. The visual system resolves a core tension: precision where it builds scientific trust with educators, and warmth where it prevents anxiety for young learners and their families.

Surfaces are calibrated between data density and human reassurance. Analytical views (roster metrics, measurement tables, raw coordinates) adopt clean, flat geometry with sharp borders, while diagnostic feedback panels, assessment cards, and interactive controls use softly curved forms with gentle ambient warmth. The tone is developmental and non-evaluative—celebrating progress rather than applying punitive grading.

**Key Characteristics:**
- **Developmental Non-Evaluative Framing:** Four-tier growth spectrum (Needs Improvement, Developing, Satisfactory, Excellent) using warm terracotta, gold, sage, and forest green—completely replacing alarm-coded red traffic lights.
- **Split-Form Precision:** Crisp, flat borders on data-dense data tables paired with rounded (8–12px), soft-shadowed surfaces on interactive and feedback elements.
- **Context-First Dual Modality:** Mobile-optimized camera capture workflows for quick classroom/home submissions paired with desktop-first analytical dashboards for longitudinal tracking.
- **Explainable Diagnostic Clarity:** Low-opacity, non-punitive handwriting overlays with criterion-specific focus toggles.

## Colors

The palette pairs a grounded, deep pine-teal primary accent with a calm warm-gray canvas and an intentional, non-punitive 4-band developmental diagnostic progression.

### Primary
- **Deep Pine Teal** (`#1b6b63`): Primary action triggers, active navigation highlights, selected states, and brand emphasis.
- **Deep Teal Shade** (`#145049`): Hover and pressed states for primary buttons and high-contrast text on soft teal surfaces.
- **Soft Pine Wash** (`#e4f1ef`): Subtle card highlights, secondary pill fills, avatar backgrounds, and badge surfaces.

### Secondary
- **Muted Sage** (`#7c9b6e`): Secondary milestone indicators, progress bar increments, and satisfactory developmental signals.

### Neutral
- **Crisp Page Canvas** (`#f7f8f7`): High-comfort background canvas balancing optical brightness with eye comfort during prolonged review.
- **Pure Surface White** (`#ffffff`): Elevated cards, sheet panels, popover menus, and table row containers.
- **Slate Boundary Border** (`#e3e6e4`): Structural dividers, input strokes, gridlines, and card container rings.
- **Deep Charcoal Slate** (`#1e2422`): High-contrast primary headings, body copy, and dense score tabular numerals.
- **Muted Slate Gray** (`#5b6663`): Secondary labels, caption copy, timestamps, and placeholder copy.

### Diagnostic Bands
- **Band 1 (Needs Improvement - Clay/Terracotta)** (`#b6754a`): Signals foundational letter-tracing stage without panic or failure connotations.
- **Band 2 (Developing - Ochre Gold)** (`#c9a227`): Reflects active progress and developing stroke rhythm.
- **Band 3 (Satisfactory - Muted Sage)** (`#7c9b6e`): Confirms on-track letter execution and steady baseline control.
- **Band 4 (Excellent - Forest Green)** (`#4a8b5c`): Celebrates consistent slant, spacing, and master letter formation.

### System Alerts & Semantic Extras
- **Destructive Rust** (`#9c4a2f`): High-contrast (6:1+ ratio) critical system warnings, student removal actions, and upload rejection alerts.
- **Input Border** (`--input-border: #8a9490`, dark `#828e8a`): Dedicated WCAG 1.4.11 non-text contrast border for form inputs and controls.
- **Warning / Success** (`--warning`, `--success`) and **Chart / Brand Scale Tokens** (`--color-brand-50..950`, `--chart-1..5`, `--chart-composite`, `--chart-size`, `--chart-spacing`, `--chart-band-opacity`) are defined in `frontend/app/globals.css`, alongside a complete `.dark` variable palette and CSS View Transitions (`@view-transition`).

### Named Rules
**The Never-Red-For-Students Rule.** Diagnostic score presentations, feedback notes, and handwriting annotations must never use standard alarm red (`#EF4444` / `#DC2626`). Student skill development is rendered exclusively through the 4-band warm terracotta-to-forest gradient. Standard destructive red is reserved strictly for system errors and irreversible administrative deletes.

**The Dual-Signal Accessibility Rule.** Color must never be the sole conveyor of diagnostic meaning. Every score badge, chart zone, overlay highlight, and tabular cell must pair its band color with explicit textual or numeric labels.

## Typography

The type system pairs a rounded, geometric heading face with a clean, tabular-capable body sans to balance pedagogical approachability with analytical rigor.

**Display Font:** Poppins (geometric sans-serif with rounded terminals, Google Fonts)  
**Body Font:** Inter (clean neo-grotesque with tabular numeric figures, Google Fonts)  
**Cursive Font:** Learning Curve (fluid handwriting accent font, local)

**Character:** Friendly and clear. Poppins provides a welcoming, classroom-friendly presence in headings, while Inter delivers crisp legibility in multi-column tables and diagnostic measurement values.

### Hierarchy
- **Display** (Poppins SemiBold 600, `clamp(2rem, 5vw, 3rem)`, line-height `1.15`): Hero promotional headings, landing milestones, auth welcome headers.
- **Headline** (Poppins SemiBold 600, `1.5rem` / 24px, line-height `1.25`): Major section titles, dashboard page headers, class roster titles.
- **Title** (Poppins Medium 500, `1.125rem` / 18px, line-height `1.35`; `CardTitle` defaults to `1rem` / 16px): Dialog headers, criterion breakdown group titles, card titles.
- **Body** (Inter Regular 400, `0.875rem` / 14px, line-height `1.5`): Diagnostic text feedback, general paragraphs, student details, rubric criteria descriptions.
- **Label / Data** (Inter Medium 500, `0.75rem` / 12px, line-height `1.4`, letter-spacing `0.02em`): Table column headers, badge text, chart ticks, measurement coordinate figures.

### Named Rules
**The Tabular Precision Rule.** All quantitative measurements (angles, pixel baseline offsets, letter consistency percentages, dates) must render in Inter with tabular numeric alignments (`font-sans tabular-nums`) to maintain visual vertical alignment in tables and cards.

**The Heading Restraint Rule.** Poppins is strictly reserved for titles and section headings. It must never be applied to long-form body feedback or multi-row table cells.

## Layout

WriteWise enforces a responsive dual-modality layout strategy:
- **Mobile-First Worksheets:** Camera submission, worksheet photo review, and quick quality-gate confirmation are optimized for touchscreens (360px–640px viewport widths).
- **Desktop-First Analytics:** Multi-column class rosters, student longitudinal trends, and multi-criterion side-by-side diagnostic overlays are structured for desktop workspaces (1024px–1440px).

**Grid & Spacing Rhythm:**
- Base grid unit: `4px` (`space-1`).
- Common spacing steps: `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`.
- Standard desktop shell: 240px persistent collapsible sidebar (Teacher Portal) or top navigation bar (Parent Portal) paired with an unconstrained, full-width fluid main canvas (`w-full min-w-0`, standard horizontal page gutters `px-4 sm:px-6`, and **no** `max-w-*` container caps).
- Mobile touch targets: Minimum interactive element height of 40px (`h-10`) on viewports under 768px (44px / `min-h-11` preferred for primary public CTAs and phone toolbars), transitioning to compact 36px (`h-9`) on desktop viewports.

### Named Rules
**The Full-Width Canvas Rule (No Page Width Limits).** Every page across the Teacher Portal (`/dashboard`, `/roster`, `/activities`, `/activities/[id]`, `/activities/[id]/submissions/[submissionId]`, `/gradebook`, `/settings`) and Parent Portal (`/progress`, `/parent-settings`) must render at full available viewport width (`w-full min-w-0`) with standard horizontal gutters (`px-4 sm:px-6`). Never wrap layouts or page roots in centered maximum-width containers (`max-w-7xl`, `max-w-6xl`, `max-w-5xl`, `max-w-4xl`, `container`, etc.) or introduce per-page width caps that cause horizontal width shifts when navigating between routes.

## Elevation & Depth

Surfaces emphasize structural clarity through subtle 1px border strokes (`#e3e6e4`) and soft, warm ambient drop shadows that avoid stark dark halos.

### Shadow Vocabulary
- **Warm Subtle** (`shadow-warm-sm` / `box-shadow: 0 2px 10px rgba(30, 40, 35, 0.04)`): Interactive buttons on hover, floating badge chips, dropdown menu surfaces.
- **Warm Medium** (`shadow-warm` / `box-shadow: 0 4px 20px rgba(30, 40, 35, 0.06)`): Elevated cards, diagnostic report panels, popovers, sheet sidebars.
- **Modal & Dialog Overlay** (`shadow-warm` + `1px #e3e6e4` border): Modal dialogs, alert dialogs, submission preview overlays, confirmation prompts.

### Named Rules
**The Precision vs Warmth Elevation Rule.** Data tables, raw measurement feeds, and system logs remain strictly flat with 1px border lines and zero shadow. Cards, feedback containers, and floating control bars employ `shadow-warm` to invite human touch.

## Shapes

Form geometry communicates interaction depth and intent:
- **Data-Dense Geometry (0–4px radius):** Table cells, spreadsheet grids, raw measurement tags.
- **Interactive Controls (8px radius / `rounded-lg`):** Standard primary/secondary buttons, input fields, selects, segmented rubric pills.
- **Content Cards & Panels (12px radius / `rounded-xl`):** Assessment summary cards, student detail cards, diagnostic note panels.
- **Overlays & Dialogs (16px radius / `rounded-2xl`):** Confirmation dialogs, modal sheets, file upload dropzones.
- **Pills & Badges (`rounded-full` / 9999px):** Diagnostic band badges, status badges, avatar badges.

## Components

**Shadcn-First Policy (`base-luma` / Base UI).** Every UI surface across Teacher and Parent portals must compose installed shadcn/ui primitives from `@/components/ui/*` (`Accordion`, `Alert`, `Badge`, `Button`, `Card`, `Checkbox`, `Collapsible`, `Dialog`, `Drawer`, `Empty`, `Field`/`FieldGroup`/`FieldSet`, `InputGroup`, `Popover`, `Progress`, `Select`, `Separator`, `Skeleton`, `Spinner`, `Switch`, `Tabs`, `Toast` via `@base-ui/react/toast`, `Toggle`, `ToggleGroup`, etc.) before introducing raw HTML controls or bespoke styled wrappers. Exceptions are limited to native `<input type="file">` capture inputs, SVG diagnostic overlay layers, and custom stroke canvases.

### Student avatars and Growth badges

Student portraits use the stationery illustration set. Tier 1 uses a pine ring, and Tiers 2–5 use decorative SVG frames. The Mastery frame has a gentle shimmer and keeps its gold detail with reduced motion. The badge collection uses the same icons across popovers, progress cards, and worksheet reveals. Locked badges pair muted icons with a text label.

### Buttons
- **Shape:** 8px radius (`rounded-lg`), height 36px (`h-9`, `px-3`) on desktop (`lg`: `h-10`, `px-4`), 40px (`h-10`) on mobile touch viewports.
- **Primary Button:** Background `#1b6b63`, text `#ffffff`, hover `#145049`. Transition `transition-[color,background-color,border-color,box-shadow,transform]`, focus ring `ring-ring/30`.
- **Secondary Button:** Background `#e4f1ef`, text `#145049`, hover `color-mix(in oklch, var(--secondary), var(--foreground) 5%)`.
- **Outline Button:** Border 1px `#e3e6e4`, background `var(--background)` (`#f7f8f7`), hover `var(--muted)`.
- **Destructive Button:** Soft tinted default (`bg-destructive/10`, text `#9c4a2f`, hover `bg-destructive/20`); solid `--destructive` (`#9c4a2f`) with `--destructive-foreground` (`#ffffff`) is reserved for critical alert banners and high-emphasis irreversible confirmations.

### Chips & Badges
- **Shape:** Fully rounded (`rounded-full`), height 22px–26px, padding `2px 10px`, text `0.75rem` font-medium.
- **Band Badges:** Colored pill background (15% opacity tint of band color) paired with WCAG AA darkened band text tokens (`--band-1-text` `#8f4a21`, `--band-2-text` `#7a4e00`, `--band-3-text` `#36542c`, `--band-4-text` `#1a4a2b` in light mode) and a 6px circular dot indicator (`--color-band-*`).

### Cards / Containers
- **Corner Style:** 12px radius (`rounded-xl`), border 1px `#e3e6e4`, background `#ffffff`.
- **Shadow:** `shadow-warm` (`0 4px 20px rgba(30,40,35,0.06)`).
- **Internal Padding:** `24px` (`p-6`) on desktop, `16px` (`p-4`) on mobile.

### Inputs / Fields
- **Style:** Background `#ffffff`, border 1px `--input-border` (`#8a9490`, WCAG 1.4.11 non-text contrast), radius 8px (`rounded-lg`), height 36px (`h-9`). On coarse touch pointers (`@media (pointer: coarse)`), `globals.css` enforces `font-size: max(1rem, 16px)` to prevent iOS WebKit auto-zoom.
- **Focus:** Border `#1b6b63`, ring `ring-ring/30` (30% opacity pine teal).
- **Invalid:** Border `#9c4a2f`, ring `ring-destructive/20`.
- **Form Field Rhythm:**
  - **Label-to-Input Gap:** `6px` (`gap-1.5`) for tight Gestalt proximity between labels and input controls.
  - **Input-to-Hint/Error Gap:** `4px` (`mt-1`) directly anchored below the input box.
  - **Inter-Field Separation:** `20px` (`gap-5` in `FieldGroup`) for clear visual chunking between separate form questions.

### Navigation
- **Desktop Sidebar:** Floating collapsible sidebar (`variant="floating"`, collapses to `3rem` icon rail), background `#f7f8f7`. Active nav links: background `#e4f1ef`, text `#145049`, `font-semibold`.
- **Mobile Header & Drawer:** 56px sticky top bar, slide-out drawer with auto-dismiss on link navigation.

### Diagnostic Overlay & Cursive Guidelines (Signature Components)
- **Handwriting Overlay:** Low visual weight geometric annotations (`1.5px` standard stroke, `2.25px` attention stroke; `0.65` opacity all-guides, `0.92` spotlight, `0.25` dimmed) for letter formation, size consistency, spacing, slant uniformity, and baseline alignment. Tapping a criterion highlights its specific marks while dimming others.
- **Cursive Guidelines Background:** Decorative 3-color penmanship guide (`.cursive-preview-rules` / `.hero-practice-paper`) with a slate gray topline, teal dashed midline, and rust/terracotta baseline to anchor cursive typography.

### Iconography & Visual Semantics

WriteWise avoids generic "AI magic" motifs in favor of grounded, domain-specific visual semantics:
- **Auto-Calibrated Engine / CV Pipeline:** `Cpu`, `ScanLine`, `Activity`, `SlidersHorizontal` (signals algorithmic precision, signal processing, and objective machine measurement).
- **Rubrics & Standards:** `Layers`, `Scale`, `GraduationCap`, `BookOpen` (signals structured criteria, pedagogical standards, and benchmark datasets).
- **Classroom & Cohort Distributions:** `BarChart2`, `BarChart3`, `PieChart`, `Users` (signals aggregate analytics and longitudinal class trends).
- **Geometric Stroke Diagnostics:** `Ruler`, `Compass`, `PenTool`, `MoveVertical`, `Scaling` (signals geometric spatial evaluation: baseline offset, letter height, slant angle, inter-word spacing).
- **Actions & State:** `UploadCloud`, `Send`, `FileCheck`, `CheckCircle2`, `RotateCcw` (signals unambiguous, clean direct-manipulation workflows).

### Named Rules
**The Grounded Iconography Rule (No AI Glitter Tropes).** Generic "AI sparkle" icons (`Sparkles`, `Wand2`, `Sparkle`, "magic" stars) are strictly forbidden across WriteWise interfaces. Diagnostic and computational features must use grounded domain icons: `Cpu`/`ScanLine` for automated CV/CNN processing, `Layers`/`Scale` for rubrics and developmental bands, `BarChart3` for class distributions, and `Ruler`/`Compass` for geometric stroke measurements.

**The Functional Iconography Rule.** No Lucide icons for non-interactable elements (e.g., headers, pill badges, stat cards). Rely on typography and visual hierarchy instead. Exceptions are strictly limited to empty states and explicit status/alert indicators (e.g., error warnings, success checkmarks).

## Terminology Standard

WriteWise enforces a one-concept, one-noun vocabulary across both Teacher and Parent portals to prevent label drift and ambiguity:

| Term | Canonical Meaning | Where Used |
|---|---|---|
| **Assessment** | The scored evaluation of a worksheet (overall developmental band, percentage, and 5-skill breakdown). | Scored submission tabs (`Assessment \| Comments` on both Teacher Phase 2 and Parent) and system-level headings. |
| **Comments** | The two-way private Teacher ↔ Parent conversation thread attached to a specific worksheet upload. Never called "Notes". | All conversation tabs, action buttons (`Comments`), unread pills (`Unread comment` / `Unread Comments`), composers, and sheets. |
| **Teacher note** | The one-way revision message a teacher attaches when returning a worksheet for another photo (`return_note`). | Return banner/callout inside `WorksheetViewDialog`, `PendingWorksheetDialog`, and `SubmissionReturnedAlert`. |
| **Feedback** | The written diagnostic prose and practice tips inside an assessment ("what we see + what to practice next"). | Skill breakdown descriptions, coaching/home tips, and empty states (`No feedback yet`, `Example feedback`). |
| **Rubric** | Phase 1 manual teacher scoring/editing and the 4-band scoring reference. | Teacher Phase 1 tab (`Rubric \| CV Metrics \| Comments`) and rubric entry form. |
| **Status** | Review state of an ungraded, pending, returned, or rejected worksheet before scores exist. | `PendingWorksheetDialog` (`Status \| Comments`) and rejected teacher detail view. |
| **Slant Uniformity** | Canonical label for the fourth handwriting criterion (replaces bare "Slant"). | Rubric dialogs, assessment breakdowns, charts, landing page (`Slant uniformity` in sentence case). |
| **Writing marks** | Portal overlay toggle label for geometric handwriting annotations (`Assessment marks` on the public landing demo). | `CalmOverlayToolbar` in Teacher & Parent submission views. |
| **Writing tip / Keep it up** | Deterministic audience-adapted coaching callout synthesized from CV measurements and letter zones. | Expanded criterion rows, teacher student drill-down drawer, and parent take-home focus. |

## Do's and Don'ts

### Do:
- **Do** pair every diagnostic band color with its full text name (e.g. `Developing` next to Ochre Gold).
- **Do** maintain a minimum 40px touch target on mobile viewports for all buttons and inputs.
- **Do** frame all feedback notes in constructive, two-part sentences: objective observation + encouraging next step.
- **Do** use tabular figures (`font-sans tabular-nums`) for all score tables and statistical metrics.
- **Do** keep data tables flat with crisp 1px borders, reserving shadows for cards and modals.
- **Do** use domain-grounded icons (`Cpu`, `ScanLine`, `Layers`, `BarChart3`, `Ruler`) representing technical and pedagogical concepts.
- **Do** render all portal shells and page canvases at full available width (`w-full min-w-0`) with consistent page gutters (`px-4 sm:px-6`) and zero maximum-width container caps.
- **Do** compose installed shadcn/ui primitives (`@/components/ui/*`) first for all buttons, form fields, input groups, toggles, alerts, badges, collapsibles, progress bars, spinners, and skeletons.

### Don't:
- **Don't** hand-roll raw HTML controls (`<button>`, `<input type="checkbox">`, `<fieldset role="radiogroup">`, `<div role="alert">`, `<div role="progressbar">`, `Loader2 animate-spin`) when an installed shadcn/ui primitive covers the pattern.
- **Don't** use standard red (`#EF4444`) on student scores, progress charts, or handwriting feedback.
- **Don't** use Poppins for body copy, diagnostic descriptions, or table rows.
- **Don't** clutter handwriting photos with heavy, opaque annotations that obscure the original handwriting.
- **Don't** invent random spacing values outside the 4px scale steps (only `6px` / `gap-1.5` is excepted for tight label-to-input proximity).
- **Don't** build custom camera viewports when native mobile capture inputs are more reliable.
- **Don't** use generic AI "sparkle" or "magic" icons (`Sparkles`, `Wand2`, `Sparkle`). Use grounded domain icons representing real measurements and pedagogy.
- **Don't** use Lucide icons for non-interactable elements like headers, pill badges, and stat cards.
- **Don't** apply `max-w-*` or `container` width limits to portal layout wrappers or page roots—pages must never clamp or shift width across routes.
- **Don't** use em dashes (`—`) in user-facing UI copy, diagnostic notes, tooltips, or labels. Use periods, commas, or colons instead (reserve standalone `"—"` strictly for empty numeric/score cells).

