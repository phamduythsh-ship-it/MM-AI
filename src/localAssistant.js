import { normalizeText } from '../shared/workbookEngine.js'

const synonymGroups = [
  ['date', 'day', 'ngay', 'ngày', 'thoi gian', 'time'],
  ['department', 'dept', 'bo phan', 'bộ phận', 'xuong', 'xưởng', 'team'],
  ['revenue', 'sales', 'doanh thu', 'sales amount'],
  ['amount', 'value', 'so tien', 'số tiền', 'gia tri', 'giá trị'],
  ['quantity', 'qty', 'so luong', 'số lượng'],
  ['repair', 'repair log', 'sua loi', 'sửa lỗi', 'loi', 'lỗi'],
  ['status', 'trang thai', 'trạng thái'],
  ['customer', 'khach hang', 'khách hàng'],
  ['product', 'san pham', 'sản phẩm']
].map((group) => group.map(normalizeText))

const operationPhrases = {
  sum: ['tổng', 'cộng', 'sum', 'total'],
  avg: ['trung bình', 'average', 'avg', 'mean'],
  min: ['thấp nhất', 'nhỏ nhất', 'minimum', 'min'],
  max: ['cao nhất', 'lớn nhất', 'maximum', 'max'],
  count: ['bao nhiêu', 'số lượng dòng', 'đếm', 'count', 'how many'],
  compare: ['so sánh', 'compare', 'khác nhau', 'tăng giảm'],
  trend: ['xu hướng', 'trend', 'theo thời gian', 'qua các tháng']
}

function tokens(value) {
  return normalizeText(value).split(/[^a-z0-9]+/).filter((token) => token.length > 1)
}

function editDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i++) {
    let diagonal = previous[0]
    previous[0] = i
    for (let j = 1; j <= right.length; j++) {
      const above = previous[j]
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1))
      diagonal = above
    }
  }
  return previous[right.length]
}

function termSimilarity(left, right) {
  if (left === right) return 1
  if (left.length > 3 && (left.includes(right) || right.includes(left))) return 0.8
  const distance = editDistance(left, right)
  return Math.max(0, 1 - distance / Math.max(left.length, right.length))
}

function semanticMatchScore(query, candidate) {
  const normalizedQuery = normalizeText(query)
  const normalizedCandidate = normalizeText(candidate)
  if (normalizedQuery.includes(normalizedCandidate) && normalizedCandidate.length > 2) return 1
  const queryTokens = tokens(query)
  const candidateTokens = tokens(candidate)
  let score = candidateTokens.reduce((sum, candidateToken) => {
    const best = Math.max(0, ...queryTokens.map((queryToken) => termSimilarity(queryToken, candidateToken)))
    return sum + best
  }, 0) / Math.max(candidateTokens.length, 1)

  for (const group of synonymGroups) {
    if (group.some((term) => normalizedQuery.includes(term)) &&
        group.some((term) => normalizedCandidate.includes(term))) score = Math.max(score, 0.9)
  }
  return score
}

function detectOperation(question) {
  const normalized = normalizeText(question)
  for (const [operation, phrases] of Object.entries(operationPhrases)) {
    if (phrases.some((phrase) => normalized.includes(normalizeText(phrase)))) return operation
  }
  return 'search'
}

function parseDateMention(question) {
  const normalized = normalizeText(question)
  const slash = normalized.match(/(?:ngay\s*)?(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?/)
  if (slash) return { day: Number(slash[1]), month: Number(slash[2]), year: slash[3] ? Number(slash[3]) : null }
  const monthWords = [
    ['january', 'jan', 'thang mot'], ['february', 'feb', 'thang hai'], ['march', 'mar', 'thang ba'],
    ['april', 'apr', 'thang tu'], ['may', 'thang nam'], ['june', 'jun', 'thang sau'],
    ['july', 'jul', 'thang bay'], ['august', 'aug', 'thang tam'], ['september', 'sept', 'sep', 'thang chin'],
    ['october', 'oct', 'thang muoi'], ['november', 'nov', 'thang muoi mot'], ['december', 'dec', 'thang muoi hai']
  ]
  for (let index = 0; index < monthWords.length; index++) {
    const alias = monthWords[index].find((word) => normalized.includes(word))
    if (alias) {
      const monthMatch = normalized.match(/(?:thang|month)\s*(\d{1,2})/)
      const dayBeforeMonth = normalized.match(new RegExp(`(\\d{1,2})\\s*${alias}`))
      const monthBeforeDay = normalized.match(new RegExp(`${alias}\\s*(\\d{1,2})`))
      const year = normalized.match(/\b(20\d{2})\b/)
      return {
        day: dayBeforeMonth ? Number(dayBeforeMonth[1]) : monthBeforeDay ? Number(monthBeforeDay[1]) : null,
        month: monthMatch ? Number(monthMatch[1]) : index + 1,
        year: year ? Number(year[1]) : null
      }
    }
  }
  return null
}

function dateMatches(left, right) {
  if (!left || !right || left.month !== right.month) return false
  if (right.day !== null && right.day !== undefined && left.day !== right.day) return false
  if (right.year && left.year && left.year !== right.year) return false
  return true
}

function findBestColumn(question, sheets, requiredType) {
  const candidates = sheets.flatMap((sheet) => sheet.columns.map((column) => ({
    sheet,
    column,
    score: semanticMatchScore(question, column.name)
  })))
  const typed = requiredType ? candidates.filter(({ column }) => column.type === requiredType) : candidates
  const ranked = (typed.length ? typed : candidates).sort((a, b) => b.score - a.score)
  return ranked[0]?.score >= 0.25 ? ranked[0] : null
}

function findSheetMentions(question, sheets) {
  const normalizedQuestion = normalizeText(question)
  const mentioned = sheets.filter((sheet) => {
    const name = normalizeText(sheet.name)
    return name.length > 1 && normalizedQuestion.includes(name)
  })
  return mentioned.map((sheet) => sheet.name)
}

function findValueFilters(question, sheets, dateMention, tableSections = []) {
  const conditions = []
  for (const sheet of sheets) {
    const selectedTables = tableSections
      .filter((table) => normalizeText(table.sheet) === normalizeText(sheet.name))
      .map((requested) => (sheet.tables || []).find((table) => table.headerRow === requested.headerRow))
      .filter(Boolean)
    const sources = selectedTables.length
      ? selectedTables
      : [{ columns: sheet.columns, rows: sheet.rows }]
    for (const source of sources) for (const column of source.columns) {
      if (column.type === 'date' && dateMention) {
        conditions.push({
          column: column.name,
          operator: 'date_day_month',
          value: dateMention
        })
        continue
      }

      if (column.type !== 'text') continue
      const values = new Map()
      for (const row of source.rows.slice(0, 12000)) {
        const value = String(row.values[column.name] ?? '').trim()
        const normalized = normalizeText(value)
        if (value.length >= 2 && normalized.length >= 2) values.set(normalized, value)
      }
      const matchingValue = [...values.entries()]
        .filter(([normalized]) => normalizedQuestionHas(normalizeText(question), normalized))
        .sort((a, b) => b[0].length - a[0].length)[0]
      if (matchingValue) {
        conditions.push({
          column: column.name,
          operator: 'equals',
          value: matchingValue[1],
          sheet: sheet.name
        })
      }
    }
  }
  return conditions
}

function normalizedQuestionHas(question, value) {
  if (question.includes(value)) return true
  const words = tokens(value)
  if (!words.length || words.some((word) => word.length < 3)) return false
  return words.every((word) => question.split(' ').some((queryWord) => termSimilarity(queryWord, word) >= 0.85))
}

function removeMatchedTerms(question, matchedValues) {
  let remainder = normalizeText(question)
  for (const value of matchedValues) {
    for (const term of synonymGroups.flat()) {
      if (term.length > 2 && normalizeText(value).includes(term)) remainder = remainder.replace(term, ' ')
    }
    remainder = remainder.replace(normalizeText(value), ' ')
  }
  return remainder.replace(/\b(tong|sum|average|trung binh|bao nhieu|total|theo|ngay|thang|nam|so sanh|xu huong)\b/g, ' ').trim()
}

function findSearchTerms(question, workbook, conditions, tableSections) {
  let remainder = normalizeText(question)
  const removable = [
    ...workbook.map((sheet) => sheet.name),
    ...workbook.flatMap((sheet) => sheet.columns.map((column) => column.name)),
    ...tableSections.flatMap((section) => tokens(section.title)),
    ...conditions.map((condition) => condition.value).filter((value) => typeof value === 'string'),
    ...synonymGroups.flat(),
    ...Object.values(operationPhrases).flat()
  ].sort((a, b) => String(b).length - String(a).length)
  for (const value of removable) {
    const normalized = normalizeText(value)
    if (normalized.length > 1) remainder = remainder.replaceAll(normalized, ' ')
  }
  const stopWords = new Set([
    'lay', 'tim', 'cho', 'toi', 'giup', 'hay', 'du', 'lieu', 'cua', 'trong', 'voi', 'tu',
    'ngay', 'thang', 'nam', 'theo', 'tung', 'cac', 'mot', 'so', 'data', 'find', 'show',
    'get', 'from', 'for', 'the', 'and', 'with', 'all', 'sheet', 'sheets', 'compare',
    'monthly', 'month', 'daily', 'yearly', 'between', 'during', 'last', 'this', 'tinh'
  ])
  return tokens(remainder).filter((token) => token.length > 2 && !stopWords.has(token)).slice(0, 8)
}

function tableTitleMatchesQuestion(question, title) {
  const ignoredTerms = new Set([
    'lay', 'tim', 'cho', 'toi', 'giup', 'hay', 'du', 'lieu', 'cua', 'trong', 'voi', 'tu',
    'ngay', 'thang', 'nam', 'date', 'day', 'month', 'year', 'data', 'table', 'sheet',
    'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may', 'jun',
    'june', 'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october',
    'nov', 'november', 'dec', 'december'
  ])
  const queryTerms = tokens(question).filter((term) => !ignoredTerms.has(term) && !/^\d+$/.test(term))
  const titleTerms = tokens(title)
  return queryTerms.some((queryTerm) =>
    titleTerms.some((titleTerm) => queryTerm === titleTerm || termSimilarity(queryTerm, titleTerm) >= 0.9)
  )
}

export function planLocalAnalysis(question, workbook) {
  const operation = detectOperation(question)
  const dateMention = parseDateMention(question)
  const explicitlyMentionedSheets = findSheetMentions(question, workbook)
  const dateSheets = dateMention
    ? workbook.filter((sheet) => dateMatches(parseDateMention(sheet.name), dateMention)).map((sheet) => sheet.name)
    : []
  const dateDataSheets = dateMention
    ? workbook.filter((sheet) =>
        (sheet.tables || []).some((table) =>
          table.columns.some((column) =>
            column.type === 'date' && table.rows.some((row) =>
              dateMatches(parseDateMention(String(row.values[column.name] ?? '')), dateMention)
            )
          )
        )
      ).map((sheet) => sheet.name)
    : []
  const sheets = explicitlyMentionedSheets.length
    ? explicitlyMentionedSheets
    : dateMention
      ? dateSheets.length ? dateSheets : dateDataSheets
      : []
  const relevantSheets = sheets.length
    ? workbook.filter((sheet) => sheets.includes(sheet.name))
    : dateMention
    ? workbook.filter((sheet) => dateMatches(parseDateMention(sheet.name), dateMention))
      : workbook
  const exactDateSources = dateMention
    ? relevantSheets.flatMap((sheet) => {
        const sheetDateMatches = dateMatches(parseDateMention(sheet.name), dateMention)
        return (sheet.tables || [])
          .filter((table) => {
            const tableDate = parseDateMention(table.title)
            const sectionMentionsDate = tableDate && tableDate.day !== null && tableDate.day !== undefined
            const tableHasMatchingDate = table.columns.some((column) =>
              column.type === 'date' && table.rows.some((row) =>
                dateMatches(parseDateMention(String(row.values[column.name] ?? '')), dateMention)
              )
            )
            return sectionMentionsDate
              ? dateMatches(tableDate, dateMention)
              : sheetDateMatches || tableHasMatchingDate
          })
          .map((table) => ({ sheet: sheet.name, headerRow: table.headerRow, title: table.title }))
      })
    : []
  const tableSections = relevantSheets.flatMap((sheet) =>
    (sheet.tables || [])
      .filter((table) => {
        if (dateMention) {
          const dateAllowed = exactDateSources.some((source) =>
            source.sheet === sheet.name && source.headerRow === table.headerRow
          )
          if (!dateAllowed) return false
        }
        const normalizedQuestion = normalizeText(question)
        const normalizedTitle = normalizeText(table.title)
        if (tableTitleMatchesQuestion(question, table.title)) return true
        if (normalizedQuestion.includes('repair') || normalizedQuestion.includes('repair log')) {
          return normalizedTitle.includes('repair')
        }
        return semanticMatchScore(question, table.title) >= 0.55
      })
      .map((table) => ({ sheet: sheet.name, headerRow: table.headerRow, title: table.title }))
  )
  const sectionRequested = workbook.some((sheet) =>
    (sheet.tables || []).some((table) => tableTitleMatchesQuestion(question, table.title))
  )
  const numericTarget = operation === 'sum' || operation === 'avg' || operation === 'min' || operation === 'max'
    ? findBestColumn(question, relevantSheets, 'number')
    : null
  const dateTarget = (operation === 'compare' || operation === 'trend' || dateMention)
    ? findBestColumn(question, relevantSheets, 'date')
    : null
  const filters = findValueFilters(question, relevantSheets, dateMention, tableSections)
  const groupTarget = operation === 'compare' || operation === 'trend'
    ? (dateTarget || findBestColumn(question, relevantSheets, 'text'))
    : null
  const metric = numericTarget || findBestColumn(
    removeMatchedTerms(question, [dateTarget?.column.name || '', ...filters.map((filter) => filter.value || '')]),
    relevantSheets,
    'number'
  )
  const mentionsGrouping = [' theo ', ' by ', ' per ', ' theo tung ', 'chia theo'].some((phrase) =>
    ` ${normalizeText(question)} `.includes(phrase)
  )
  const normalizedQuestion = normalizeText(question)
  const groupByGranularity = groupTarget?.column.type === 'date'
    ? (normalizedQuestion.includes('month') || normalizedQuestion.includes('thang')
        ? 'month'
        : normalizedQuestion.includes('year') || normalizedQuestion.includes('nam')
          ? 'year'
          : 'day')
    : undefined

  const conditions = filters
  const searchTerms = findSearchTerms(question, relevantSheets, conditions, tableSections)
  const groupBy = groupTarget?.column.name || (
    mentionsGrouping
      ? findBestColumn(question, relevantSheets, 'text')?.column.name || null
      : null
  )
  const metrics = operation === 'count'
    ? [{ column: relevantSheets[0]?.columns[0]?.name || '', operation: 'count' }]
    : metric
      ? [{ column: metric.column.name, operation: operation === 'avg' ? 'avg' : operation === 'min' || operation === 'max' ? operation : 'sum' }]
      : []
  const engineOperation = operation === 'search' ? 'search' : groupBy ? 'aggregate' : 'aggregate'

  return {
    operation: engineOperation,
    intent: operation,
    sheets,
    tableSections,
    sectionRequested,
    dateMention,
    dateMatched: !dateMention || (relevantSheets.length > 0 && (
      exactDateSources.length > 0 ||
      relevantSheets.some((sheet) => sheet.columns.some((column) =>
        column.type === 'date' && sheet.rows.some((row) =>
          dateMatches(parseDateMention(String(row.values[column.name] ?? '')), dateMention)
        )
      )) ||
      relevantSheets.some((sheet) => exactDateSources.length === 0 && !sheet.tables?.length && dateSheets.includes(sheet.name))
    )),
    columns: [],
    conditions,
    searchTerms,
    groupBy,
    groupByGranularity,
    metrics,
    limit: 200,
    reasoning: `Nhận diện ý định: ${operation}; sheet liên quan: ${sheets.length ? sheets.join(', ') : 'toàn workbook'}; ${metric ? `chỉ số: ${metric.column.name}` : 'chưa xác định chắc chắn cột số'}.`,
    unsupported: (operation !== 'search' && !metric && operation !== 'count')
  }
}

function fmt(value) {
  return typeof value === 'number' ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value) : String(value ?? '')
}

export function explainLocalResult(question, plan, result) {
  if (!plan.dateMatched) {
    const date = plan.dateMention
    return `Không tìm thấy nguồn dữ liệu đúng ngày ${date?.day ?? ''}/${date?.month ?? ''}${date?.year ? `/${date.year}` : ''}. Tôi không thay bằng ngày gần nhất hoặc ngày khác.`
  }
  if (plan.unsupported) {
    return `Tôi nhận ra bạn muốn phân tích dạng “${plan.intent}”, nhưng chưa xác định chắc chắn cột số cần tính từ cấu trúc file. Hãy nêu tên cột hoặc mở sheet để xem tiêu đề.`
  }
  if (!result.records.length) {
    return `Không tìm thấy dữ liệu phù hợp trong ${plan.sheets.length ? plan.sheets.join(', ') : 'toàn bộ workbook'}. Tôi không suy đoán kết quả khi dữ liệu không khớp.`
  }
  if (plan.intent === 'search') {
    return result.rowCount
      ? `Tìm thấy ${result.rowCount} dòng phù hợp. Kết quả bên dưới lấy trực tiếp từ workbook.`
      : 'Không tìm thấy dữ liệu phù hợp trong workbook; không có dòng nào khớp câu hỏi.'
  }
  if (plan.intent === 'count') {
    return `Đếm được ${result.rowCount} dòng phù hợp trong ${result.sources.length} vị trí nguồn.`
  }
  const metricName = plan.metrics[0] ? `${plan.metrics[0].operation}_${plan.metrics[0].column}` : ''
  const descriptions = result.records.map((record) => {
    const grouping = plan.groupBy ? `${record[plan.groupBy]}: ` : `${record.sheet}: `
    const value = metricName ? record[metricName] : record.rowCount
    return `${grouping}${fmt(value)}`
  })
  const summary = descriptions.join('; ')
  const prefix = plan.intent === 'compare'
    ? 'So sánh theo nhóm'
    : plan.intent === 'trend'
      ? 'Tổng hợp theo thời gian'
      : 'Kết quả tính toán'
  return `${prefix}: ${summary}. Các giá trị được tính từ workbook; số dòng nguồn: ${result.rowCount}.`
}
