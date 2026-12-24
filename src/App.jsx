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
      return {
        name,
        rows: XLSX.utils.sheet_to_json(ws, { defval: '', raw: false, blankrows: false }),
        grid: XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: false })
      }
    })
    setSheets(loaded)
    setActive(0)
    setMessages([{ role: 'assistant', text: `Đã đọc **${file.name}** gồm ${loaded.length} sheet. Mọi câu hỏi sẽ tìm trên toàn bộ workbook, không chỉ sheet đang xem.` }])
  }

  function analyze(text) {
    const q = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (!sheets.length) return 'Bạn hãy tải file Excel trước.'

    const dateMatch = text.match(/(?:ngay\s*)?(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?/i)
    const repairIntent = /repair|repair log/i.test(text)
    const deptTerms = ['sizing', 'weaving', 'dyeing', 'finishing', 'cutting', 'sewing', 'shower towel', 'utility', 'set+qc']
    const dept = deptTerms.find((term) => q.includes(term))

    if (dateMatch && repairIntent && dept) {
      const day = Number(dateMatch[1])
      const month = Number(dateMatch[2])
      const dateText = `${day}/${month}`
      const normText = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()

      for (const sheet of sheets) {
        const grid = sheet.grid || []
        for (let repairRow = 0; repairRow < grid.length; repairRow++) {
          const repairText = normText(grid[repairRow].join(' | '))
          if (!repairText.includes('repair')) continue

          const dateNear = grid.slice(Math.max(0, repairRow - 30), repairRow + 31)
            .some((row) => row.some((value) => normText(value).includes(dateText)))
          const deptNear = grid.slice(Math.max(0, repairRow - 35), repairRow + 36)
            .some((row) => normText(row.join(' | ')).includes(dept))
          if (!dateNear || !deptNear) continue

          let headerIndex = -1
          let header = []
          for (let r = repairRow; r <= Math.min(grid.length - 1, repairRow + 12); r++) {
            const values = grid[r].filter((value) => String(value ?? '').trim())
            if (values.length >= 3) {
              headerIndex = r
              header = grid[r].map((value) => String(value ?? '').trim())
              break
            }
          }
          if (headerIndex < 0) continue

          const headers = ['Sheet', 'Dòng', ...header.filter(Boolean)]
          const records = []
          for (let r = headerIndex + 1; r < Math.min(grid.length, headerIndex + 120); r++) {
            const row = grid[r]
            if (row.every((value) => String(value ?? '').trim() === '')) {
              if (records.length) break
              continue
            }
            const textValue = normText(row.join(' | '))
            if (textValue.includes('inspection') && !textValue.includes(dept)) break

            if (textValue.includes(dept)) {
              const record = { Sheet: sheet.name, Dòng: String(r + 1) }
              header.forEach((name, column) => {
                if (name) record[name] = String(row[column] ?? '')
              })
              records.push(record)
            }
          }

          if (records.length) {
            return {
              table: true,
              title: `REPAIR LOG ${dept.toUpperCase()} - ngày ${day}/${month}`,
              headers,
              records
            }
          }
        }
      }
      return `Không tìm thấy REPAIR LOG của ${dept.toUpperCase()} vào ngày ${day}/${month} trên toàn bộ workbook.`
    }

    if (dateMatch) {
      const day = Number(dateMatch[1])
      const month = Number(dateMatch[2])
      const dateText = `${day}/${month}`
      for (const sheet of sheets) {
        const grid = sheet.grid || []
        for (let r = 0; r < grid.length; r++) {
          const dateRow = grid[r].some((value) => String(value).includes(dateText) || String(value).match(new RegExp(`${day}[./-]${month}`, 'i')))
          if (!dateRow) continue
          for (let h = Math.max(0, r - 2); h < Math.min(grid.length, r + 25); h++) {
            const header = grid[h].map((value) => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
            const departmentIndex = header.findIndex((value) => value.includes('department') || value.includes('bo phan') || value.includes('xuong'))
            const totalIndex = header.findIndex((value) => value === 'total' || value.includes('tong'))
            const completedIndex = header.findIndex((value) => value.includes('completed') || value.includes('hoan thanh'))
            const notCompletedIndex = header.findIndex((value) => value.includes('not completed') || value.includes('chua hoan thanh'))
            const abnormalIndex = header.findIndex((value) => value.includes('abnorm'))
            if (departmentIndex < 0 || totalIndex < 0 || completedIndex < 0) continue

            const records = []
            for (let i = h + 1; i < grid.length && i < h + 40; i++) {
              const department = String(grid[i][departmentIndex] ?? '').trim()
              if (!department || department.toLowerCase() === 'department') continue
              if (department.toLowerCase().startsWith('total')) continue
              if (grid[i].every((value) => String(value ?? '').trim() === '')) continue
              records.push({
                Sheet: sheet.name,
                Department: department,
                TOTAL: String(grid[i][totalIndex] ?? ''),
                COMPLETED: String(grid[i][completedIndex] ?? ''),
                'NOT COMPLETED': notCompletedIndex >= 0 ? String(grid[i][notCompletedIndex] ?? '') : String(grid[i][completedIndex + 1] ?? ''),
                ABNORM: abnormalIndex >= 0 ? String(grid[i][abnormalIndex] ?? '') : '0'
              })
            }
            if (records.length) {
              return {
                table: true,
                title: `Kết quả ngày ${day}/${month} - INSPECTION`,
                headers: ['Sheet', 'Department', 'TOTAL', 'COMPLETED', 'NOT COMPLETED', 'ABNORM'],
                records
              }
            }
          }
        }
      }
    }

    if (/có bao nhiêu (dòng|bản ghi)|bao nhiêu dòng|tổng số dòng/.test(q)) {
      const count = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0)
      return `Toàn bộ workbook có **${count} dòng dữ liệu** trên **${sheets.length} sheet**.`
    }

    if (/tên cột|các cột|bao nhiêu cột|cột nào/.test(q)) {
      const names = [...new Set(sheets.flatMap((sheet) => sheet.rows.flatMap((row) => Object.keys(row))))]
      return `Các cột trong toàn bộ workbook: **${names.join(', ') || 'không có'}**.`
    }

    const matches = []

    for (const sheet of sheets) {
      sheet.rows.forEach((row, index) => {
        const entries = Object.entries(row)
        const haystack = entries.map(([, value]) => String(value ?? '')).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        let matchesQuery = true

        if (dateMatch) {
          const day = Number(dateMatch[1])
          const month = Number(dateMatch[2])
          matchesQuery = haystack.includes(`${day}/${month}`) ||
            haystack.includes(`${day}-${month}`) ||
            haystack.includes(`${day}.${month}`)
        }
        if (dept) matchesQuery = matchesQuery && haystack.includes(dept)
        if (!dateMatch && !dept) {
          const terms = text.trim().toLowerCase().split(/\s+/).filter((term) => term.length > 1)
          matchesQuery = terms.every((term) => haystack.includes(term))
        }

        if (matchesQuery) {
          entries.forEach(([column, value]) => {
            if (String(value ?? '').trim()) {
              matches.push({ sheet: sheet.name, row: index + 1, column, value: String(value) })
            }
          })
        }
      })
    }

    if (matches.length) {
      return {
        table: true,
        title: `Tìm thấy dữ liệu trên toàn bộ workbook (${matches.length} ô khớp):`,
        headers: ['sheet', 'row', 'column', 'value'],
        records: matches.slice(0, 300)
      }
    }

    return `Không tìm thấy nội dung khớp trên toàn bộ ${sheets.length} sheet. Thử ghi ngày, tên xưởng hoặc từ khóa có trong file.`
  }

  function send() {
    const text = question.trim()
    if (!text) return
    const result = analyze(text)
    const normalizedResult = typeof result === 'string'
      ? null
      : {
          ...result,
          headers: result.headers || (
            result.records?.[0]
              ? Object.keys(result.records[0])
              : []
          )
        }
    setMessages((m) => [
      ...m,
      { role: 'user', text },
      normalizedResult === null
        ? { role: 'assistant', text: result }
        : { role: 'assistant', table: true, title: normalizedResult.title, headers: normalizedResult.headers, records: normalizedResult.records }
    ])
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
          {messages.map((m, i) => (
            <div key={i} className={`message ${m.role}`}>
              <div className="avatar">{m.role === 'assistant' ? <Bot size={17} /> : 'Bạn'}</div>
              <div className="bubble">
                {m.table ? (
                  <>
                    <p><strong>{m.title}</strong></p>
                    <div className="result-table-wrap">
                      <table className="result-table">
                        {(() => {
                          const headers = m.headers?.length
                            ? m.headers
                            : (m.records?.[0] ? Object.keys(m.records[0]) : [])
                          return (
                            <>
                              <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
                              <tbody>{m.records.map((record, j) => (
                                <tr key={j}>
                                  {headers.map((header) => <td key={header}>{record[header] ?? ''}</td>)}
                                </tr>
                              ))}</tbody>
                            </>
                          )
                        })()}
                      </table>
                    </div>
                  </>
                ) : m.text.split('\n').map((line, j) => (
                  <p key={j} dangerouslySetInnerHTML={{ __html: line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>') }} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="composer"><input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Hỏi dữ liệu: tổng doanh thu, dòng cao nhất…" /><button onClick={send} aria-label="Gửi"><Send size={19} /></button></div>
      </section>

      {rows.length > 0 && <aside className="preview"><h3>Xem dữ liệu</h3><div className="table-wrap"><table><thead><tr>{columns.slice(0, 8).map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.slice(0, 15).map((r, i) => <tr key={i}>{columns.slice(0, 8).map((c) => <td key={c}>{String(r[c] ?? '')}</td>)}</tr>)}</tbody></table></div></aside>}
    </main>
  )
}
