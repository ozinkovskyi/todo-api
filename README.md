# Todo API

Minimal CRUD API for todo items. In-memory storage, Node.js 20+, Express.

## Run

```bash
npm install
npm run dev    # auto-restart on file change
# or
npm start
```

Listens on `http://localhost:4000`. Override with `PORT=…`.

## API

| Method | Path                      | Purpose                              |
|--------|---------------------------|--------------------------------------|
| GET    | `/api/todos`              | List all todos (optional `?priority=`) |
| GET    | `/api/todos/stats`        | Completion summary                   |
| GET    | `/api/todos/:id`          | Get one todo by id                   |
| POST   | `/api/todos`              | Create a new todo                    |
| POST   | `/api/todos/bulk`         | Bulk-create 1-100 todos (atomic)     |
| PATCH  | `/api/todos/:id/toggle`   | Flip completed state                 |
| PUT    | `/api/todos/:id`          | Update an existing todo              |
| DELETE | `/api/todos/:id`          | Delete a todo                        |
| GET    | `/health`                 | Health check                         |

Full schema: see [`openapi.yaml`](./openapi.yaml).

### Examples

Create:

```bash
curl -X POST http://localhost:4000/api/todos \
  -H 'content-type: application/json' \
  -d '{"title": "Write demo plan"}'
```

List:

```bash
curl http://localhost:4000/api/todos
```

Update:

```bash
curl -X PUT http://localhost:4000/api/todos/<id> \
  -H 'content-type: application/json' \
  -d '{"completed": true}'
```

Delete:

```bash
curl -X DELETE http://localhost:4000/api/todos/<id>
```

## Project layout

```
.
├── server.js         Express app entry
├── routes/
│   └── todos.js      CRUD handlers
├── openapi.yaml      OpenAPI 3.0 spec
└── package.json
```

## Notes

State is held in memory — restart clears all todos. Two seed items are inserted on each cold start so `GET /api/todos` is never empty.
