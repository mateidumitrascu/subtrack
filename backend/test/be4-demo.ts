// Standalone LOCAL demo. Does not import production auth, Supabase or scheduler.
import express from 'express'
import { createBe4Router } from '../src/be4/router.ts'
import { memoryStore } from './be4-fixture.ts'
const app = express()
app.use(express.json())
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:5173')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, PATCH, PUT, DELETE, OPTIONS')
  if (_req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})
app.use('/api', createBe4Router(memoryStore(), (_req, _res, next) => next()))
app.listen(3001, '127.0.0.1', () => console.log('BE4 MOCK ONLY: http://127.0.0.1:3001 (no Supabase, no JWT, fictional data)'))
