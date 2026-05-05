import jwt from 'jsonwebtoken'

export function createRequireAuth({ cookieName, jwtSecret }) {
  return function requireAuth(req, res, next) {
    const token = req.cookies[cookieName]
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' })
    }
    try {
      const payload = jwt.verify(token, jwtSecret)
      req.auth = { username: payload.u, sub: payload.sub }
      next()
    } catch {
      return res.status(401).json({ error: 'Unauthorized' })
    }
  }
}
