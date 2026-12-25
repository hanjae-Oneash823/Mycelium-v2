# Changelog

All notable changes to Mycelium are logged here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [SemVer](https://semver.org/): `MAJOR.MINOR.PATCH`.
Each release has a fungus-themed codename that hints at what it changed.

| Version | Date | Codename |
|---|---|---|
| 0.6.0 | 2026-12-25 | Septa |
| 0.5.6 | 2026-12-25 | Cytoplasmic Streaming |
| 0.5.5 | 2026-12-23 | Spore Cast |
| 0.5.4 | 2026-12-23 | Overnight Flush |
| 0.5.3 | 2026-12-23 | Bioluminescence |
| 0.5.2 | 2026-12-22 | Rhizomorph |
| 0.5.1 | 2026-12-22 | Fairy Ring |
| 0.5.0 | 2026-12-22 | Decomposer |
| 0.4.1 | 2026-12-21 | Spore Print |
| 0.4.0 | 2026-12-21 | Mycorrhiza |
| 0.3.0 | 2026-12-20 | Fruiting Body |
| 0.2.0 | 2026-12-18 | Branching Hypha |
| 0.1.0 | 2026-12-15 | Spore |

## [Unreleased]

## [0.6.0] - 2026-12-25 — "Septa"
### Changed
- Render isolation: each part of the window (sidebars, tab bar, file
  panel, content, agent chats) re-renders only for its own data. Looks
  and behaves the same, with far less work per action. Measured in a
  test harness:
  - Renaming (10 letters): 3,760 component renders → 0.
  - Note save: 1,142 → 69.
  - Opening the Planner: 451 → 120.
  - Tab switch: 467 → 303.
- `App.tsx` split from about 1,500 lines into focused stores and
  regions; workspaces moved to a store (`useWorkspaces` removed).

## [0.5.6] - 2026-12-25 — "Cytoplasmic Streaming"
### Added
- Files panel motion: folder slide, tree accordion, row glide and path
  bar share one spring (off with reduce motion).
- File-kind icons in the tab bar's "N more in this folder" menu.

### Fixed
- Context menu flyouts no longer flash and vanish inside scrolling
  panels (WebKit clipping).

## [0.5.5] - 2026-12-23 — "Spore Cast"
### Added
- Export notes to PDF through Typst (built in, embedded fonts), with
  LaTeX math converted to Typst.
- Code blocks drawn as cards with syntax colors from the app palette,
  and a hover toolbar: language menu, line numbers, copy.
- Optional outline numbers before headings (1, 1.1), never written
  into the note.
- Switching back to a recent note restores its undo history, cursor
  and scroll.

### Changed
- Math, table and image syntax handling split into smaller modules.
- PDF viewer zoom and page geometry tweaks.
### Added
- Code blocks in chat are syntax-colored, and code in notes also colors
  functions, types and properties.
- Code block toolbar in notes, shown on hover: language menu, line-number
  toggle and copy button.
- Code colors for 21 more languages, including Bash, SQL, HTML, R and YAML.
- Settings → Notes → Number headings: shows view-only outline numbers (1, 1.1)
  before headings. Off by default.
- Export a note as PDF from its toolbar: LaTeX-style pages with a live preview,
  one or two columns, A4, Letter, A5 or one long page, and images you can resize
  without changing the note. Serif or sans serif text, syntax-colored code on a
  white, light grey or dark background, and a preview that scrolls and zooms
  smoothly, with thumbnails.

### Changed
- Code blocks in notes are outlined, rounded cards with a gap below. The ``` lines
  show only while the cursor is on them.

## [0.5.4] - 2026-12-23 — "Overnight Flush"
### Added
- `==highlighted==` text in notes (Obsidian syntax).
- Canvas: board title row you can rename in place.

### Changed
- PDFs load by byte range and draw through one shared queue, so the
  page you're reading comes first.
- Canvas: image cards use cached thumbnails (no more gigabytes of
  decoded camera originals), and panning re-renders only the camera.
- Planner edits show instantly and save in order, so a reload can't
  undo a newer edit.
- Multi-statement database writes run as one transaction.
- Terminal renders with WebGL.

## [0.5.3] - 2026-12-23 — "Bioluminescence"
### Added
- PDF presentation mode: fullscreen, clicker-friendly page keys, and a
  cursor and page counter that hide when idle.
- Synthesized launch sound scored to the splash animation, with an
  on/off setting. Silent when reduce motion is on.
- Workspace switch slides the sidebar list in step with the name.
- Task checkboxes in notes are clickable and write back to the note.
- Long titles pan to show their end instead of being cut off.

### Changed
- Light mode: hard-coded colors moved to theme tokens (clock, planner
  bins, workspace tints, on-accent text), and picked colors are kept
  readable on white.
- Cheaper window and panel resizing.

## [0.5.2] - 2026-12-22 — "Rhizomorph"
### Added
- Planner Gantt: hover cursor with a date callout.

### Changed
- Planner Gantt: bars count finished events and routines as well as
  tasks, per day instead of per week.
- Gantt timeline scrolls sideways with Cmd + wheel; a plain wheel
  scrolls the page.
- Segmented controls use equal-width columns.

## [0.5.1] - 2026-12-22 — "Fairy Ring"
### Added
- Planner: Gantt view for projects (quarter/month/week zoom).
- Planner: inline project tree with drag-and-drop nesting and
  rename in place.

### Changed
- Settings > Data: shorter backups list with "Show all", plus a list
  of the database files and what each holds. Replaces the backup week strip.
- Tab tree line and PDF sidebar polish.

## [0.5.0] - 2026-12-22 — "Decomposer"
### Added
- Full-page Settings (vault, notes, agents, shortcuts), replacing the
  old settings panel.
- Vault settings: storage usage bar and an unused-attachments scan that
  moves unlinked files to the Trash.
- Note formatting styles with a live preview in Settings.
- Configurable global shortcuts and terminal appearance.

## [0.4.1] - 2026-12-21 — "Spore Print"
### Added
- AI chat: pasted images show as removable thumbnails in the composer
  and as previews in sent messages.
- Focused tab's tree line and tick take the workspace color.

### Fixed
- AI chat auto-scrolls to the bottom on send and while answers stream.
- Canvas no longer leaves 1px border streaks while panning (WKWebView).

## [0.4.0] - 2026-12-21 — "Mycorrhiza"
### Added
- Sidebar tab tree guide lines (filetree-style connectors between tabs
  and folder groups).

### Changed
- Unified planner arcs and sprints into a single "project" concept
  (3 migrations); workspaces now pin a project id instead of a
  free-form name.
- Clock dial/strip/week timeline tweaks.

## [0.3.0] - 2026-12-20 — "Fruiting Body"
### Added
- Animated boot splash screen.

### Changed
- Renamed the product from Auxin to Mycelium (window title, Tauri
  product name).
- Agent chat message indexing and citation follow-up fixes.
- Minor tweaks to canvas cards, the editor table plugin/theme, and
  vault scan/fs ops.

## [0.2.0] - 2026-12-18 — "Branching Hypha"
### Added
- Split view: 2-4 pane layout for tabs, Arc-browser-style.
- Agent chat citations — messages can cite canvas, PDF, and vault note
  sources, with evidence/chat records persisted across sessions.
- External rename detection, so renaming a file outside the app (Finder,
  another editor) no longer looks like a delete + create.

### Changed
- Reworked the RAG vector map into a vault-wide 3D map (`VaultMapBox`/
  `VaultMapScene`), no longer RAG-chat-specific.

### Removed
- Home dashboard and its weather/journal/recent-grid widgets.
- Terminal launcher buttons.

## [0.1.0] - 2026-12-15 — "Spore"
### Added
- Initial Mycelium v2 repo, combining the former Auxin Notes app with the
  planned Mycelium (productivity) feature set going forward.
