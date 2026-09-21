# Trim Time — Backend

HTTP API for Trim Time: staff login, shop catalogue, barber roster, weekly hours, availability, and appointments. The React client is in a separate repository: [Trim-time-frontend](https://github.com/mohammadsaqib2064/Trim-time-frontend).

## Overview

Express 5 app with MongoDB (Mongoose). Auth is a JWT stored in an httpOnly cookie (`trimtime_token`). Shop routes are registered only when MongoDB is connected (`SKIP_MONGO` is not `true`).

## Problem

The booking UI needs a single source of truth for who is free, what is on the menu, and which appointments exist, without putting credentials or customer records in the frontend repo.

## Responsibilities

- Session login / logout / current user
- Public read of services, active barbers, weekly schedule, and booked slots
- Public create of appointments (guest booking) with a unique barber + date + time constraint
- Authenticated admin writes: services, barbers, schedule, appointment status
- Seed a bootstrap `admin` user on first successful MongoDB connect if that username is missing
- Health check for process and DB state

## Tech stack

- Node.js, Express 5, ES modules
- MongoDB via Mongoose 8
- jsonwebtoken, cookie-parser, bcryptjs, cors, dotenv

## Architecture

`index.js` loads `.env` from this directory, validates `JWT_SECRET` (minimum 32 characters), then either:

- **Mongo mode** (`SKIP_MONGO` unset/false): connect, seed admin if needed, register shop routes from `routes/shop.js`.
- **Memory mode** (`SKIP_MONGO=true`): in-memory login only. `/api/services`, `/api/appointments`, and the rest of the shop router are **not** mounted.

CORS uses `CLIENT_ORIGIN` (comma-separated list supported). Cookies: `httpOnly`, 7-day max age, `sameSite=lax` and `secure=false` in development; `sameSite=none` and `secure=true` when `NODE_ENV=production` (cross-site UI on Vercel).

```
Client (cookie)
    → POST /api/auth/login
    → GET/PATCH /api/*  (requireAuth on admin and appointment list/status)
MongoDB collections: users, services, barbers, shopschedules, appointments
```

## Project structure

```
.
├── index.js                 # process entry, auth routes, listen
├── package.json
├── .env.example
├── middleware/requireAuth.js
├── routes/shop.js           # mounted at /api
├── models/                  # User, Service, Barber, Appointment, ShopSchedule
└── data/defaultSchedule.js  # Mon–Sun fallback hours
```

## API overview

Base path is the process origin (local default `http://localhost:3001`). JSON bodies. Cookie sent automatically when the client uses `credentials: 'include'`.

| Method | Route | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | No | `{ ok, mode, db }` |
| POST | `/api/auth/login` | No | Username/password; sets `trimtime_token` |
| POST | `/api/auth/logout` | No | Clears cookie |
| GET | `/api/auth/me` | Cookie optional | `{ user }` or `{ user: null }` |
| GET | `/api/schedule` | No | Seven weekday rows |
| PATCH | `/api/admin/schedule` | Cookie | Replace seven rows |
| GET | `/api/services` | No | Service menu |
| POST | `/api/services` | Cookie | Create service (`Hair` \| `Beard` \| `VIP`) |
| PATCH | `/api/services/:id` | Cookie | Update service |
| DELETE | `/api/services/:id` | Cookie | Delete service |
| GET | `/api/barbers` | No | Active barbers |
| GET | `/api/admin/barbers` | Cookie | All barbers |
| POST | `/api/admin/barbers` | Cookie | Create barber |
| PATCH | `/api/admin/barbers/:id` | Cookie | Name / active / sortOrder |
| GET | `/api/availability` | No | Query `dateISO`, `barberId` → `{ bookedSlots }` |
| GET | `/api/appointments` | Cookie | All appointments |
| POST | `/api/appointments` | No | Guest booking |
| PATCH | `/api/appointments/:id` | Cookie | Status: `Booked`, `Checked In`; `Completed` or `Cancelled` deletes the row |

Guest booking requires `customerName`, `serviceName`, `time24h`, `dateISO`, `barberId`. Clash on the same barber/date/time while status is `Booked` or `Checked In` returns 409.

## Auth

- Login looks up `User` by lowercase username and `bcryptjs.compare` on `passwordHash`.
- JWT payload: `{ sub, u }`, signed with `JWT_SECRET`, expiry 7 days.
- `requireAuth` reads the cookie and returns 401 `{ error: "Unauthorized" }` if missing or invalid.
- There is a single staff user model (no roles). Anyone with a valid cookie can call admin routes.

Bootstrap: if no `admin` user exists after connect, one is created with a default password **hardcoded in `index.js`**. That value is for first run only. Change it in the database before any real use. It is not a public demo account.

`SKIP_MONGO=true` accepts the same bootstrap username against an in-memory hash. Do not use that mode in production.

## Database

MongoDB. URI from `MONGODB_URI`. Models use a public string `id` field (UUID-style prefixes `svc-`, `brb-`, `apt-`) in addition to `_id`.

Appointment uniqueness (partial index): `dateISO` + `time24h` + `barberId` while status is `Booked` or `Checked In`.

Services, barbers, and appointments are **not** auto-seeded by this server. Empty collections stay empty until admin/guest writes (the frontend may show local fallback rows when the API returns an empty list).

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Required unless `SKIP_MONGO=true` |
| `JWT_SECRET` | Required; ≥ 32 characters |
| `PORT` | Listen port (code default `3001`) |
| `CLIENT_ORIGIN` | Allowed browser origin(s), comma-separated. Default `http://localhost:5173` |
| `SKIP_MONGO` | `true` = no Mongo, no shop routes |
| `NODE_ENV` | `production` turns on `secure` + `sameSite=none` cookies |

## Local development

```bash
cp .env.example .env
# set MONGODB_URI and JWT_SECRET
npm install
npm run dev
```

| Script | Command |
| --- | --- |
| `npm run dev` | `node --watch index.js` |
| `npm start` | `node index.js` |

`GET http://localhost:3001/api/health` should return JSON. Point the frontend Vite proxy (already `localhost:3001`) or set `VITE_API_URL`.

## Deployment

No host URL is stored in this repository. Run `npm start` on a Node host. Set `NODE_ENV=production`, a strong unique `JWT_SECRET`, Atlas (or other) `MONGODB_URI`, and `CLIENT_ORIGIN` to the exact frontend origin (for example `https://trim-time-frontend.vercel.app`). A frontend commit message refers to Render; that URL is not recorded here.

If the UI and API are on different sites, the host must terminate TLS so `secure` cookies are accepted, and CORS must list the UI origin with credentials.

## Frontend repository

https://github.com/mohammadsaqib2064/Trim-time-frontend

Live UI (not this API): https://trim-time-frontend.vercel.app
