-- Arcs, projects and sprints become one entity: a project, nesting under parent_id as deep as needed.
-- Ids are unique across the three old tables, so arcs and sprints move into projects keeping their ids.
-- is_pinned: shown as a workspace in the left sidebar and as a card in the sprint box.
-- color_hex NULL means inherit the parent's color. sort_order is the position among siblings.
--
-- Old columns (projects.arc_id, nodes.arc_id/sprint_id, routines.arc_id) and the arcs/sprints tables
-- stay, unread, and are dropped in a later migration: dropping them here would cascade (see 0003).
-- Order matters with foreign_keys=ON: arcs must exist as projects before anything points at them.

ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN color_hex TEXT;
ALTER TABLE projects ADD COLUMN sort_order REAL;
ALTER TABLE projects ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_projects_parent ON projects(parent_id);

INSERT INTO projects (id, parent_id, name, description, status, icon, color_hex, sort_order, created_at)
  SELECT id, NULL, name, description, status, icon, color_hex, sort_order, created_at FROM arcs;

UPDATE projects SET parent_id = arc_id WHERE arc_id IS NOT NULL;

-- Active sprints become pinned subprojects; done ones are plain done subprojects.
INSERT INTO projects (id, parent_id, name, status, sort_order, is_pinned, created_at)
  SELECT id, COALESCE(project_id, arc_id), name, status, sort_order, status = 'active', created_at FROM sprints;

-- A task's project is its innermost container. The old data never disagrees (checked 2026-12-21).
UPDATE nodes SET project_id = COALESCE(sprint_id, project_id, arc_id);
UPDATE routines SET project_id = COALESCE(project_id, arc_id);

-- The vault's existing workspaces, matched to their projects by hand (2026-12-21). No-op in other vaults.
UPDATE projects SET is_pinned = 1 WHERE id IN (
  '7f7d008e-8623-4c5d-b8fd-fc7783ab492e',
  'f4b20cde-8266-4bee-a25b-e3abe793a271',
  '6388c9e5-43e7-42a0-987e-28d0c63339f7',
  'ebc57923-8ef0-4c40-9924-aef1a3c29523',
  '01M4P537HN7R8EJ2KM501GBYGP'
);
