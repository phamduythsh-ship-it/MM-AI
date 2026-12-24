export const PLAN_PROMPT = `You are an Excel analysis planning model. Return only valid JSON.
Given workbook metadata and a user question, identify:
- operation: "search" | "aggregate" | "statistics" | "compare" | "trend"
- sheets: exact or closest sheet names, or [] for all sheets
- columns: exact or likely column names, or []
- groupBy: exact column name or null
- conditions: array of {column, operator, value}
Operators: equals, not_equals, contains, starts_with, gt, gte, lt, lte, before, after, date_equals, between, is_empty, is_not_empty
- metrics: array of {column, operation}
Metric operations: sum, avg, min, max, count, count_distinct
- limit: result limit
- explanation: short plan in Vietnamese
Do not calculate values. Do not invent sheet or column names. If the workbook has no relevant structure, return operation "search", sheets [], columns [], conditions [], metrics [], limit 100.`

export function parseJsonObject(text) {
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}
