import { allSlots, bustDeduction, highestRivalScore, minimumToBank, TARGET } from './engine.mjs'
import { DICE_COUNT, scoringSelections } from './scoring.mjs'

// Every scoring combination is worth a multiple of 50 points.
const POINT_UNIT = 50
const factorial = [1, 1, 2, 6, 24, 120, 720]
const distributions = new Map()
const opponentValues = new Map()
let lastPlan

function rollDistribution(count, bonusStraight) {
  const slots = allSlots.slice(0, count)
  const dice = []
  const grouped = new Map()

  function addRoll(firstValue) {
    if (dice.length < count) {
      for (let value = firstValue; value <= DICE_COUNT; value++) {
        dice.push(value)
        addRoll(value)
        dice.pop()
      }
      return
    }

    const pointsByRemaining = Array.from({ length: DICE_COUNT + 1 }, () => new Set())
    for (const selection of scoringSelections(dice, slots, { bonusStraight })) {
      const { remaining } = selection
      pointsByRemaining[remaining].add(selection.points / POINT_UNIT)
    }
    const options = pointsByRemaining.flatMap((points, remaining) =>
      [...points].sort((a, b) => a - b).map(score => ({ points: score, remaining })))
    if (!options.length) return

    const faces = Array(DICE_COUNT + 1).fill(0)
    for (const value of dice) faces[value]++
    const permutations = factorial[count] / faces.reduce((product, times) => product * factorial[times], 1)
    const signature = options.map(({ remaining, points }) => remaining + ':' + points).join(',')
    const group = grouped.get(signature)
    if (group) group.weight += permutations
    else grouped.set(signature, { weight: permutations, options })
  }

  addRoll(1)
  const scoring = [...grouped.values()]
  return { scoring, busts: DICE_COUNT ** count - scoring.reduce((sum, roll) => sum + roll.weight, 0) }
}

function allRollDistributions(bonusStraight) {
  if (!distributions.has(bonusStraight)) {
    distributions.set(bonusStraight, allSlots.map(index => rollDistribution(index + 1, bonusStraight)))
  }
  return distributions.get(bonusStraight)
}

function expectedRollValue({ scoring, busts }, count, selectionValue, bustValue = 0) {
  let weighted = busts * bustValue
  for (const { weight, options } of scoring) {
    let best = 0
    for (const { points, remaining } of options) {
      best = Math.max(best, selectionValue(points, remaining))
    }
    weighted += weight * best
  }
  return weighted / DICE_COUNT ** count
}

function buildPlan(bonusStraight, minimum, start, goal, tie, maxDeduction) {
  const final = tie !== null
  const distribution = allRollDistributions(bonusStraight)
  const values = allSlots.map(() => new Float64Array(goal - start))
  const rolls = allSlots.map(() => new Float64Array(goal - start))
  const bankValue = pool => {
    if (pool < minimum) return 0
    if (!final) return pool
    if (pool === tie) return .5
    return pool > tie ? 1 : 0
  }
  const value = (pool, count) => pool >= goal ? (final ? 1 : pool) : values[count - 1][pool - start]

  // Every scoring roll increases the pool, so higher pools can be solved first.
  for (let pool = goal - 1; pool >= start; pool--) {
    const bank = bankValue(pool)
    const bustValue = 0 - Math.min(pool, maxDeduction)
    for (const [index, outcomes] of distribution.entries()) {
      const reroll = expectedRollValue(outcomes, index + 1, (points, remaining) => value(pool + points, remaining), bustValue)
      rolls[index][pool - start] = reroll
      values[index][pool - start] = Math.max(bank, reroll)
    }
  }

  return {
    selectionValue: (pool, points, remaining) => value((pool + points) / POINT_UNIT, remaining),
    shouldBank(pool, count) {
      const units = pool / POINT_UNIT
      const bank = bankValue(units)
      return bank > 0 && (units >= goal || bank >= rolls[count - 1][units - start])
    },
  }
}

export function hardPlan(game) {
  const ownScore = game.scores[game.player]
  const minimum = minimumToBank(game) / POINT_UNIT
  const tie = game.finalBy === null ? null : (highestRivalScore(game) - ownScore) / POINT_UNIT
  const goal = tie === null
    ? Math.max(minimum, Math.ceil((TARGET - ownScore) / POINT_UNIT))
    : Math.max(minimum, Math.floor(tie) + 1)
  // A player can keep accumulating above the target. For a very large lead, plan
  // towards an intermediate milestone and recalculate as the pool approaches it.
  const pool = game.turn.pool / POINT_UNIT
  const cap = Math.min(goal, pool + TARGET / POINT_UNIT)
  const start = cap > TARGET / POINT_UNIT ? Math.min(pool, cap) : 0
  const maxDeduction = tie === null ? bustDeduction(game, ownScore) / POINT_UNIT : 0
  const key = [game.bonusStraight, minimum, start, cap, tie, maxDeduction].join('|')
  if (key !== lastPlan?.key) {
    lastPlan = { key, plan: buildPlan(game.bonusStraight, minimum, start, cap, tie, maxDeduction) }
  }
  return lastPlan.plan
}

function lastTurnValueByLead(bonusStraight) {
  if (opponentValues.has(bonusStraight)) return opponentValues.get(bonusStraight)

  const maxLead = TARGET / POINT_UNIT
  const distribution = allRollDistributions(bonusStraight)
  const values = allSlots.map(() => new Float64Array(maxLead + 1))
  // The opponent is behind. Reaching a tie also satisfies the banking minimum:
  // an opponent with no banked points is at least TARGET points behind.
  for (let lead = 0; lead <= maxLead; lead++) {
    for (const [index, outcomes] of distribution.entries()) {
      const reroll = expectedRollValue(outcomes, index + 1, (points, remaining) =>
        points > lead ? 1 : values[remaining - 1][lead - points])
      values[index][lead] = Math.max(lead === 0 ? .5 : 0, reroll)
    }
  }
  const replyWithFullRack = values[DICE_COUNT - 1]
  opponentValues.set(bonusStraight, replyWithFullRack)
  return replyWithFullRack
}

export function finalRoundValues(game, pool, count) {
  const total = (game.scores[game.player] + pool) / POINT_UNIT
  const rivals = game.scores.filter((_, index) => index !== game.player).map(score => score / POINT_UNIT)
  const reply = lastTurnValueByLead(game.bonusStraight)
  // Use the opponent's odds at TARGET as an upper bound for larger leads.
  // Combine the individual estimates to account for every opponent's reply.
  const value = score => rivals.reduce((chance, rival) =>
    chance * (1 - reply[Math.min(score - rival, reply.length - 1)]), 1)
  const bank = value(total)
  // Compare banking now with rolling once more and banking any scoring result.
  // Count a bust as a loss to require a clear benefit before taking that risk.
  const outcomes = allRollDistributions(game.bonusStraight)[count - 1]
  const reroll = expectedRollValue(outcomes, count, points => value(total + points))
  return { bank, reroll }
}
