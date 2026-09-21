import path from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { createRequireAuth } from './middleware/requireAuth.js'
import { registerShopRoutes } from './routes/shop.js'
import { User } from './models/User.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '.env') })

const PORT = Number(process.env.PORT) || 3001
const MONGODB_URI = process.env.MONGODB_URI
const JWT_SECRET = process.env.JWT_SECRET
const SKIP_MONGO = process.env.SKIP_MONGO === 'true'

let devAdminPasswordHash = null

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error(
    '[trimtime-api] JWT_SECRET must be set and at least 32 characters (use a long random string in production).',
  )
  process.exit(1)
}

if (!SKIP_MONGO && !MONGODB_URI) {
  console.error(
    '[trimtime-api] Set MONGODB_URI or SKIP_MONGO=true in server/.env for local dev.',
  )
  process.exit(1)
}

const app = express()

const corsOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

app.use(
  cors({
    origin:
      corsOrigins.length <= 1
        ? corsOrigins[0] || 'http://localhost:5173'
        : corsOrigins,
    credentials: true,
  }),
)

console.log('[trimtime-api] CORS allowed origin(s):', corsOrigins.join(', ') || 'http://localhost:5173')
app.use(express.json())
app.use(cookieParser())

const COOKIE_NAME = 'trimtime_token'
const isProduction = process.env.NODE_ENV === 'production'
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: isProduction ? 'none' : 'lax',
  secure: isProduction,
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000,
}

async function seedAdminUser() {
  const existing = await User.findOne({ username: 'admin' })
  if (existing) return
  const passwordHash = await bcrypt.hash('admin123', 12)
  await User.create({ username: 'admin', passwordHash })
  console.log('[trimtime-api] Seeded default user: admin (change password in production).')
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    mode: SKIP_MONGO ? 'memory' : 'mongo',
    db: SKIP_MONGO ? false : mongoose.connection.readyState === 1,
  })
})

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = String(req.body?.username ?? '')
      .trim()
      .toLowerCase()
    const password = String(req.body?.password ?? '')
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required.' })
    }

    if (SKIP_MONGO) {
      if (username !== 'admin') {
        return res.status(401).json({ error: 'Invalid username or password.' })
      }
      const match = await bcrypt.compare(password, devAdminPasswordHash)
      if (!match) {
        return res.status(401).json({ error: 'Invalid username or password.' })
      }
      const token = jwt.sign(
        { sub: 'dev-admin', u: 'admin' },
        JWT_SECRET,
        { expiresIn: '7d' },
      )
      res.cookie(COOKIE_NAME, token, COOKIE_OPTS)
      return res.json({ user: { username: 'admin' } })
    }

    const user = await User.findOne({ username })
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password.' })
    }
    const match = await bcrypt.compare(password, user.passwordHash)
    if (!match) {
      return res.status(401).json({ error: 'Invalid username or password.' })
    }
    const token = jwt.sign(
      { sub: user._id.toString(), u: user.username },
      JWT_SECRET,
      { expiresIn: '7d' },
    )
    res.cookie(COOKIE_NAME, token, COOKIE_OPTS)
    res.json({ user: { username: user.username } })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Login failed.' })
  }
})

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { ...COOKIE_OPTS, maxAge: 0 })
  res.json({ ok: true })
})

app.get('/api/auth/me', (req, res) => {
  const token = req.cookies[COOKIE_NAME]
  if (!token) return res.json({ user: null })
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    return res.json({ user: { username: payload.u } })
  } catch {
    return res.json({ user: null })
  }
})

async function start() {
  if (SKIP_MONGO) {
    console.warn(
      '[trimtime-api] SKIP_MONGO=true — login is in-memory only (default seed user in this file). For Atlas: set MONGODB_URI and SKIP_MONGO=false.',
    )
    console.warn(
      '[trimtime-api] SKIP_MONGO=true — /api/services, /api/appointments, and other shop routes are NOT registered (MongoDB required).',
    )
    devAdminPasswordHash = await bcrypt.hash('admin123', 12)
  } else {
    await mongoose.connect(MONGODB_URI)
    console.log('[trimtime-api] MongoDB connected.')
    await seedAdminUser()
    const requireAuth = createRequireAuth({
      cookieName: COOKIE_NAME,
      jwtSecret: JWT_SECRET,
    })
    registerShopRoutes(app, { requireAuth })
  }

  app.listen(PORT, () => {
    console.log(`[trimtime-api] Listening on http://localhost:${PORT}`)
  })
}

start().catch((err) => {
  console.error('[trimtime-api] Failed to start:', err)
  process.exit(1)
})
