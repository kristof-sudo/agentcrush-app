/** A real calendar day written as YYYY-MM-DD. The placeholder itself and 2026-13-45 are not days, and the database refuses them. */
export function isDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text || '') || text.startsWith('0000')) return false
  const day = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text)
}
