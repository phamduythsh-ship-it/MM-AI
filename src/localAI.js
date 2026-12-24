let enginePromise = null
let engine = null

export const LOCAL_MODEL_ID = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'

export async function ensureLocalModel(onProgress) {
  if (engine) return engine
  if (!('gpu' in navigator)) {
    throw new Error('Trình duyệt không hỗ trợ WebGPU. Hãy dùng Chrome/Edge 113+ trên máy có GPU hoặc WebGPU được bật.')
  }

  if (!enginePromise) {
    enginePromise = import('@mlc-ai/web-llm').then(({ CreateMLCEngine }) =>
      CreateMLCEngine(LOCAL_MODEL_ID, {
        initProgressCallback(progress) {
          onProgress?.({
            text: progress.text,
            progress: progress.progress
          })
        }
      })
    )
  }

  engine = await enginePromise
  return engine
}

function parseJson(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Mô hình không trả về JSON hợp lệ.')
  return JSON.parse(text.slice(start, end + 1))
}

async function complete(messages) {
  if (!engine) throw new Error('MM-AI model chưa được tải.')
  const response = await engine.chat.completions.create({
    messages,
    temperature: 0.15,
    max_tokens: 1200
  })
  return response.choices?.[0]?.message?.content || ''
}

export async function createAnalysisPlan(question, metadata, history) {
  const system = `Bạn là MM-AI, trợ lý lập kế hoạch phân tích Excel chạy hoàn toàn trong trình duyệt.
Chỉ trả về JSON. Không tính toán số.
Chọn operation trong: search, aggregate, statistics, compare, trend.
Chọn sheets theo tên hoặc [] nếu tất cả sheet.
Chọn columns theo tên từ metadata.
Đặt conditions dạng {column, operator, value}; operator gồm equals, contains, starts_with, gt, gte, lt, lte, before, after, date_equals, between, is_empty, is_not_empty.
Đặt metrics dạng {column, operation}; operation gồm sum, avg, min, max, count, count_distinct.
Nếu không đủ dữ liệu, trả search với các trường rỗng thay vì bịa.
Không dùng số liệu ngoài metadata.`

  const text = await complete([
    { role: 'system', content: system },
    ...history.slice(-6).map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.text || ''
    })),
    {
      role: 'user',
      content: JSON.stringify({ question, workbook: metadata })
    }
  ])

  const plan = parseJson(text)
  return {
    ...plan,
    operation: plan.operation || 'search',
    sheets: Array.isArray(plan.sheets) ? plan.sheets : [],
    columns: Array.isArray(plan.columns) ? plan.columns : [],
    conditions: Array.isArray(plan.conditions) ? plan.conditions : [],
    metrics: Array.isArray(plan.metrics) ? plan.metrics : [],
    limit: Number.isFinite(plan.limit) ? Math.min(plan.limit, 500) : 100
  }
}

export async function explainAnalysis(question, plan, result, history) {
  const system = `Bạn là MM-AI, trợ lý phân tích Excel.
Chỉ dùng dữ liệu thực có trong result; không được tự bịa số hoặc nguồn.
Trả về JSON: {"answer":"...","tableHeaders":[],"tableRows":[],"sources":[],"confidence":"high|medium|low"}
answer viết bằng tiếng phù hợp câu hỏi.
Nếu không có dữ liệu phù hợp, nói rõ không tìm thấy.
tableHeaders là tên cột; tableRows là các mảng giá trị theo đúng thứ tự headers.
sources chỉ lấy từ result.sources.`

  const text = await complete([
    { role: 'system', content: system },
    ...history.slice(-6).map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: message.text || ''
    })),
    {
      role: 'user',
      content: JSON.stringify({ question, plan, result })
    }
  ])

  return parseJson(text)
}
