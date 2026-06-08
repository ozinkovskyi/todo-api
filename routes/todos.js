import { Router } from 'express';
import { randomUUID } from 'node:crypto';

const router = Router();

// In-memory store — fine for demo. Restarts wipe state.
const todos = new Map();

// Priority levels (lowest → highest). "critical" is for items that block
// other work and should be surfaced at the top of any UI.
const PRIORITIES = ['low', 'normal', 'high', 'critical'];
const DEFAULT_PRIORITY = 'normal';

function isValidPriority(value) {
  return typeof value === 'string' && PRIORITIES.includes(value);
}

// Optional ISO-8601 due date — `null` when the user hasn't set one.
// We validate by re-parsing through Date; anything that produces NaN
// or doesn't round-trip the ISO string is rejected. This catches
// "2026-13-45" and other "looks plausible but invalid" inputs that
// regex validation misses.
function isValidDueDate(value) {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString() === new Date(value).toISOString();
}

// Seed two items so GET /api/todos returns something on first hit.
const seed = (title, priority = DEFAULT_PRIORITY, dueDate = null) => {
  const id = randomUUID();
  todos.set(id, {
    id,
    title,
    completed: false,
    priority,
    dueDate,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
};
seed('Buy groceries');
seed('Read AntAtlas docs', 'high');

// GET /api/todos?priority=critical
//
// Optional `priority` query param filters by exact priority level. Omitted
// → returns all todos. Unknown value → 400.
router.get('/', (req, res) => {
  const { priority } = req.query;
  if (priority !== undefined && !isValidPriority(priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${PRIORITIES.join(', ')}`,
    });
  }
  let items = [...todos.values()];
  if (priority !== undefined) {
    items = items.filter((t) => t.priority === priority);
  }
  items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ items, count: items.length });
});

// GET /api/todos/stats?priority=critical — completion summary across todos.
// MUST be registered BEFORE the /:id route, otherwise Express matches
// "stats" as the :id path param and returns 404.
//
// Optional `priority` query param scopes the stats to a specific priority
// level. Omitted → stats over all todos. Unknown value → 400.
router.get('/stats', (req, res) => {
  const { priority } = req.query;
  if (priority !== undefined && !isValidPriority(priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${PRIORITIES.join(', ')}`,
    });
  }
  let items = [...todos.values()];
  if (priority !== undefined) {
    items = items.filter((t) => t.priority === priority);
  }
  const total = items.length;
  const completed = items.filter((t) => t.completed).length;
  const pending = total - completed;
  const completionRate = total === 0 ? 0 : completed / total;
  res.json({ total, completed, pending, completionRate, priority: priority ?? null });
});

// POST /api/todos/clear-completed — bulk remove all completed todos.
// Returns the count of todos that were cleared. Useful for the "clear
// done" affordance common in todo UIs. MUST be registered BEFORE the
// /:id route (clear-completed must not be matched as the :id param).
//
// Returns 200 with { cleared: <count> }. Idempotent: running again
// when nothing is completed returns { cleared: 0 }.
router.post('/clear-completed', (_req, res) => {
  let cleared = 0;
  for (const [id, todo] of todos.entries()) {
    if (todo.completed) {
      todos.delete(id);
      cleared++;
    }
  }
  res.json({ cleared });
});

// GET /api/todos/count?completed=true|false — lightweight count endpoint.
// Returns just a count, optionally filtered by completion state. Cheaper
// than /stats when the caller only needs a number for a header badge or
// progress indicator. MUST be registered BEFORE /:id so Express doesn't
// match "count" as the :id path param.
//
// Query:
//   completed (optional) — "true" or "false". Other values → 400.
// Returns: { count, completed }
router.get('/count', (req, res) => {
  const { completed } = req.query;
  if (completed !== undefined && completed !== 'true' && completed !== 'false') {
    return res.status(400).json({ error: "completed must be 'true' or 'false'" });
  }
  let count = 0;
  if (completed === undefined) {
    count = todos.size;
  } else {
    const wantCompleted = completed === 'true';
    for (const t of todos.values()) {
      if (t.completed === wantCompleted) count++;
    }
  }
  res.json({ count, completed: completed ?? null });
});

// GET /api/todos/oldest?limit=<n> — chronologically oldest todos first.
// Symmetric to /recent. Useful for "this has been sitting in your list
// the longest" surfaces (oldest-pending alerts, weekly cleanup nudges).
// MUST be registered BEFORE /:id so Express doesn't match "oldest" as
// the :id path param.
//
// Optional `limit` integer in [1, 100], defaults to 10.
const OLDEST_DEFAULT_LIMIT = 10;
const OLDEST_MAX_LIMIT = 100;
router.get('/oldest', (req, res) => {
  let limit = OLDEST_DEFAULT_LIMIT;
  if (req.query.limit !== undefined) {
    const parsed = Number.parseInt(req.query.limit, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > OLDEST_MAX_LIMIT) {
      return res.status(400).json({
        error: `limit must be an integer between 1 and ${OLDEST_MAX_LIMIT}`,
      });
    }
    limit = parsed;
  }
  const items = [...todos.values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)) // oldest first
    .slice(0, limit);
  res.json({ items, count: items.length, limit });
});

// GET /api/todos/recent?limit=<n> — most recently created todos in
// reverse-chronological order. Useful for "What did I add today?"
// dashboards without paging through the full list. MUST be registered
// BEFORE the /:id route so Express doesn't match "recent" as the id.
//
// Optional `limit` integer in [1, 100], defaults to 10.
const RECENT_DEFAULT_LIMIT = 10;
const RECENT_MAX_LIMIT = 100;
router.get('/recent', (req, res) => {
  let limit = RECENT_DEFAULT_LIMIT;
  if (req.query.limit !== undefined) {
    const parsed = Number.parseInt(req.query.limit, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > RECENT_MAX_LIMIT) {
      return res.status(400).json({
        error: `limit must be an integer between 1 and ${RECENT_MAX_LIMIT}`,
      });
    }
    limit = parsed;
  }
  const items = [...todos.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)) // newest first
    .slice(0, limit);
  res.json({ items, count: items.length, limit });
});

// GET /api/todos/search?q=<text>&limit=<n> — case-insensitive substring
// match on the title field. MUST be registered BEFORE the /:id route so
// Express doesn't match "search" as the :id path param.
//
// Query params:
//   • q     — required, non-empty string; matched as a lowercase substring
//             against todo.title.
//   • limit — optional integer in [1, 200]; defaults to 50. Caps the
//             number of returned matches.
//
// Returns the same `{ items, count }` shape as GET /api/todos. Items are
// ordered oldest-first by createdAt for stable pagination.
const SEARCH_DEFAULT_LIMIT = 50;
const SEARCH_MAX_LIMIT = 200;
router.get('/search', (req, res) => {
  const { q } = req.query;
  if (typeof q !== 'string' || q.trim().length === 0) {
    return res.status(400).json({ error: 'q is required and must be a non-empty string' });
  }
  let limit = SEARCH_DEFAULT_LIMIT;
  if (req.query.limit !== undefined) {
    const parsed = Number.parseInt(req.query.limit, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > SEARCH_MAX_LIMIT) {
      return res.status(400).json({
        error: `limit must be an integer between 1 and ${SEARCH_MAX_LIMIT}`,
      });
    }
    limit = parsed;
  }
  const needle = q.trim().toLowerCase();
  const matches = [...todos.values()]
    .filter((t) => t.title.toLowerCase().includes(needle))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, limit);
  res.json({ items: matches, count: matches.length, query: q, limit });
});

// GET /api/todos/priority-breakdown — counts grouped by priority bucket.
// Returns `{ low, normal, high, critical, total }`. Cheaper than calling
// /stats four times with different priority filters when a caller just
// needs the distribution for a sidebar chip / pie chart. MUST be
// registered BEFORE /:id so Express doesn't match "priority-breakdown"
// as the :id path param.
router.get('/priority-breakdown', (_req, res) => {
  const counts = { low: 0, normal: 0, high: 0, critical: 0 };
  for (const t of todos.values()) {
    counts[t.priority]++;
  }
  res.json({ ...counts, total: todos.size });
});

// GET /api/todos/random — return a single random todo, or 404 when the
// store is empty. Useful for "what should I work on next?" decision-aid
// UIs that want a non-deterministic pick without imposing an ordering.
// MUST be registered BEFORE /:id so Express doesn't match "random" as
// the :id path param.
router.get('/random', (_req, res) => {
  if (todos.size === 0) return res.status(404).json({ error: 'No todos available' });
  const all = [...todos.values()];
  const pick = all[Math.floor(Math.random() * all.length)];
  res.json(pick);
});

// GET /api/todos/due-soon?withinDays=7
//
// Returns todos whose `dueDate` falls within the next `withinDays` days
// (default 7, max 365). Excludes completed todos by default so the result
// answers "what's coming up that I still need to do". Todos with no
// dueDate are excluded — there's no sensible way to order "never-due"
// items relative to dated ones.
//
// Sorted oldest-deadline-first so the most urgent items come first.
// MUST be registered BEFORE /:id so "due-soon" isn't matched as :id.
const DUE_SOON_DEFAULT_DAYS = 7;
const DUE_SOON_MAX_DAYS = 365;
router.get('/due-soon', (req, res) => {
  const { withinDays, includeCompleted } = req.query;
  let days = DUE_SOON_DEFAULT_DAYS;
  if (withinDays !== undefined) {
    const parsed = Number.parseInt(withinDays, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > DUE_SOON_MAX_DAYS) {
      return res.status(400).json({
        error: `withinDays must be an integer between 1 and ${DUE_SOON_MAX_DAYS}`,
      });
    }
    days = parsed;
  }
  const includeDone = includeCompleted === 'true';
  const now = Date.now();
  const cutoff = now + days * 24 * 60 * 60 * 1000;
  const items = [...todos.values()]
    .filter((t) => t.dueDate != null)
    .filter((t) => includeDone || !t.completed)
    .filter((t) => {
      const due = new Date(t.dueDate).getTime();
      return due >= now && due <= cutoff;
    })
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  res.json({
    items,
    count: items.length,
    withinDays: days,
    includeCompleted: includeDone,
  });
});

// GET /api/todos/:id
router.get('/:id', (req, res) => {
  const todo = todos.get(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Todo not found' });
  res.json(todo);
});

// POST /api/todos/:id/duplicate — clone an existing todo with a fresh id.
//
// Copies title, priority, and completed-state. `createdAt`/`updatedAt`
// are reset to the current time so list ordering surfaces the clone at
// the bottom. Returns 404 when the source id doesn't exist, 201 with
// the new todo on success. Useful for "save as template" flows where
// a user wants to re-run a similar task without retyping it.
router.post('/:id/duplicate', (req, res) => {
  const source = todos.get(req.params.id);
  if (!source) return res.status(404).json({ error: 'Todo not found' });
  const now = new Date().toISOString();
  const clone = {
    id: randomUUID(),
    title: source.title,
    completed: source.completed,
    priority: source.priority,
    createdAt: now,
    updatedAt: now,
  };
  todos.set(clone.id, clone);
  res.status(201).json(clone);
});

// PATCH /api/todos/:id/priority — atomic priority update with bumped
// updatedAt. Useful for drag-and-drop priority changes where the
// client doesn't want to round-trip the full Todo payload via PUT.
// Body: { "priority": "<level>" }. Unknown level → 400, missing
// todo → 404.
router.patch('/:id/priority', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  const { priority } = req.body ?? {};
  if (!isValidPriority(priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${PRIORITIES.join(', ')}`,
    });
  }
  const updated = {
    ...existing,
    priority,
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// PATCH /api/todos/:id/title — atomic title rename. Bumps updatedAt.
// Useful for inline-edit UIs where the client doesn't want to send
// the full Todo payload via PUT. Empty / whitespace-only titles are
// rejected with 400.
router.patch('/:id/title', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  const { title } = req.body ?? {};
  if (typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'title is required and must be a non-empty string' });
  }
  const updated = {
    ...existing,
    title: title.trim(),
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// POST /api/todos/:id/complete — explicit "set completed=true". Unlike
// /toggle (which flips), this is fully idempotent — calling it twice
// leaves the todo in the same completed state. Useful for "Done"
// button UIs where the client knows the desired end-state and wants
// to avoid the toggle-double-click race.
//
// Returns 200 with the (already-)completed todo, 404 when not found.
router.post('/:id/complete', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  if (existing.completed === true) return res.json(existing); // idempotent fast-path
  const updated = {
    ...existing,
    completed: true,
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// POST /api/todos/:id/uncomplete — explicit "set completed=false". The
// idempotent mirror of /complete: calling it twice leaves the todo in
// the same not-completed state. Useful for "Reopen" / "Mark not done"
// UIs where the client knows the desired end-state and wants to avoid
// the toggle-double-click race.
//
// Returns 200 with the (already-)open todo, 404 when not found.
router.post('/:id/uncomplete', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });
  if (existing.completed === false) return res.json(existing); // idempotent fast-path
  const updated = {
    ...existing,
    completed: false,
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// PATCH /api/todos/:id/toggle — flip `completed` and bump updatedAt.
// Idempotent only against the resulting state, not the input: calling
// twice returns the row to its original `completed` value. Designed for
// the common "checkbox click" UI pattern where the client doesn't want
// to track the current value before sending an update.
router.patch('/:id/toggle', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });

  const updated = {
    ...existing,
    completed: !existing.completed,
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// POST /api/todos/bulk — create many todos in a single request.
//
// Accepts an array of TodoCreate payloads (1-100 items). All items must
// validate before any are inserted (atomic-on-input): if even one item
// fails validation, the entire request is rejected with 400 and nothing
// is created. On success returns the created todos in the same order
// as the input.
router.post('/bulk', (req, res) => {
  const { items } = req.body ?? {};
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: 'items must be an array' });
  }
  if (items.length === 0 || items.length > 100) {
    return res.status(400).json({ error: 'items must contain between 1 and 100 entries' });
  }
  for (let i = 0; i < items.length; i++) {
    const { title, priority } = items[i] ?? {};
    if (typeof title !== 'string' || title.trim().length === 0) {
      return res.status(400).json({
        error: `items[${i}].title is required and must be a non-empty string`,
      });
    }
    if (priority !== undefined && !isValidPriority(priority)) {
      return res.status(400).json({
        error: `items[${i}].priority must be one of: ${PRIORITIES.join(', ')}`,
      });
    }
  }
  const now = new Date().toISOString();
  const created = items.map(({ title, completed, priority }) => {
    const todo = {
      id: randomUUID(),
      title: title.trim(),
      completed: Boolean(completed),
      priority: priority ?? DEFAULT_PRIORITY,
      createdAt: now,
      updatedAt: now,
    };
    todos.set(todo.id, todo);
    return todo;
  });
  res.status(201).json({ items: created, count: created.length });
});

// DELETE /api/todos/bulk — remove many todos in a single request.
//
// Body: `{ ids: [<uuid>, ...] }` with 1-100 entries. Returns the count
// of todos actually deleted plus the subset of ids that weren't found
// (vs the POST /bulk all-or-nothing model — bulk delete is best-effort
// per id because "todo already gone" is the desired end state anyway).
// MUST be registered BEFORE the DELETE /:id route so Express doesn't
// match "bulk" as the :id path param.
router.delete('/bulk', (req, res) => {
  const { ids } = req.body ?? {};
  if (!Array.isArray(ids)) {
    return res.status(400).json({ error: 'ids must be an array' });
  }
  if (ids.length === 0 || ids.length > 100) {
    return res.status(400).json({ error: 'ids must contain between 1 and 100 entries' });
  }
  for (let i = 0; i < ids.length; i++) {
    if (typeof ids[i] !== 'string') {
      return res.status(400).json({ error: `ids[${i}] must be a string` });
    }
  }
  let deleted = 0;
  const notFound = [];
  for (const id of ids) {
    if (todos.delete(id)) {
      deleted++;
    } else {
      notFound.push(id);
    }
  }
  res.json({ deleted, notFound });
});

// POST /api/todos
router.post('/', (req, res) => {
  const { title, completed, priority, dueDate } = req.body ?? {};
  if (typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'title is required and must be a non-empty string' });
  }
  if (priority !== undefined && !isValidPriority(priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${PRIORITIES.join(', ')}`,
    });
  }
  if (dueDate !== undefined && !isValidDueDate(dueDate)) {
    return res.status(400).json({ error: 'dueDate must be an ISO-8601 date-time string or null' });
  }
  const now = new Date().toISOString();
  const todo = {
    id: randomUUID(),
    title: title.trim(),
    completed: Boolean(completed),
    priority: priority ?? DEFAULT_PRIORITY,
    dueDate: dueDate ?? null,
    createdAt: now,
    updatedAt: now,
  };
  todos.set(todo.id, todo);
  res.status(201).json(todo);
});

// PUT /api/todos/:id
router.put('/:id', (req, res) => {
  const existing = todos.get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Todo not found' });

  const { title, completed, priority } = req.body ?? {};
  if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0)) {
    return res.status(400).json({ error: 'title must be a non-empty string' });
  }
  if (priority !== undefined && !isValidPriority(priority)) {
    return res.status(400).json({
      error: `priority must be one of: ${PRIORITIES.join(', ')}`,
    });
  }

  const updated = {
    ...existing,
    title: title !== undefined ? title.trim() : existing.title,
    completed: completed !== undefined ? Boolean(completed) : existing.completed,
    priority: priority !== undefined ? priority : existing.priority,
    updatedAt: new Date().toISOString(),
  };
  todos.set(updated.id, updated);
  res.json(updated);
});

// DELETE /api/todos/:id
router.delete('/:id', (req, res) => {
  const removed = todos.delete(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Todo not found' });
  res.status(204).send();
});

export default router;
