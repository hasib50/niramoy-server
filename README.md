# Niramoy API
Appointment, live queue and lab report system for a multi-branch diagnostic center. All data is fictional.

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env` and fill it in
3. `npm run db:migrate && npm run db:seed`
4. `npm run dev`

## Tests
`npm test` (uses `TEST_DATABASE_URL`, which is emptied on every run)

## Demo accounts (after seeding)
`patient@`, `receptionist@`, `doctor@`, `labtech@`, `reviewer@`, `admin@niramoy.test`. The password is your `SEED_PASSWORD`.

## Links
- Live app: https://niramoy-client-blush.vercel.app
- API: https://niramoy-server.onrender.com
- [API documentation](docs/API.md) and [OpenAPI file](docs/openapi.json)
- [Database ERD](docs/ERD.md)
