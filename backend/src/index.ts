import express, { type NextFunction, type Request, type Response } from 'express'
import { config } from './config.ts'
import { HttpError } from './lib/httpErrors.ts'
import { catalogRouter } from './routes/catalog.ts'
import { notificationsRouter } from './routes/notifications.ts'
import { subscriptionsRouter } from './routes/subscriptions.ts'
import { requireUser } from './auth.ts'
import { publicClient } from './supabase.ts'
import { startScheduler } from './scheduler.ts'
import { be4Router } from './be4/index.ts'

const app = express()
app.use(express.json())

// Minimal CORS for the Vite dev server.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', config.frontendOrigin)
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

// Liveness + database reachability (uses the catalog, which needs no user).
app.get('/api/health', async (_req, res) => {
  const { count, error } = await publicClient.from('services').select('*', { count: 'exact', head: true })
  if (error) return res.status(503).json({ ok: false, db: error.message })
  res.json({ ok: true, services: count })
})

// Smoke test for auth: who am I?
app.get('/api/me', requireUser, (req, res) => {
  res.json({ userId: req.userId })
})

app.use('/api/catalog', catalogRouter)
app.use('/api/services', catalogRouter)
app.use('/api/subscriptions', subscriptionsRouter)
app.use('/api/notifications', notificationsRouter)
app.use('/api', be4Router)

// Any error thrown in a route ends up here (Express 5 also catches async ones).
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message })
  }
  console.error('[api]', err)
  res.status(500).json({ error: 'internal server error' })
})

app.listen(config.port, () => {
  console.log(`backend listening on http://localhost:${config.port}`)
  startScheduler()
})
