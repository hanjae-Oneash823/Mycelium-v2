-- Pinned projects sit under different parents, so their hand ranking (sprint box, and later the sidebar) can't reuse
-- sort_order, which ranks siblings. NULL (never ranked) sorts after ranked ones, in creation order.
ALTER TABLE projects ADD COLUMN pin_order REAL;
-- Seed with the old sprint ranking, so the sprint box keeps its order; former workspaces stay unranked.
UPDATE projects SET pin_order = (SELECT s.sort_order FROM sprints s WHERE s.id = projects.id) WHERE is_pinned = 1;
