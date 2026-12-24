import * as XLSX from 'xlsx'

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function toExcelDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  if (typeof value === 'number' && value > 0 && value < 100000) {
    const parsed = XLSX.SSF?.parse_date_code?.(value)
    if (parsed) return new Date(parsed.y, parsed.m - 1, parsed.d)
  }
  const text = String(value ?? '').trim()
  if (!text) return null
  let match = text.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?/)
  if (match) {
    const day = Number(match[1])
    const month = Number(match[2])
    const year = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : new Date().getFullYear()
    const date = new Date(year, month - 1, day)
    if (!Number.isNaN(date.getTime())) return date
  }
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function inferColumnType(values) {
  const nonEmpty = values.filter((value) => String(value ?? '').trim() !== '')
  if (!nonEmpty.length) return 'empty'
  let numbers = 0
  let dates = 0
  for (const value of nonEmpty) {
    if (typeof value === 'number' || (typeof value === 'string' && /^[-+]?(?:\d+|\d*\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim()))) numbers++
    if (toExcelDate(value)) dates++
  }
  if (numbers / nonEmpty.length >= 0.8) return 'number'
  if (dates / nonEmpty.length >= 0.8) return 'date'
  return 'text'
}

function extractTableRegions(grid) {
  const regions = []
  for (let headerIndex = 0; headerIndex < grid.length - 1; headerIndex++) {
    const header = grid[headerIndex] || []
    const nonEmptyHeader = header
      .map((value, index) => ({ value: String(value ?? '').trim(), index }))
      .filter((item) => item.value)
    if (nonEmptyHeader.length < 2) continue
    if (nonEmptyHeader.some((item) => !Number.isNaN(Number(item.value)))) continue

    const dataRows = []
    let blankRun = 0
    let numericEvidence = 0
    for (let rowIndex = headerIndex + 1; rowIndex < Math.min(grid.length, headerIndex + 100); rowIndex++) {
      const row = grid[rowIndex] || []
      const values = nonEmptyHeader.map(({ index }) => row[index] ?? '')
      if (values.every((value) => String(value ?? '').trim() === '')) {
        blankRun++
        if (blankRun >= 2) break
        continue
      }
      blankRun = 0
      const populated = values.filter((value) => String(value ?? '').trim() !== '')
      const hasDateHeading = populated.some((value) =>
        value instanceof Date ||
        (typeof value === 'number' && value >= 20000 && value <= 80000)
      )
      const headingLabels = populated.filter((value) =>
        !(value instanceof Date) && !(typeof value === 'number' && value >= 20000 && value <= 80000)
      )
      if (dataRows.length > 0 && populated.length <= 2 && hasDateHeading &&
          headingLabels.length === 1 && typeof headingLabels[0] === 'string') break
      if (populated.length < 2) break

      const rowIsAllText = populated.every((value) => typeof value === 'string' && !Number.isFinite(Number(value)))
      if (rowIsAllText && dataRows.length > 0) break

      if (populated.some((value) => typeof value === 'number' || value instanceof Date)) numericEvidence++
      const record = {}
      nonEmptyHeader.forEach(({ value, index }) => {
        record[value] = row[index] ?? ''
      })
      dataRows.push({ rowNumber: rowIndex + 1, values: record })
    }

    if (dataRows.length < 1 || (numericEvidence === 0 && dataRows.length < 3)) continue
    const contextRows = []
    let blankRows = 0
    for (let contextIndex = headerIndex - 1; contextIndex >= Math.max(0, headerIndex - 8); contextIndex--) {
      const row = grid[contextIndex] || []
      const values = row.map((value) => String(value ?? '').trim()).filter(Boolean)
      if (!values.length) {
        blankRows++
        if (blankRows > 2 && contextRows.length) break
        continue
      }
      blankRows = 0
      const hasDateValue = row.some((value) =>
        value instanceof Date ||
        (typeof value === 'number' && value >= 20000 && value <= 80000) ||
        (typeof value === 'string' && /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(value))
      )
      const hasNumericCell = row.some((value) => typeof value === 'number' && !(value >= 20000 && value <= 80000))
      if (hasNumericCell && !hasDateValue && contextRows.length) break
      contextRows.unshift(values.join(' '))
      if (hasDateValue) break
      if (values.length > 2 && contextRows.length) break
    }
    const title = contextRows.join(' ')
    const region = {
      headerRow: headerIndex + 1,
      title,
      columns: nonEmptyHeader.map(({ value, index }) => ({
        name: value,
        index,
        type: inferColumnType(dataRows.map((row) => row.values[value]))
      })),
      rowCount: dataRows.length,
      rows: dataRows
    }
    if (!regions.some((item) => item.headerRow === region.headerRow)) regions.push(region)
  }
  return regions
}

export function profileWorkbook(workbook) {
  return workbook.SheetNames.map((name) => {
    const grid = XLSX.utils.sheet_to_json(workbook.Sheets[name], {
      header: 1,
      defval: '',
      raw: true,
      blankrows: false
    })
    let headerIndex = 0
    let headerScore = -1
    const candidates = grid.slice(0, Math.min(30, grid.length))
    candidates.forEach((row, index) => {
      const nonEmpty = row.filter((value) => String(value ?? '').trim() !== '')
      const unique = new Set(nonEmpty.map(normalizeText)).size
      const score = nonEmpty.length >= 2 ? unique * 10 + nonEmpty.length : 0
      if (score > headerScore) {
        headerScore = score
        headerIndex = index
      }
    })

    const tables = extractTableRegions(grid)
    if (tables.length) {
      const primary = tables.reduce((best, table) =>
        table.rowCount * table.columns.length > best.rowCount * best.columns.length ? table : best
      )
      headerIndex = primary.headerRow - 1
    }

    const headerRow = grid[headerIndex] || []
    const columns = headerRow.map((value, index) => ({
      name: String(value ?? '').trim() || `Column ${index + 1}`,
      index,
      originalName: String(value ?? '').trim()
    }))

    const rows = []
    for (let rowIndex = headerIndex + 1; rowIndex < grid.length; rowIndex++) {
      const values = grid[rowIndex] || []
      if (values.every((value) => String(value ?? '').trim() === '')) continue
      const record = {}
      columns.forEach((column) => {
        record[column.name] = values[column.index] ?? ''
      })
      rows.push({ rowNumber: rowIndex + 1, values: record })
    }

    const enrichedColumns = columns.map((column) => {
      const values = rows.map((row) => row.values[column.name])
      return {
        ...column,
        type: inferColumnType(values),
        nonEmpty: values.filter((value) => String(value ?? '').trim() !== '').length,
        sample: values.slice(0, 5)
      }
    })

    return {
      name,
      headerRow: headerIndex + 1,
      rowCount: rows.length,
      columns: enrichedColumns,
      rows,
      tables
    }
  })
}

export function readWorkbookFromBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  return profileWorkbook(workbook)
}

export function workbookMetadata(workbook) {
  return workbook.map((sheet) => ({
    name: sheet.name,
    headerRow: sheet.headerRow,
    rowCount: sheet.rowCount,
    columns: sheet.columns.map(({ name, type, nonEmpty, sample }) => ({
      name,
      type,
      nonEmpty,
      sample: sample.slice(0, 3)
    })),
    tables: (sheet.tables || []).map((table) => ({
      headerRow: table.headerRow,
      title: table.title,
      rowCount: table.rowCount,
      columns: table.columns,
      sample: table.rows.slice(0, 3).map((row) => row.values)
    }))
  }))
}

export function resolveSheetNames(requestedNames, workbook) {
  if (!Array.isArray(requestedNames) || requestedNames.length === 0) return workbook
  const exact = requestedNames.map((name) => normalizeText(name))
  const exactMatches = workbook.filter((sheet) => exact.includes(normalizeText(sheet.name)))
  if (exactMatches.length) return exactMatches
  const partialMatches = workbook.filter((sheet) => {
    const name = normalizeText(sheet.name)
    return exact.some((requested) => {
      const requestHasDate = /\d/.test(requested)
      if (requestHasDate) return false
      return name.includes(requested) || requested.includes(name)
    })
  })
  return partialMatches
}

export function resolveColumnNames(requestedNames, sheet) {
  if (!Array.isArray(requestedNames) || requestedNames.length === 0) return sheet.columns
  const requested = requestedNames.map(normalizeText)
  return sheet.columns.filter((column) => {
    const name = normalizeText(column.name)
    return requested.includes(name) || requested.some((value) =>
      name.includes(value) || value.includes(name)
    )
  })
}

function numericValue(value) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string') return null
  const cleaned = value.replace(/,/g, '').replace(/[^0-9.+-]/g, '')
  if (!cleaned || cleaned === '.' || cleaned === '+' || cleaned === '-') return null
  const number = Number(cleaned)
  return Number.isFinite(number) ? number : null
}

function matchesCondition(value, condition) {
  const operator = String(condition.operator || 'contains').toLowerCase()
  const target = condition.value
  if (operator === 'is_empty') return String(value ?? '').trim() === ''
  if (operator === 'is_not_empty') return String(value ?? '').trim() !== ''
  if (operator === 'date_day_month') {
    const date = toExcelDate(value)
    if (!date) return false
    return date.getDate() === Number(condition.value?.day) &&
      date.getMonth() + 1 === Number(condition.value?.month) &&
      (!condition.value?.year || date.getFullYear() === Number(condition.value.year))
  }
  if (operator === 'contains') return normalizeText(value).includes(normalizeText(target))
  if (operator === 'starts_with') return normalizeText(value).startsWith(normalizeText(target))
  if (operator === 'equals') return normalizeText(value) === normalizeText(target)
  if (operator === 'not_equals') return normalizeText(value) !== normalizeText(target)

  const number = numericValue(value)
  const targetNumber = numericValue(target)
  if (number !== null && targetNumber !== null) {
    if (operator === 'gt') return number > targetNumber
    if (operator === 'gte') return number >= targetNumber
    if (operator === 'lt') return number < targetNumber
    if (operator === 'lte') return number <= targetNumber
  }

  const date = toExcelDate(value)
  const targetDate = toExcelDate(target)
  if (date && targetDate) {
    if (operator === 'before') return date < targetDate
    if (operator === 'after') return date > targetDate
    if (operator === 'date_equals') return date.toDateString() === targetDate.toDateString()
  }
  if (operator === 'between' && Array.isArray(target) && target.length === 2) {
    const first = toExcelDate(value)
    const start = toExcelDate(target[0])
    const end = toExcelDate(target[1])
    if (first && start && end) return first >= start && first <= end
  }
  return false
}

function selectRows(sheet, conditions = []) {
  return sheet.rows.filter((row) => conditions.every((condition) => {
    if (condition.sheet && normalizeText(condition.sheet) !== normalizeText(sheet.name)) return true
    const column = sheet.columns.find((item) =>
      normalizeText(item.name) === normalizeText(condition.column) ||
      normalizeText(item.name).includes(normalizeText(condition.column)) ||
      normalizeText(condition.column).includes(normalizeText(item.name))
    )
    if (!column) return false
    return matchesCondition(row.values[column.name], condition)
  }))
}

function aggregateValues(values, operation) {
  const numeric = values.map(numericValue).filter((value) => value !== null)
  switch (operation) {
    case 'sum': return numeric.reduce((sum, value) => sum + value, 0)
    case 'avg':
    case 'average': return numeric.length ? numeric.reduce((sum, value) => sum + value, 0) / numeric.length : null
    case 'min': return numeric.length ? Math.min(...numeric) : null
    case 'max': return numeric.length ? Math.max(...numeric) : null
    case 'count': return values.filter((value) => String(value ?? '').trim() !== '').length
    case 'count_distinct': return new Set(values.map((value) => normalizeText(value)).filter(Boolean)).size
    default: return numeric.length ? numeric.reduce((sum, value) => sum + value, 0) : null
  }
}

export function executePlan(plan, workbook) {
  const operation = String(plan.operation || plan.type || 'search').toLowerCase()
  if (plan.dateMatched === false) {
    return {
      operation,
      records: [],
      rowCount: 0,
      sources: [],
      verified: true
    }
  }
  const selectedSheets = resolveSheetNames(plan.sheets, workbook)
  const allRecords = []

  for (const sheet of selectedSheets) {
    const requestedTables = (plan.tableSections || []).filter((table) =>
      normalizeText(table.sheet) === normalizeText(sheet.name)
    )
    if (plan.sectionRequested && !requestedTables.length) continue
    const sources = requestedTables.length
      ? requestedTables.flatMap((requested) => (sheet.tables || [])
          .filter((table) => table.headerRow === requested.headerRow))
      : [{ columns: sheet.columns, rows: sheet.rows }]
    for (const source of sources) {
      const selectedRows = selectRows({ ...sheet, columns: source.columns, rows: source.rows }, plan.conditions || plan.filters || [])
      for (const row of selectedRows) {
        allRecords.push({
          sheet: sheet.name,
          row: row.rowNumber,
          values: row.values,
          columns: source.columns
        })
      }
    }
  }

  const searchTerms = (plan.searchTerms || []).map(normalizeText).filter(Boolean)
  const matchedRecords = searchTerms.length
    ? allRecords.filter((record) => {
        const rowText = normalizeText(Object.values(record.values).join(' '))
        return searchTerms.every((term) => rowText.includes(term))
      })
    : allRecords

  if (operation === 'search' || operation === 'rows' || operation === 'find') {
    const columns = plan.columns?.length ? plan.columns : null
    const records = matchedRecords.slice(0, Math.min(plan.limit || 100, 500)).map((record) => {
      if (!columns) return { sheet: record.sheet, row: record.row, ...record.values }
      const selected = { sheet: record.sheet, row: record.row }
      for (const requested of columns) {
        const sheet = selectedSheets.find((item) => item.name === record.sheet)
        const column = resolveColumnNames([requested], sheet)[0]
        if (column) selected[column.name] = record.values[column.name]
      }
      return selected
    })
    return { operation, records, rowCount: matchedRecords.length, sources: sourceSummary(matchedRecords) }
  }

  if (operation === 'aggregate' || operation === 'statistics' || operation === 'compare' || operation === 'trend') {
    const output = []
    for (const sheet of selectedSheets) {
      const recordsForSheet = matchedRecords.filter((record) => normalizeText(record.sheet) === normalizeText(sheet.name))
      const rows = recordsForSheet.map((record) => ({ rowNumber: record.row, values: record.values }))
      const analysisColumns = recordsForSheet[0]?.columns || sheet.columns
      if (plan.groupBy) {
        const analysisSheet = { ...sheet, columns: analysisColumns }
        const groupColumn = resolveColumnNames([plan.groupBy], analysisSheet)[0]
        if (!groupColumn) continue
        const groups = new Map()
        for (const row of rows) {
          const rawGroup = row.values[groupColumn.name]
          const groupDate = groupColumn.type === 'date' ? toExcelDate(rawGroup) : null
          let key = String(rawGroup ?? '(blank)').trim() || '(blank)'
          if (groupDate && plan.groupByGranularity === 'month') {
            key = `${groupDate.getFullYear()}-${String(groupDate.getMonth() + 1).padStart(2, '0')}`
          } else if (groupDate && plan.groupByGranularity === 'year') {
            key = String(groupDate.getFullYear())
          } else if (groupDate && plan.groupByGranularity === 'day') {
            key = groupDate.toISOString().slice(0, 10)
          }
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key).push(row)
        }
        for (const [key, groupRows] of groups) {
          const metrics = {}
          for (const metric of plan.metrics || []) {
            const column = resolveColumnNames([metric.column], analysisSheet)[0]
            if (!column) continue
            const values = groupRows.map((row) => row.values[column.name])
            const calculated = aggregateValues(values, metric.operation)
            metrics[`${metric.operation}_${column.name}`] = calculated
          }
          output.push({ sheet: sheet.name, [plan.groupBy]: key, ...metrics })
        }
      } else {
        const metrics = {}
        for (const metric of plan.metrics || []) {
          const column = resolveColumnNames([metric.column], { ...sheet, columns: analysisColumns })[0]
          if (!column) continue
          const values = rows.map((row) => row.values[column.name])
          metrics[`${metric.operation}_${column.name}`] = aggregateValues(values, metric.operation)
        }
        output.push({ sheet: sheet.name, rowCount: rows.length, ...metrics })
      }
    }
    return {
      operation,
      records: output,
      rowCount: matchedRecords.length,
      sources: sourceSummary(matchedRecords),
      verified: verifyResult(output)
    }
  }

  return {
    operation,
    records: allRecords.slice(0, 100).map((record) => ({ sheet: record.sheet, row: record.row, ...record.values })),
    rowCount: allRecords.length,
    sources: sourceSummary(allRecords)
  }
}

function verifyResult(records) {
  return Array.isArray(records) && records.every((record) => Object.values(record).every((value) =>
    value === null || value === undefined || typeof value !== 'number' || Number.isFinite(value)
  ))
}

function sourceSummary(records) {
  const map = new Map()
  for (const record of records) {
    const key = `${record.sheet}:${record.row}`
    if (!map.has(key)) map.set(key, { sheet: record.sheet, row: record.row })
  }
  return [...map.values()].slice(0, 100)
}
