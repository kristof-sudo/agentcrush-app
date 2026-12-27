/**
 * One line for the site's journal: what the payment service reported for a paid answer.
 * Keeps the transaction of each paid answer, so every sale can be checked on the chain.
 */
export function receiptLine(pathname, res) {
  let receipt = null
  try {
    receipt = JSON.parse(Buffer.from(res.headers.get('payment-response') || '', 'base64').toString('utf8'))
  } catch { /* logged as missing below */ }
  const text = (v) => (typeof v === 'string' && v ? v.slice(0, 120) : null)
  return `[x402] paid ${JSON.stringify({
    path: pathname,
    success: receipt?.success ?? null,
    transaction: text(receipt?.transaction),
    payer: text(receipt?.payer),
    network: text(receipt?.network),
  })}`
}
