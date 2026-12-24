export class LlmError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'LlmError'
    this.status = status
  }
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    if (!response.ok) {
      const text = await response.text()
      throw new LlmError(`LLM API returned ${response.status}: ${text.slice(0, 500)}`, 502)
    }
    return response
  } catch (error) {
    if (error.name === 'AbortError') throw new LlmError('LLM API timeout', 504)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function completeWithAdapter({ provider, apiKey, model, systemPrompt, userPrompt, timeoutMs = 60000 }) {
  if (!apiKey) throw new LlmError(`Missing API key for provider: ${provider}`, 503)

  if (provider === 'gemini') {
    const selectedModel = model || 'gemini-2.0-flash'
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const response = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      })
    }, timeoutMs)
    const data = await response.json()
    return data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
  }

  if (provider === 'openai') {
    const selectedModel = model || 'gpt-4o-mini'
    const response = await fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: selectedModel,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    }, timeoutMs)
    const data = await response.json()
    return data.choices?.[0]?.message?.content || ''
  }

  if (provider === 'claude') {
    const selectedModel = model || 'claude-3-5-haiku-latest'
    const response = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: selectedModel,
        max_tokens: 4096,
        temperature: 0.1,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    }, timeoutMs)
    const data = await response.json()
    return data.content?.map((item) => item.text || '').join('') || ''
  }

  throw new LlmError(`Unsupported provider: ${provider}`, 503)
}
