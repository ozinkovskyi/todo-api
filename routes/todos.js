import { Router } from 'express';
import { randomUUID } from 'node:crypto';

const router = Router();

// In-memory store — fine for demo. Restarts wipe state.
const todos = new Map();

// Seed two items so GET /api/todos returns something on first hit.
const seed = (title) => {
  const id = randomUUID();
  todos.set(id, {
    id,
    title,
    completed: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
};
seed('Buy groceries');
seed('Read AntAtlas docs');

// GET /api/todos
router.get('/', (_req, res) => {
  const items = [...todos.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ items, count: items.length });
});

// GET /api/todos/stats — completion summary across all todos.
// MUST be registered BEFORE the /:id route, otherwise Express matches
// "stats" as the :id path param and returns 404.
router.get('/stats', (_req, res) => {
  const items = [...todos.values()];
  const total = items.length;
  const completed = items.filter((t) => t.completed).length;
  const pending = total - completed;
  const completionRate = total === 0 ? 0 : completed / total;
  res.json({ total, completed, pending, completionRate });
});

// GET /api/todos/:id
router.get('/:id', (req, res) => {
  const todo = todos.get(req.params.id);
  if (!todo) return res.status(404).json({ error: 'Todo not found' });
  res.json(todo);
});

// POST /api/todos
router.post('/', (req, res) => {
  const { title, completed } = req.body ?? {};
  if (typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'title is required and must be a non-empty string' });
  }
  const now = new Date().toISOString();
  const todo = {
    id: randomUUID(),
    title: title.trim(),
    completed: Boolean(completed),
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

  const { title, completed } = req.body ?? {};
  if (title !== undefined && (typeof title !== 'string' || title.trim().length === 0)) {
    return res.status(400).json({ error: 'title must be a non-empty string' });
  }

  const updated = {
    ...existing,
    title: title !== undefined ? title.trim() : existing.title,
    completed: completed !== undefined ? Boolean(completed) : existing.completed,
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
