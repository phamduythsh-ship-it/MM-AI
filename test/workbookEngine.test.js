import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { profileWorkbook, executePlan } from '../shared/workbookEngine.js'
import { planLocalAnalysis, explainLocalResult } from '../src/localAssistant.js'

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

test('local parser plans a Vietnamese aggregate without a remote model', () => {
  const workbook = profileWorkbook(workbookFromRows({
    Sales: [
      ['Region', 'Revenue'],
      ['North', 100],
      ['South', 200],
      ['North', 50]
    ]
  }))
  const plan = planLocalAnalysis('Tính tổng doanh thu theo từng Region', workbook)
  assert.equal(plan.metrics[0].column, 'Revenue')
  assert.equal(plan.metrics[0].operation, 'sum')
  assert.equal(plan.groupBy, 'Region')

  const result = executePlan(plan, workbook)
  const answer = explainLocalResult('Tính tổng doanh thu theo từng Region', plan, result)
  assert.match(answer, /North: 150/)
  assert.match(answer, /South: 200/)
})

test('local parser filters by a date and a workbook category', () => {
  const workbook = profileWorkbook(workbookFromRows({
    Inspections: [
      ['Date', 'Department', 'Checked'],
      ['10/3/2025', 'Sizing', 12],
      ['10/3/2025', 'Weaving', 25],
      ['11/3/2025', 'Sizing', 7]
    ]
  }))
  const plan = planLocalAnalysis('lấy dữ liệu ngày 10/3 của Sizing', workbook)
  const result = executePlan(plan, workbook)
  assert.equal(result.rowCount, 1)
  assert.equal(result.records[0].Department, 'Sizing')
})

test('local parser reports no matches for a value absent from the workbook', () => {
  const workbook = profileWorkbook(workbookFromRows({
    Inventory: [
      ['SKU', 'Warehouse', 'Quantity'],
      ['A100', 'North', 8],
      ['B200', 'South', 4]
    ]
  }))
  const plan = planLocalAnalysis('Tìm mã ZZZ999 trong Inventory', workbook)
  const result = executePlan(plan, workbook)
  assert.equal(result.rowCount, 0)
  assert.match(explainLocalResult('Tìm mã ZZZ999 trong Inventory', plan, result), /Không tìm thấy/)
})

test('local parser groups a new English comparison request by month', () => {
  const workbook = profileWorkbook(workbookFromRows({
    RevenueData: [
      ['Date', 'Revenue'],
      ['2025-01-15', 120],
      ['2025-01-28', 80],
      ['2025-02-10', 260]
    ]
  }))
  const plan = planLocalAnalysis('Compare revenue by month', workbook)
  assert.equal(plan.groupBy, 'Date')
  assert.equal(plan.groupByGranularity, 'month')
  assert.equal(plan.metrics[0].column, 'Revenue')
  const result = executePlan(plan, workbook)
  assert.equal(result.records.length, 2)
  assert.equal(result.records.find((record) => record.Date === '2025-01').sum_Revenue, 200)
})

test('finds a titled subtable in a date-named sheet and filters its department', () => {
  const date = new Date(2026, 9, 3)
  const workbook = profileWorkbook(workbookFromRows({
    '3 Oct': [
      [date, 'REPAIR LOG', ''],
      ['DEPARTMENT', 'TOTAL', ''],
      ['SIZING', 4, ''],
      ['WEAVING', 19, ''],
      ['TOTAL', 23, ''],
      ['', '', ''],
      [date, 'REQUEST', ''],
      ['DEPARTMENT', 'TOTAL', ''],
      ['SIZING', 0, ''],
      ['TOTAL', 0, ''],
      ['', '', ''],
      [date, 'INSPECTION', ''],
      ['DEPARTMENT', 'TOTAL', ''],
      ['SIZING', 45, ''],
      ['WEAVING', 169, ''],
      ['TOTAL', 214, '']
    ]
  }))
  const plan = planLocalAnalysis('lấy dữ liệu repair log ngày 3/10 của sizing', workbook)
  assert.equal(plan.sheets[0], '3 Oct')
  assert.ok(plan.tableSections.some((section) => section.title.includes('REPAIR LOG')))
  const result = executePlan(plan, workbook)
  assert.equal(result.records.length, 1)
  assert.equal(result.records[0].DEPARTMENT, 'SIZING')
  assert.equal(result.records[0].TOTAL, 4)
})

test('returns the whole inspection table for a date and section request', () => {
  const date = new Date(2026, 9, 4)
  const workbook = profileWorkbook(workbookFromRows({
    '4 Oct': [
      [date, 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL', 'COMPLETED', 'ONGOING', 'NOT COMPLETED'],
      ['SIZING', 8, 5, 1, 2],
      ['WEAVING', 6, 4, 0, 2],
      ['', '', '', '', ''],
      ['', '', '', '', ''],
      [date, 'INSPECTION'],
      ['DEPARTMENT', 'TOTAL', 'COMPLETED', 'ONGOING', 'NOT COMPLETED'],
      ['SIZING', 10, 8, 1, 1],
      ['WEAVING', 12, 9, 2, 1]
    ]
  }))
  const plan = planLocalAnalysis('inspection ngày 4/10', workbook)
  assert.ok(plan.tableSections.length > 0)
  assert.ok(plan.tableSections.every((section) => section.title.includes('INSPECTION')))
  assert.deepEqual(plan.searchTerms, [])
  const result = executePlan(plan, workbook)
  assert.equal(result.records.length, 2)
  assert.equal(result.records[0].DEPARTMENT, 'SIZING')
  assert.equal(result.records[1].DEPARTMENT, 'WEAVING')
  assert.equal(result.records.some((record) => record.TOTAL === 'INSPECTION'), false)
})

test('prefers the exact daily sheet over a weekly sheet containing the same date', () => {
  const date = new Date(2026, 9, 4)
  const workbook = profileWorkbook(workbookFromRows({
    '4 Oct': [
      [date, 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 8],
      [date, 'INSPECTION'],
      ['DEPARTMENT', 'TOTAL', 'COMPLETED'],
      ['SIZING', 10, 8],
      ['WEAVING', 12, 9]
    ],
    '28 Sep - 4 Oct': [
      ['Date', 'Inspection Total'],
      [date, 754],
      [date, 634],
      [date, 718]
    ]
  }))
  const plan = planLocalAnalysis('inspection ngày 4/10', workbook)
  assert.deepEqual(plan.sheets, ['4 Oct'])
  assert.ok(plan.tableSections.every((section) => section.title.includes('INSPECTION')))
  const result = executePlan(plan, workbook)
  assert.equal(result.records.length, 2)
  assert.equal(result.records.every((record) => record.sheet === '4 Oct'), true)
  assert.deepEqual(result.records.map((record) => record.DEPARTMENT), ['SIZING', 'WEAVING'])
})

test('3/10 selects only 3 Oct, never 13 Oct or 23 Oct', () => {
  const workbook = profileWorkbook(workbookFromRows({
    '3 Oct': [
      ['3 Oct', 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 3]
    ],
    '13 Oct': [
      ['13 Oct', 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 13]
    ],
    '23 Oct': [
      ['23 Oct', 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 23]
    ]
  }))
  const plan = planLocalAnalysis('lấy dữ liệu repair log ngày 3/10 của sizing', workbook)
  assert.deepEqual(plan.sheets, ['3 Oct'])
  const result = executePlan(plan, workbook)
  assert.equal(result.records.length, 1)
  assert.equal(result.records[0].TOTAL, 3)
})

test('does not silently substitute another October day when requested day is missing', () => {
  const workbook = profileWorkbook(workbookFromRows({
    '13 Oct': [
      ['13 Oct', 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 13]
    ],
    '23 Oct': [
      ['23 Oct', 'REPAIR LOG'],
      ['DEPARTMENT', 'TOTAL'],
      ['SIZING', 23]
    ]
  }))
  const question = 'lấy dữ liệu repair log ngày 3/10 của sizing'
  const plan = planLocalAnalysis(question, workbook)
  assert.equal(plan.dateMatched, false)
  const result = executePlan(plan, workbook)
  assert.deepEqual(result.records, [])
  assert.deepEqual(result.sources, [])
  assert.match(explainLocalResult(question, plan, result), /không tìm thấy nguồn dữ liệu đúng ngày 3\/10/i)
})
