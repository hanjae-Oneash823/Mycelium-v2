# Changelog

All notable changes to Mycelium are logged here.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
Versioning follows [SemVer](https://semver.org/): `MAJOR.MINOR.PATCH`.

## [Unreleased]

## [0.5.4] - 2026-12-23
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

## [0.5.3] - 2026-12-23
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

## [0.5.2] - 2026-12-22
### Added
- Planner Gantt: hover cursor with a date callout.

### Changed
- Planner Gantt: bars count finished events and routines as well as
  tasks, per day instead of per week.
- Gantt timeline scrolls sideways with Cmd + wheel; a plain wheel
  scrolls the page.
- Segmented controls use equal-width columns.

## [0.5.1] - 2026-12-22
### Added
- Planner: Gantt view for projects (quarter/month/week zoom).
- Planner: inline project tree with drag-and-drop nesting and
  rename in place.

### Changed
- Settings > Data: shorter backups list with "Show all", plus a list
  of the database files and what each holds. Replaces the backup week strip.
- Tab tree line and PDF sidebar polish.

## [0.5.0] - 2026-12-22
### Added
- Full-page Settings (vault, notes, agents, shortcuts), replacing the
  old settings panel.
- Vault settings: storage usage bar and an unused-attachments scan that
  moves unlinked files to the Trash.
- Note formatting styles with a live preview in Settings.
- Configurable global shortcuts and terminal appearance.

## [0.4.1] - 2026-12-21
### Added
- AI chat: pasted images show as removable thumbnails in the composer
  and as previews in sent messages.
- Focused tab's tree line and tick take the workspace color.

### Fixed
- AI chat auto-scrolls to the bottom on send and while answers stream.
- Canvas no longer leaves 1px border streaks while panning (WKWebView).

## [0.4.0] - 2026-12-21
### Added
- Sidebar tab tree guide lines (filetree-style connectors between tabs
  and folder groups).

### Changed
- Unified planner arcs and sprints into a single "project" concept
  (3 migrations); workspaces now pin a project id instead of a
  free-form name.
- Clock dial/strip/week timeline tweaks.

## [0.3.0] - 2026-12-20
### Added
- Animated boot splash screen.

### Changed
- Renamed the product from Auxin to Mycelium (window title, Tauri
  product name).
- Agent chat message indexing and citation follow-up fixes.
- Minor tweaks to canvas cards, the editor table plugin/theme, and
  vault scan/fs ops.

## [0.2.0] - 2026-12-18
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

## [0.1.0] - 2026-12-15
### Added
- Initial Mycelium v2 repo, combining the former Auxin Notes app with the
  planned Mycelium (productivity) feature set going forward.
