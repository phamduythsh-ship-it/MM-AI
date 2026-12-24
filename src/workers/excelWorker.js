import { readWorkbookFromBuffer, executePlan, workbookMetadata } from '../../shared/workbookEngine'

self.onmessage = (event) => {
  const { id, type, payload } = event.data
  try {
    if (type === 'read') {
      const workbook = readWorkbookFromBuffer(payload.buffer)
      self.postMessage({
        id,
        type: 'read-result',
        payload: { workbook, metadata: workbookMetadata(workbook) }
      })
    } else if (type === 'execute') {
      const result = executePlan(payload.plan, payload.workbook)
      self.postMessage({ id, type: 'execute-result', payload: { result } })
    } else {
      throw new Error(`Unknown worker operation: ${type}`)
    }
  } catch (error) {
    self.postMessage({ id, type: 'error', payload: { message: error.message || String(error) } })
  }
}
