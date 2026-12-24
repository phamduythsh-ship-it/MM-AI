import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Bot, FileSpreadsheet, Send, Trash2, Upload } from 'lucide-react'
import { readWorkbookFromBuffer, resolveSheetNames, workbookMetadata } from '../shared/workbookEngine'

const API_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8787' : '')).replace(/\/$/, '')

function apiRequest(path, options = {}) {
  if (!API_URL) throw new Error('Backend chưa được cấu hình. Thiết lập VITE_API_URL khi build ứng dụng.')
  return fetch(`${API_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.error || `Lỗi API (${response.status})`)
    return data
  })
}

function limitWorkbook(workbook, plan) {
  const selected = resolveSheetNames(plan?.sheets, workbook).slice(0, 20)
  return selected.map((sheet) => ({
    ...sheet,
    columns: sheet.columns.slice(0, 100),
    rows: sheet.rows.slice(0, 5000).map((row) => ({ ...row }))
  }))
}

function tableFromResult(result) {
  if (result?.records?.length) {
    const first = result.records[0]
    return {
      headers: Object.keys(first),
      rows: result.records.slice(0, 500)
    }
  }
  return null
}

export default function App() {
  const [workbook, setWorkbook] = useState([])
  const [active, setActive] = useState(0)
  const [fileName, setFileName] = useState('')
  const [messages, setMessages] = useState([
    { role: 'assistant', text: 'Tải file Excel hoặc CSV lên. Tôi sẽ khám phá cấu trúc workbook và phân tích theo yêu cầu của bạn.' }
  ])
  const [question, setQuestion] = useState('')
  const [thinking, setThinking] = useState('')
  const [backend, setBackend] = useState({ state: API_URL ? 'checking' : 'missing', detail: API_URL ? 'Đang kiểm tra backend...' : 'Chưa cấu hình VITE_API_URL' })
  const inputRef = useRef(null)
  const messagesRef = useRef(null)

  const activeSheet = workbook[active]
  const previewRows = activeSheet?.rows || []
  const previewColumns = activeSheet?.columns || []

  useEffect(() => {
    if (!API_URL) return
    apiRequest('/api/health')
      .then((data) => setBackend({
        state: data.apiConfigured ? 'ready' : 'no_key',
        detail: data.apiConfigured ? `Backend ${data.provider}/${data.model} sẵn sàng` : `Backend đã chạy nhưng thiếu API Key cho ${data.provider}`
      }))
      .catch((error) => setBackend({ state: 'offline', detail: error.message }))
  }, [])

  useEffect(() => {
    if (messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight
  }, [messages, thinking])

  async function loadFile(file) {
    if (!file) return
    setThinking(`Đang đọc ${file.name}...`)
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const buffer = await file.arrayBuffer()
      const loaded = readWorkbookFromBuffer(buffer)
      if (!loaded.length) throw new Error('Không tìm thấy sheet dữ liệu trong workbook.')
      setWorkbook(loaded)
      setActive(0)
      setFileName(file.name)
      setMessages([{
        role: 'assistant',
        text: `Đã đọc ${loaded.length} sheet. Metadata: ${loaded.map((sheet) => `${sheet.name} (${sheet.rowCount} dòng)`).join(', ')}. Bạn có thể đặt câu hỏi không theo mẫu cố định.`
      }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', text: `Không đọc được file: ${error.message}` }])
    } finally {
      setThinking('')
    }
  }

  async function send() {
    const text = question.trim()
    if (!text) return
    if (!workbook.length) {
      setMessages((current) => [...current, { role: 'user', text }, { role: 'assistant', text: 'Bạn hãy tải file Excel trước.' }])
      setQuestion('')
      return
    }
    setMessages((current) => [...current, { role: 'user', text }])
    setQuestion('')
    setThinking('AI đang hiểu câu hỏi và lập kế hoạch phân tích...')

    try {
      const planResponse = await apiRequest('/api/plan', {
        method: 'POST',
        body: JSON.stringify({
          question: text,
          workbook: workbookMetadata(workbook),
          history: messages.slice(-8)
        })
      })
      const plan = planResponse.plan
      setThinking('Bộ xử lý đang truy vấn và tính toán dữ liệu...')
      const executeResponse = await apiRequest('/api/execute', {
        method: 'POST',
        body: JSON.stringify({
          plan,
          workbook: limitWorkbook(workbook, plan)
        })
      })
      setThinking('AI đang đối chiếu kết quả và viết câu trả lời...')
      const explanation = await apiRequest('/api/explain', {
        method: 'POST',
        body: JSON.stringify({
          question: text,
          plan,
          result: executeResponse.result,
          history: messages.slice(-8)
        })
      })

      const fallbackTable = tableFromResult(executeResponse.result)
      const table = explanation.tableHeaders?.length
        ? {
            headers: explanation.tableHeaders,
            rows: (explanation.tableRows || []).map((row) =>
              Array.isArray(row) ? Object.fromEntries(explanation.tableHeaders.map((header, index) => [header, row[index]])) : row
            )
          }
        : fallbackTable

      setMessages((current) => [...current, {
        role: 'assistant',
        text: explanation.answer,
        table,
        sources: explanation.sources?.length ? explanation.sources : executeResponse.result.sources,
        confidence: explanation.confidence,
        plan
      }])
    } catch (error) {
      setMessages((current) => [...current, {
        role: 'assistant',
        text: `Phân tích thất bại: ${error.message}`
      }])
    } finally {
      setThinking('')
    }
  }

  function clearWorkbook() {
    setWorkbook([])
    setActive(0)
    setFileName('')
    setMessages([{ role: 'assistant', text: 'Dữ liệu đã được xóa. Tải file Excel mới để bắt đầu.' }])
  }

  return (
    <main className="app">
      <aside className="sidebar">
        <div className="brand"><div className="brand-icon"><BarChart3 size={22} /></div><span>MM-AI</span></div>
        <button className="upload-btn" onClick={() => inputRef.current?.click()}><Upload size={18} /> Tải file Excel</button>
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(event) => loadFile(event.target.files[0])} />
        {fileName && (
          <div className="file-card">
            <FileSpreadsheet size={20} />
            <div><b title={fileName}>{fileName}</b><small>{workbook.length} sheet • {workbook.reduce((sum, sheet) => sum + sheet.rowCount, 0)} dòng</small></div>
          </div>
        )}
        <div className="sheets">
          {workbook.map((sheet, index) => (
            <button key={sheet.name} className={index === active ? 'sheet active' : 'sheet'} onClick={() => setActive(index)}>
              {sheet.name}
              <small>{sheet.rowCount} dòng</small>
            </button>
          ))}
        </div>
        <div className={`backend-status ${backend.state}`}>
          <span />
          {backend.detail}
        </div>
        <button className="clear" onClick={clearWorkbook}><Trash2 size={16} /> Xóa dữ liệu</button>
      </aside>

      <section className="chat">
        <header>
          <div><Bot size={20} /><b>Trợ lý phân tích dữ liệu</b></div>
          <span>{activeSheet ? `${activeSheet.name} • ${activeSheet.rowCount} dòng` : 'Chưa có workbook'}</span>
        </header>
        <div className="messages" ref={messagesRef}>
          {messages.map((message, index) => (
            <div key={index} className={`message ${message.role}`}>
              <div className="avatar">{message.role === 'assistant' ? <Bot size={17} /> : 'Bạn'}</div>
              <div className="bubble">
                <p>{message.text}</p>
                {message.table?.headers?.length > 0 && (
                  <div className="result-table-wrap">
                    <table className="result-table">
                      <thead>
                        <tr>{message.table.headers.map((header) => <th key={header}>{header}</th>)}</tr>
                      </thead>
                      <tbody>
                        {message.table.rows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {message.table.headers.map((header) => <td key={header}>{String(row[header] ?? '')}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {message.sources?.length > 0 && (
                  <div className="sources">
                    <b>Nguồn dữ liệu:</b> {message.sources.slice(0, 12).map((source) => `${source.sheet || source.name || '?'}${source.row ? `, dòng ${source.row}` : ''}`).join(' • ')}
                  </div>
                )}
              </div>
            </div>
          ))}
          {thinking && (
            <div className="message assistant">
              <div className="avatar"><Bot size={17} /></div>
              <div className="bubble thinking"><span className="dots">•••</span> {thinking}</div>
            </div>
          )}
        </div>
        <div className="composer">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && !event.shiftKey && send()}
            placeholder="Hỏi về dữ liệu, so sánh, xu hướng hoặc tổng hợp..."
          />
          <button onClick={send} disabled={Boolean(thinking)} aria-label="Gửi"><Send size={19} /></button>
        </div>
      </section>

      {previewRows.length > 0 ? (
        <aside className="preview">
          <h3>Xem dữ liệu</h3>
          <div className="table-wrap">
            <table>
              <thead><tr>{previewColumns.slice(0, 20).map((column) => <th key={column.name} title={column.type}>{column.name}</th>)}</tr></thead>
              <tbody>
                {previewRows.slice(0, 100).map((row) => (
                  <tr key={row.rowNumber}>
                    {previewColumns.slice(0, 20).map((column) => <td key={column.name}>{String(row.values[column.name] ?? '')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </aside>
      ) : (
        <aside className="preview empty-preview"><div><FileSpreadsheet size={44} /><h3>Chưa có dữ liệu</h3><p>Tải file để xem trước sheet.</p></div></aside>
      )}
    </main>
  )
}
