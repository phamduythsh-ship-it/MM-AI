import React, { useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { BarChart3, Bot, FileSpreadsheet, Send, Trash2, Upload } from 'lucide-react'

const money = (v) => new Intl.NumberFormat('vi-VN').format(v)

export default function App() {
  const [sheets, setSheets] = useState([])
  const [active, setActive] = useState(0)
  const [fileName, setFileName] = useState('')
  const [messages, setMessages] = useState([
    { role: 'assistant', text: 'Tải file Excel lên, sau đó hỏi tôi bất cứ câu hỏi nào về dữ liệu.' }
  ])
  const [question, setQuestion] = useState('')
  const inputRef = useRef(null)

  const rows = sheets[active]?.rows || []
  const columns = useMemo(() => {
    if (!rows.length) return []
    return [...new Set(rows.flatMap((r) => Object.keys(r)))]
  }, [rows])

  async function loadFile(file) {
    if (!file) return
    setFileName(file.name)
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
    const loaded = workbook.SheetNames.map((name) => {
      const ws = workbook.Sheets[name]
      return { name, rows: XLSX.utils.sheet_to_json(ws, { defval: '' }) }
    })
    setSheets(loaded)
    setActive(0)
    setMessages([{ role: 'assistant', text: `Đã đọc **${file.name}** gồm ${loaded.length} sheet và ${loaded[0]?.rows.length || 0} dòng ở sheet đầu tiên. Bạn muốn phân tích gì?` }])
  }

  function analyze(text) {
    const q = text.toLowerCase()
    if (!rows.length) return 'Bạn hãy tải file Excel trước.'

    if (/có bao nhiêu (dòng|bản ghi)|bao nhiêu dòng|tổng số dòng/.test(q)) {
      return `Sheet **${sheets[active].name}** có **${rows.length} dòng dữ liệu**.`
    }

    if (/tên cột|các cột|bao nhiêu cột|cột nào/.test(q)) {
      return `Các cột trong sheet này: **${columns.join(', ') || 'không có'}**.`
    }

    if (/tổng|sum|cộng/.test(q)) {
      const candidates = columns.filter((c) => rows.some((r) => typeof r[c] === 'number'))
      if (!candidates.length) return 'Không tìm thấy cột số để tính tổng.'
      const sums = candidates.map((c) => {
        const total = rows.reduce((n, r) => n + (typeof r[c] === 'number' ? r[c] : 0), 0)
        return `- **${c}:** ${money(total)}`
      })
      return `Tổng các cột số:\n${sums.join('\n')}`
    }

    if (/trung bình|average|mean/.test(q)) {
      const values = []
      columns.forEach((c) => {
        const nums = rows.map((r) => r[c]).filter((v) => typeof v === 'number')
        if (nums.length) values.push(`- **${c}:** ${money(nums.reduce((a, b) => a + b, 0) / nums.length)}`)
      })
      return values.length ? `Giá trị trung bình:\n${values.join('\n')}` : 'Không tìm thấy cột số.'
    }

    if (/cao nhất|lớn nhất|max/.test(q)) {
      const found = []
      columns.forEach((c) => {
        const nums = rows.map((r) => r[c]).filter((v) => typeof v === 'number')
        if (nums.length) found.push(`- **${c}:** ${money(Math.max(...nums))}`)
      })
      return found.length ? `Giá trị lớn nhất:\n${found.join('\n')}` : 'Không tìm thấy cột số.'
    }

    if (/thấp nhất|nhỏ nhất|min/.test(q)) {
      const found = []
      columns.forEach((c) => {
        const nums = rows.map((r) => r[c]).filter((v) => typeof v === 'number')
        if (nums.length) found.push(`- **${c}:** ${money(Math.min(...nums))}`)
      })
      return found.length ? `Giá trị nhỏ nhất:\n${found.join('\n')}` : 'Không tìm thấy cột số.'
    }

    const matches = []
    const terms = text.trim().split(/\s+/).filter((t) => t.length > 1)
    rows.forEach((r, i) => {
      const haystack = Object.values(r).join(' ').toLowerCase()
      if (terms.some((t) => haystack.includes(t.toLowerCase()))) matches.push({ index: i + 1, row: r })
    })

    if (matches.length) {
      const preview = matches.slice(0, 5).map((m) => `- Dòng ${m.index}: ${Object.entries(m.row).map(([k, v]) => `${k}: ${String(v)}`).join(' | ')}`).join('\n')
      return `Tìm thấy **${matches.length} dòng** phù hợp:\n${preview}${matches.length > 5 ? '\n- ...' : ''}`
    }

    return `Tôi đã tìm trên sheet **${sheets[active].name}** nhưng chưa tìm thấy nội dung khớp. Thử hỏi: “tổng”, “trung bình”, “cao nhất”, “thấp nhất”, “bao nhiêu dòng” hoặc tên dữ liệu cần tìm.`
  }

  function send() {
    const text = question.trim()
    if (!text) return
    setMessages((m) => [...m, { role: 'user', text }, { role: 'assistant', text: analyze(text) }])
    setQuestion('')
  }

  return (
    <main className="app">
      <aside className="sidebar">
        <div className="brand"><div className="brand-icon"><BarChart3 size={22} /></div><span>MM-AI</span></div>
        <button className="upload-btn" onClick={() => inputRef.current?.click()}><Upload size={18} /> Tải file Excel</button>
        <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => loadFile(e.target.files[0])} />
        {fileName && (
          <div className="file-card">
            <FileSpreadsheet size={20} /><div><b>{fileName}</b><small>{sheets.length} sheet • {rows.length} dòng</small></div>
          </div>
        )}
        <div className="sheets">
          {sheets.map((s, i) => <button key={s.name} className={i === active ? 'sheet active' : 'sheet'} onClick={() => setActive(i)}>{s.name}</button>)}
        </div>
        <button className="clear" onClick={() => { setSheets([]); setFileName(''); setMessages([{ role: 'assistant', text: 'Tải file Excel lên để bắt đầu.' }]) }}><Trash2 size={16} /> Xóa dữ liệu</button>
      </aside>

      <section className="chat">
        <header><div><Bot size={20} /><b>Trợ lý phân tích dữ liệu</b></div><span>{active >= 0 && sheets[active] ? sheets[active].name : 'Chưa có sheet'}</span></header>
        <div className="messages">
          {messages.map((m, i) => <div key={i} className={`message ${m.role}`}><div className="avatar">{m.role === 'assistant' ? <Bot size={17} /> : 'Bạn'}</div><div className="bubble">{m.text.split('\n').map((line, j) => <p key={j} dangerouslySetInnerHTML={{ __html: line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>') }} />)}</div></div>)}
        </div>
        <div className="composer"><input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Hỏi dữ liệu: tổng doanh thu, dòng cao nhất…" /><button onClick={send} aria-label="Gửi"><Send size={19} /></button></div>
      </section>

      {rows.length > 0 && <aside className="preview"><h3>Xem dữ liệu</h3><div className="table-wrap"><table><thead><tr>{columns.slice(0, 8).map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.slice(0, 15).map((r, i) => <tr key={i}>{columns.slice(0, 8).map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody></table></div></aside>}
    </main>
  )
}
