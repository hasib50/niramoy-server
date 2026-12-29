# Database schema
```mermaid
erDiagram
  branches ||--o{ users : employs
  branches ||--o{ schedules : hosts
  users ||--o| doctors : "is a"
  doctors ||--o{ schedules : has
  schedules ||--o{ appointments : contains
  users ||--o{ appointments : books
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : performs
  branches { uuid id PK
    text name UK
    text address }
  users { uuid id PK
    text name
    text email UK
    text phone UK
    text password_hash
    enum role
    uuid branch_id FK
    bool active }
  doctors { uuid user_id PK
    text specialty
    int fee }
  schedules { uuid id PK
    uuid doctor_id FK
    uuid branch_id FK
    timestamptz starts_at
    int slot_minutes
    int capacity
    text cancel_reason }
  appointments { uuid id PK
    uuid schedule_id FK
    uuid patient_id FK
    int serial
    enum status }
  notifications { uuid id PK
    uuid user_id FK
    text message }
  audit_logs { uuid id PK
    uuid actor_id FK
    text action
    text entity
    uuid entity_id
    jsonb details }
```
Partial unique indexes on appointments, ignoring cancelled rows: `(schedule_id, serial)` and `(schedule_id, patient_id)`. Schedules are unique on `(doctor_id, starts_at)`.
