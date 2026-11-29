# SomaSchool Python backend

FastAPI service sitting beside the Next.js application. It reads the same
`.data/authoritative-store.json` the app writes and is **read-only**: it can
never fork or corrupt school records while the remaining modules are migrated.

The Ministry calendar, national exam cycles, UNEB grading presets and PLE
division cut-offs come from `shared/uganda-reference.json`. That file is the
single source of truth: the Next.js domain layer (`src/lib/domain/uganda.ts`,
`grading.ts`) reads the same JSON. Edit it there, never in either language.

## Start it

```bash
cd somaschool
python -m uvicorn app.main:app --app-dir backend --port 8000
```

Open http://127.0.0.1:8000/docs for the generated API documentation.

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `SOMASCHOOL_STORE` | `somaschool/.data/authoritative-store.json` | Path to the data store |
| `SOMASCHOOL_ALLOWED_ORIGINS` | `http://localhost:3021,http://127.0.0.1:3021` | CORS origins for the web app |

## Endpoints

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/health` | Service and store status |
| GET | `/api/py/uganda/calendar/{year}` | The three Ministry of Education terms for a year |
| GET | `/api/py/uganda/grading` | PLE, UCE and UACE grading presets |
| GET | `/api/py/uganda/exams` | PLE / UCE / UACE and the classes that sit them |
| GET | `/api/py/uganda/ple/{aggregate}` | Division for a PLE aggregate (4–36) |
| GET | `/api/py/schools` | Every school in the store |
| GET | `/api/py/schools/{id}/summary` | Enrolment, staffing, class and library counts |
| GET | `/api/py/schools/{id}/library` | Published library catalogue (no file paths) |
| GET | `/api/py/schools/{id}/promotion/preview` | Suggested promote/repeat/complete rows |

## Tests

```bash
cd somaschool
python -m unittest discover -s backend/tests -t backend -v
```

## Migration status

Migrated: national calendar, UNEB grading, school insight, library catalogue,
promotion preview.

Still owned by the Next.js app (must move together because they share the engine,
audit trail and offline mutation queue): authentication and sessions, the
mutation engine (`/api/sync`), finance, timetable, attendance, student accounts
and library uploads/writes. Porting those needs the same store schema plus the
audit/notify rules; until then both services read one store and only one writes.
