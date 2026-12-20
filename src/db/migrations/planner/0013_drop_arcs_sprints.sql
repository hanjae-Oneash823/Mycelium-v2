-- Retires what 0011 folded into the project tree: the arcs and sprints tables and the
-- arc_id / sprint_id columns. A column inside a foreign key can't be dropped in place, so
-- projects, nodes and routines are rebuilt (SQLite's documented 12-step table rebuild).
--
-- This file runs as ONE execute on one connection (see WHOLE_SCRIPT in plannerClient.ts):
-- with foreign keys on, dropping the old nodes or projects table would cascade into session
-- history and null every task's project. Foreign keys can only be switched off outside a
-- transaction, hence the order below.
PRAGMA foreign_keys = OFF;
BEGIN;

CREATE TABLE projects_new (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','done','archived')),
  start_date  TEXT,
  end_date    TEXT,
  created_at  TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '',
  parent_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
  color_hex   TEXT,
  sort_order  REAL,
  is_pinned   INTEGER NOT NULL DEFAULT 0,
  pin_order   REAL
);
INSERT INTO projects_new (id, name, description, status, start_date, end_date, created_at, icon, parent_id, color_hex, sort_order, is_pinned, pin_order)
  SELECT id, name, description, status, start_date, end_date, created_at, icon, parent_id, color_hex, sort_order, is_pinned, pin_order FROM projects;
DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;
CREATE INDEX idx_projects_parent ON projects(parent_id);

CREATE TABLE routines_new (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  node_type        TEXT NOT NULL DEFAULT 'task' CHECK(node_type IN ('task','event')),
  project_id       TEXT REFERENCES projects(id) ON DELETE SET NULL,
  importance_level INTEGER NOT NULL DEFAULT 0 CHECK(importance_level IN (0,1)),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  is_archived      INTEGER NOT NULL DEFAULT 0
);
INSERT INTO routines_new (id, title, node_type, project_id, importance_level, created_at, updated_at, is_archived)
  SELECT id, title, node_type, project_id, importance_level, created_at, updated_at, is_archived FROM routines;
DROP TABLE routines;
ALTER TABLE routines_new RENAME TO routines;

CREATE TABLE nodes_new (
  id                         TEXT PRIMARY KEY,
  project_id                 TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title                      TEXT NOT NULL,
  node_type                  TEXT NOT NULL DEFAULT 'task' CHECK(node_type IN ('task','event')),
  planned_start_at           TEXT,
  due_at                     TEXT,
  actual_completed_at        TEXT,
  estimated_duration_minutes INTEGER,
  importance_level           INTEGER NOT NULL DEFAULT 0 CHECK(importance_level IN (0,1)),
  is_completed               INTEGER NOT NULL DEFAULT 0,
  is_locked                  INTEGER NOT NULL DEFAULT 0,
  is_pinned                  INTEGER NOT NULL DEFAULT 0,
  is_frog_pinned             INTEGER NOT NULL DEFAULT 0,
  is_routine                 INTEGER NOT NULL DEFAULT 0,
  routine_id                 TEXT REFERENCES routines(id) ON DELETE SET NULL,
  created_at                 TEXT NOT NULL,
  updated_at                 TEXT NOT NULL,
  sort_order                 REAL,
  pool                       TEXT NOT NULL DEFAULT 'now' CHECK(pool IN ('now','later','someday'))
);
INSERT INTO nodes_new (id, project_id, title, node_type, planned_start_at, due_at, actual_completed_at, estimated_duration_minutes, importance_level, is_completed, is_locked, is_pinned, is_frog_pinned, is_routine, routine_id, created_at, updated_at, sort_order, pool)
  SELECT id, project_id, title, node_type, planned_start_at, due_at, actual_completed_at, estimated_duration_minutes, importance_level, is_completed, is_locked, is_pinned, is_frog_pinned, is_routine, routine_id, created_at, updated_at, sort_order, pool FROM nodes;
DROP TABLE nodes;
ALTER TABLE nodes_new RENAME TO nodes;
CREATE INDEX idx_nodes_project   ON nodes(project_id);
CREATE INDEX idx_nodes_planned   ON nodes(planned_start_at);
CREATE INDEX idx_nodes_due       ON nodes(due_at);
CREATE INDEX idx_nodes_completed ON nodes(is_completed);
CREATE INDEX idx_nodes_routine   ON nodes(routine_id);
CREATE INDEX idx_nodes_pool      ON nodes(pool);

DROP TABLE sprints;
DROP TABLE arcs;

COMMIT;
PRAGMA foreign_keys = ON;
