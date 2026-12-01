/** Pure calculations the order and stock chains compare against what the admin shows. */

/** What the rate card says the order is worth: the sum of quantity times price per material. */
export function orderValueFromRatecard(order, prices) {
  if (!order?.materials?.length) throw new Error('The order has no materials, so there is nothing to price')
  let total = 0
  for (const m of order.materials) {
    if (!(m.material in prices)) throw new Error(`"${m.material}" is not on the rate card (visible items only), so its price is unknown`)
    total += m.qty * prices[m.material]
  }
  return Math.round(total * 100) / 100
}

/** Sum of the category values in a warehouse stock summary (the page also shows a total to compare with). */
export function stockSum(stock) {
  return Object.values(stock.categories).reduce((sum, c) => sum + c.value, 0)
}
