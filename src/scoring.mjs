export const DICE_COUNT = 6
const THREE_PAIRS_POINTS = 750

function countFaces(values) {
  if (!values.length || values.length > DICE_COUNT) return null
  const counts = Array(DICE_COUNT + 1).fill(0)
  for (const value of values) {
    if (!Number.isInteger(value) || value < 1 || value > DICE_COUNT) return null
    counts[value]++
  }
  return counts
}

function hasThreePairs(counts) {
  return counts.filter(count => count === 2).length === 3
}

export function scoreThreePairs(values) {
  const counts = countFaces(values)
  return counts && hasThreePairs(counts) ? THREE_PAIRS_POINTS : null
}

// A valid selection must account for every selected die exactly once.
export function scoreDice(values, { bonusStraight = false } = {}) {
  const counts = countFaces(values)
  if (!counts) return null
  if (values.length === DICE_COUNT) {
    if (bonusStraight && counts.slice(1).every(Boolean)) return 1500
    if (hasThreePairs(counts)) return THREE_PAIRS_POINTS
  }

  let points = 0
  for (const [value, count] of counts.entries()) {
    if (!count) continue
    if (count >= 3) points += (count - 2) * (value === 1 ? 1000 : value * 100)
    else if (value === 1 || value === 5) points += count * (value === 1 ? 100 : 50)
    else return null
  }
  return points
}

export function* scoringSelections(dice, slots, options) {
  for (let mask = 1; mask < 2 ** slots.length; mask++) {
    const indices = slots.filter((_, offset) => mask & (1 << offset))
    const points = scoreDice(indices.map(index => dice[index]), options)
    if (points === null) continue
    const remaining = slots.length - indices.length || DICE_COUNT
    yield { indices, points, remaining }
  }
}

export function bestSelection(dice, slots, options) {
  let best = null
  for (const selection of scoringSelections(dice, slots, options)) {
    const { points, remaining } = selection
    if (!best || points > best.points || (points === best.points && remaining > best.remaining)) {
      best = selection
    }
  }
  return best
}
