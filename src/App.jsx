import React, { useEffect, useRef, useState } from 'react'
import { BarChart3, Bot, Download, FileSpreadsheet, Send, Trash2, Upload } from 'lucide-react'
import { ensureLocalModel, LOCAL_MODEL_ID, createAnalysisPlan, explainAnalysis } from './localAI'
import { workbookMetadata } from '../shared/workbookEngine'

function createExcelWorker() {
  return new Worker(new URL('./workers/excelWorker.js', import.meta.url), { type: 'module' })
}

function tableFromResult(result) {
  if (!result?.records?.length) return null
  return { headers: Object.keys(result.records[0]), rows: result.records.slice(0, 500) }
}

function limitWorkbook(workbook, plan) {
  const requested = Array.isArray(plan?.sheets) ? plan.sheets : []
  const normalized = requested.map((name) => String(name).toLowerCase())
  const selected = requested.length
    ? workbook.filter((sheet) => {
        const name = sheet.name.toLowerCase()
        return normalized.some((requestedName) =>
          name.includes(requestedName) || requestedName.includes(name)
        )
      })
    : workbook

  return selected.slice(0, 20).map((sheet) => ({
    ...sheet,
    columns: sheet.columns.slice(0, 100),
    rows: sheet.rows.slice(0, 5000)
  }))
}

export default function App() {
  const [workbook, setWorkbook] = useState([])
  const [active, setActive] = useState(0)
  const [fileName, setFileName] = useState('')
  const [messages, setMessages] = useState([
    { role: 'assistant', text: 'Tải file Excel hoặc CSV lên. MM-AI sẽ chạy trong trình duyệt, khám phá cấu trúc workbook và phân tích dữ liệu thực.' }
  ])
  const [question, setQuestion] = useState('')
  const [thinking, setThinking] = useState('')
  const [modelStatus, setModelStatus] = useState({ state: 'ready_to_load', detail: 'MM-AI model chưa được tải' })
  const [modelProgress, setModelProgress] = useState(0)
  const inputRef = useRef(null)
  const messagesRef = useRef(null)
  const workerRef = useRef(null)
  const requestIdRef = useRef(0)
  const pendingRef = useRef(new Map())

  const activeSheet = workbook[active]
  const previewRows = activeSheet?.rows || []
  const previewColumns = activeSheet?.columns || []

  useEffect(() => {
    const worker = createExcelWorker()
    workerRef.current = worker
    worker.onmessage = (event) => {
      const { id, type, payload } = event.data
      const pending = pendingRef.current.get(id)
      if (!pending) return
      pendingRef.current.delete(id)
      if (type === 'error') pending.reject(new Error(payload.message))
      else pending.resolve(payload)
    }
    return () => worker.terminate()
  }, [])

  useEffect(() => {
    if (messagesRef.current) messagesRef.current.scrollTop = messagesRef.current.scrollHeight
  }, [messages, thinking])

  function callWorker(type, payload) {
    return new Promise((resolve, reject) => {
      const id = ++requestIdRef.current
      pendingRef.current.set(id, { resolve, reject })
      workerRef.current.postMessage({ id, type, payload }, payload.buffer ? [payload.buffer] : [])
    })
  }

  async function loadFile(file) {
    if (!file) return
    setThinking(`Đang đọc ${file.name} trong trình duyệt...`)
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const buffer = await file.arrayBuffer()
      const response = await callWorker('read', { buffer })
      if (!response.workbook.length) throw new Error('Không tìm thấy sheet dữ liệu trong workbook.')
      setWorkbook(response.workbook)
      setActive(0)
      setFileName(file.name)
      setMessages([{
        role: 'assistant',
        text: `Đã đọc ${response.workbook.length} sheet hoàn toàn trong trình duyệt: ${response.workbook.map((sheet) => `${sheet.name} (${sheet.rowCount} dòng)`).join(', ')}.`
      }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', text: `Không đọc được file: ${error.message}` }])
    } finally {
      setThinking('')
    }
  }

  async function loadModel() {
    setModelStatus({ state: 'loading', detail: 'Đang tải MM-AI model...' })
    setModelProgress(0)
    try {
      await ensureLocalModel((progress) => {
        setModelProgress(Math.round((progress.progress || 0) * 100))
        setModelStatus({ state: 'loading', detail: progress.text || 'Đang tải model...' })
      })
      setModelProgress(100)
      setModelStatus({ state: 'ready', detail: `${LOCAL_MODEL_ID} đã sẵn sàng` })
    } catch (error) {
      setModelStatus({ state: 'error', detail: error.message })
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

    try {
      setThinking('Đang tải hoặc khởi tạo MM-AI model...')
      await ensureLocalModel((progress) => {
        setModelProgress(Math.round((progress.progress || 0) * 100))
        setModelStatus({ state: 'loading', detail: progress.text || 'Đang tải model...' })
      })
      setModelStatus({ state: 'ready', detail: `${LOCAL_MODEL_ID} đã sẵn sàng` })

      setThinking('MM-AI đang hiểu câu hỏi và lập kế hoạch...')
      const plan = await createAnalysisPlan(text, workbookMetadata(workbook), messages.slice(-8))
      setThinking('Bộ xử lý Excel đang truy vấn và tính toán...')
      const response = await callWorker('execute', {
        plan,
        workbook: limitWorkbook(workbook, plan)
      })

      setThinking('MM-AI đang đối chiếu kết quả thực và viết câu trả lời...')
      const explanation = await explainAnalysis(text, plan, response.result, messages.slice(-8))
      const table = tableFromResult(response.result)
      setMessages((current) => [...current, {
        role: 'assistant',
        text: explanation.answer,
        table: explanation.tableHeaders?.length
          ? {
              headers: explanation.tableHeaders,
              rows: (explanation.tableRows || []).map((row) =>
                Array.isArray(row)
                  ? Object.fromEntries(explanation.tableHeaders.map((header, index) => [header, row[index]]))
                  : row
              )
            }
          : table,
        sources: explanation.sources?.length ? explanation.sources : response.result.sources,
        confidence: explanation.confidence,
        plan
      }])
    } catch (error) {
      setMessages((current) => [...current, {
        role: 'assistant',
        text: `MM-AI không thể phân tích: ${error.message}`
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
              {sheet.name}<small>{sheet.rowCount} dòng</small>
            </button>
          ))}
        </div>
        <button className={`model-status ${modelStatus.state}`} onClick={loadModel} disabled={modelStatus.state === 'loading'}>
          <Download size={14} />
          <span>{modelStatus.detail}{modelStatus.state === 'loading' ? ` • ${modelProgress}%` : ''}</span>
        </button>
        <button className="clear" onClick={clearWorkbook}><Trash2 size={16} /> Xóa dữ liệu</button>
      </aside>

      <section className="chat">
        <header>
          <div><Bot size={20} /><b>MM-AI Trợ lý dữ liệu</b></div>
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
                      <thead><tr>{message.table.headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
                      <tbody>{message.table.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>{message.table.headers.map((header) => <td key={header}>{String(row[header] ?? '')}</td>)}</tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                {message.sources?.length > 0 && (
                  <div className="sources"><b>Nguồn dữ liệu:</b> {message.sources.slice(0, 12).map((source) => `${source.sheet || '?'}${source.row ? `, dòng ${source.row}` : ''}`).join(' • ')}</div>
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
            placeholder="Hỏi, so sánh, tổng hợp hoặc phân tích dữ liệu..."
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
              <tbody>{previewRows.slice(0, 100).map((row) => (
                <tr key={row.rowNumber}>{previewColumns.slice(0, 20).map((column) => <td key={column.name}>{String(row.values[column.name] ?? '')}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </aside>
      ) : (
        <aside className="preview empty-preview"><div><FileSpreadsheet size={44} /><h3>Chưa có dữ liệu</h3><p>Tải file để xem trước sheet.</p></div></aside>
      )}
    </main>
  )
}
