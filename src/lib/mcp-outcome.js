/**
 * Post-dispatch MCP outcome classes (2026-12-13). Pure, no I/O.
 */
// result_empty = the tool answered without error but every top-level list in its answer is empty
// (or it answered nothing). Anything else that is not an error counts as result_nonempty.
export function classifyToolResult(result) {
  if (result == null) return 'result_empty'
  if (result?.error) return 'tool_error'
  if (typeof result !== 'object') return 'result_nonempty'
  const arrays = Object.values(result).filter(Array.isArray)
  if (arrays.length > 0 && arrays.every((a) => a.length === 0)) return 'result_empty'
  return 'result_nonempty'
}
