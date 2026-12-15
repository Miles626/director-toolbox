export function selectionReceiptMatches(expected, receipt) {
  return receipt?.ready === true && receipt.label === expected.label &&
    ['startTime','endTime'].every(key => typeof receipt[key] === 'number' && Number.isFinite(receipt[key]) && Math.abs(receipt[key] - expected[key]) < 1e-6);
}
