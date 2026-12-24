import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { profileWorkbook, executePlan } from '../shared/workbookEngine.js'

function workbookFromRows(sheetRows) {
  const workbook = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheetRows)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name)
  }
  return workbook
}

test('profile discovers headers and column types', () => {
  const workbook = workbookFromRows({
    Sales: [
      ['Report title'],
      ['Date', 'Region', 'Revenue'],
      ['2025-01-01', 'North', 100],
      ['2025-02-01', 'North', 150],
      ['2025-02-01', 'South', 250]
    ]
  })
  const profile = profileWorkbook(workbook)
  assert.equal(profile[0].name, 'Sales')
  assert.equal(profile[0].columns.length, 3)
  assert.equal(profile[0].rowCount, 3)
  assert.equal(profile[0].columns.find((column) => column.name === 'Revenue').type, 'number')
})

test('executePlan aggregates and groups generically', () => {
  const workbook = workbookFromRows({
    Sales: [
      ['Date', 'Region', 'Revenue'],
      ['2025-01-01', 'North', 100],
      ['2025-02-01', 'North', 150],
      ['2025-02-01', 'South', 250]
    ]
  })
  const profile = profileWorkbook(workbook)
  const result = executePlan({
    operation: 'aggregate',
    sheets: ['Sales'],
    conditions: [],
    groupBy: 'Region',
    metrics: [{ column: 'Revenue', operation: 'sum' }]
  }, profile)
  assert.equal(result.records.find((record) => record.Region === 'North').sum_Revenue, 250)
  assert.equal(result.records.find((record) => record.Region === 'South').sum_Revenue, 250)
  assert.equal(result.verified, true)
})

test('executePlan filters across sheets without fixed domains', () => {
  const workbook = workbookFromRows({
    Alpha: [['Item', 'Status', 'Amount'], ['A', 'Open', 10]],
    Beta: [['Name', 'State', 'Value'], ['B', 'Closed', 20]]
  })
  const profile = profileWorkbook(workbook)
  const result = executePlan({
    operation: 'search',
    sheets: [],
    conditions: [{ column: 'Status', operator: 'equals', value: 'Open' }],
    limit: 100
  }, profile)
  assert.equal(result.records.length, 1)
  assert.equal(result.records[0].sheet, 'Alpha')
})
