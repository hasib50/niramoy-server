# API
Base URL: `https://niramoy-server.onrender.com/api`. Protected routes need `Authorization: Bearer <token>`.
Import `openapi.json` into Swagger Editor or Postman.

| Method | Path | Access | Purpose | Input |
|---|---|---|---|---|
| POST | `/auth/register` | Public | Create a patient account | name,email,phone,password |
| POST | `/auth/login` | Public | Log in, returns a JWT | email,password |
| GET | `/auth/me` | Logged in | Current user |  |
| POST | `/admin/users` | ADMIN | Create a user with any role | name,email,phone,password,role,branchId |
| GET | `/admin/audit-logs` | ADMIN | Latest 100 audit records |  |
| GET | `/doctors` | Public | List active doctors |  |
| GET | `/schedules` | Public | Upcoming schedules with free serials | ?doctorId |
| POST | `/schedules` | ADMIN, RECEPTIONIST | Create a schedule | doctorId,branchId,startsAt,slotMinutes,capacity |
| POST | `/schedules/{id}/cancel` | ADMIN, RECEPTIONIST, DOCTOR (own) | Doctor unavailable: cancel booked serials and notify | reason |
| POST | `/appointments` | PATIENT, RECEPTIONIST | Book a serial (409 if taken) | scheduleId,serial,patientId |
| GET | `/appointments/mine` | PATIENT | My serials |  |
| POST | `/appointments/{id}/cancel` | PATIENT (own), RECEPTIONIST, ADMIN | Cancel a booked serial |  |
| POST | `/appointments/{id}/check-in` | RECEPTIONIST | Mark patient present (same day) |  |
| POST | `/appointments/{id}/no-show` | RECEPTIONIST | Mark patient absent (same day) |  |
| GET | `/queue/today` | RECEPTIONIST, DOCTOR, ADMIN | Today's schedules |  |
| GET | `/queue/{scheduleId}` | Public | Queue state, serial numbers only |  |
| GET | `/queue/{scheduleId}/board` | RECEPTIONIST, DOCTOR (own), ADMIN | Queue with patient names |  |
| POST | `/queue/{scheduleId}/next` | RECEPTIONIST, DOCTOR (own) | Call next patient; send the serial you see | current |
| GET | `/notifications` | Logged in | My notifications |  |

Socket.IO: emit `watch` with a schedule id, then receive `queue` events (serial numbers only).
