import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { completeWithAdapter, LlmError } from './llmAdapters.js'
import { executePlan, workbookMetadata } from '../shared/workbookEngine.js'
import { PLAN_PROMPT, parseJsonObject } from '../shared/llmContracts.js'

const app = express()
const port = Number(process.env.PORT || 8787)
const provider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase()
const model = process.env.LLM_MODEL || ''
const timeoutMs = Number(process.env.LLM_TIMEOUT_MS || 60000)
const apiKey =
  provider === 'gemini' ? process.env.GEMINI_API_KEY :
  provider === 'openai' ? process.env.OPENAI_API_KEY :
  provider === 'claude' ? process.env.CLAUDE_API_KEY :
  process.env.LLM_API_KEY

app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map((value) => value.trim()) : true
}))
app.use(express.json({ limit: process.env.MAX_REQUEST_BYTES || '12mb' }))

const requestCounts = new Map()
function rateLimit(req, res, next) {
  const limit = Number(process.env.REQUESTS_PER_MINUTE || 30)
  const now = Date.now()
  const windowStart = now - 60000
  const key = req.ip
  const timestamps = (requestCounts.get(key) || []).filter((time) => time > windowStart)
  if (timestamps.length >= limit) return res.status(429).json({ error: 'Too many requests. Please wait and try again.' })
  timestamps.push(now)
  requestCounts.set(key, timestamps)
  next()
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    provider,
    model: model || 'default',
    apiConfigured: Boolean(apiKey)
  })
})

app.post('/api/plan', rateLimit, async (req, res) => {
  const { question, workbook, history = [] } = req.body || {}
  if (!question?.trim()) return res.status(400).json({ error: 'Question is required.' })
  if (!Array.isArray(workbook) || workbook.length === 0) return res.status(400).json({ error: 'Workbook metadata is required.' })

  try {
    const metadata = Array.isArray(workbook[0]?.columns) ? workbook : workbookMetadata(workbook)
    const userPrompt = JSON.stringify({
      question,
      workbook: metadata,
      history: history.slice(-8)
    })
    const text = await completeWithAdapter({
      provider,
      apiKey,
      model,
      timeoutMs,
      systemPrompt: PLAN_PROMPT,
      userPrompt
    })
    const plan = parseJsonObject(text)
    if (!plan) throw new LlmError('LLM returned an invalid analysis plan.', 502)
    res.json({ plan, provider, model: model || 'default' })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Unable to create analysis plan.' })
  }
})

app.post('/api/execute', rateLimit, (req, res) => {
  const { plan, workbook } = req.body || {}
  if (!plan || !Array.isArray(workbook) || workbook.length === 0) {
    return res.status(400).json({ error: 'Plan and workbook data are required.' })
  }
  try {
    const result = executePlan(plan, workbook)
    res.json({ result })
  } catch (error) {
    res.status(400).json({ error: `Excel execution failed: ${error.message}` })
  }
})

app.post('/api/explain', rateLimit, async (req, res) => {
  const { question, plan, result, history = [] } = req.body || {}
  if (!question?.trim() || !result) return res.status(400).json({ error: 'Question and analysis result are required.' })

  const systemPrompt = `You explain verified Excel analysis results.
Rules:
- Use only the provided result and sources.
- Never invent numbers or sources.
- Answer in the user's language.
- Clearly state if no data matched.
- Summarize key findings, calculation basis, and limitations.
- Return valid JSON: {"answer":"...","tableHeaders":[],"tableRows":[],"sources":[],"confidence":"high|medium|low"}`

  try {
    const text = await completeWithAdapter({
      provider,
      apiKey,
      model,
      timeoutMs,
      systemPrompt,
      userPrompt: JSON.stringify({ question, plan, result, history: history.slice(-8) })
    })
    const explanation = parseJsonObject(text)
    if (!explanation) throw new LlmError('LLM returned an invalid explanation.', 502)
    res.json(explanation)
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Unable to explain analysis result.' })
  }
})

app.use((error, req, res, next) => {
  console.error(error)
  if (error instanceof LlmError) return res.status(error.status).json({ error: error.message })
  res.status(500).json({ error: 'Unexpected server error.' })
})

app.listen(port, () => {
  console.log(`MM-AI API listening on http://localhost:${port}`)
  console.log(`LLM provider: ${provider}; API configured: ${Boolean(apiKey)}`)
})
