# CareSync API

The Express API for CareSync, a telehealth and specialist booking platform. It handles doctors, slots, bookings, payments, prescriptions, reviews, analytics and the CareSync AI Health Assistant.

The website is in [caresync-client](https://github.com/TarekAhmed353/caresync-client).

## Links

- Live API: https://caresync-api-tarek.vercel.app
- Live site: https://caresync-tarek.vercel.app

## Test accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@caresync.com | Admin@1234 |
| Doctor | doctor@caresync.com | Demo@1234 |
| Patient | patient@caresync.com | Demo@1234 |

## Built with

Node.js, Express 5, MongoDB native driver, jose, Stripe and the Google Gemini SDK. Each feature has its own folder in `src/modules`.

## How the main parts work

- **Analytics:** `GET /api/analytics/operator` uses `$match`, `$group` and `$project` to work out revenue, monthly appointments and the average rating of the signed-in doctor.
- **Double booking:** the server checks the slot before saving, and a unique partial index on active appointments stops two people booking it at the same moment. The second request gets a 409.
- **Access control:** protected routes verify the JWT and load the user from the database. A missing or bad token returns 401. A wrong role, wrong owner or suspended account returns 403.
- **Doctor search:** `GET /api/doctors` combines search, department, city, fee range and sorting with `.skip()` and `.limit()`.
- **Payments:** the amount comes from the slot in the database. A signed Stripe webhook confirms the booking, and the confirm step is safe to run twice.

## Main routes

| Route | Who | What |
|---|---|---|
| `GET /api/doctors`, `GET /api/doctors/:id` | Public | Search and view approved doctors |
| `GET /api/departments`, `/api/clinics`, `/api/stats`, `/api/reviews/latest` | Public | Home and department pages |
| `POST /api/tickets` | Public | Open a support ticket |
| `GET, PATCH /api/me` | Signed in | Read and update the profile |
| `GET, PUT /api/doctors/me` | Doctor | Doctor profile and license |
| `/api/slots` | Doctor | Create, edit and delete slots |
| `POST /api/appointments` | Patient | Book a slot |
| `GET /api/appointments/mine`, `PATCH /api/appointments/:id/cancel` | Patient | List and cancel |
| `GET /api/appointments/queue` | Doctor | Patient queue |
| `PATCH /api/appointments/:id/status`, `/attendance` | Doctor | Consultation progress |
| `PUT /api/appointments/:id/prescription` | Doctor | Write a prescription |
| `POST /api/payments/checkout`, `GET /api/payments/mine` | Patient | Pay and see payments |
| `POST /api/payments/webhook` | Stripe | Payment events |
| `POST /api/reviews` | Patient | Review a completed visit |
| `/api/saved-doctors` | Patient | Saved doctors |
| `GET /api/analytics/operator` | Doctor | Earnings and ratings |
| `POST /api/ai/chat` | Patient | AI Health Assistant |
| `/api/admin/*` | Admin | Users, doctors, departments, bookings, transactions, tickets |

## Run it locally

You need Node.js 20 or newer and a MongoDB database.

```bash
git clone https://github.com/TarekAhmed353/caresync-server.git
cd caresync-server
npm install
cp .env.example .env
npm run dev
```

Fill in `.env` before you start:

| Name | What it is |
|---|---|
| `PORT` | `8000` |
| `MONGODB_URI`, `DB_NAME` | The same database as the client |
| `CLIENT_URL` | `http://localhost:3000` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin login made by the script |
| `DEMO_PASSWORD` | Password for the demo accounts |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe test mode keys |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL` | Google AI Studio key and model names |

## Scripts

- `npm run dev` starts the server and restarts on changes
- `npm run start` starts the server
- `npm run create-admin` creates the admin account
- `npm run db:indexes` creates the MongoDB indexes
- `npm run seed:demo` replaces the demo doctors, patients, slots, bookings and reviews
- `npm run seed:slots` adds eight more weeks of open slots for the demo doctors
