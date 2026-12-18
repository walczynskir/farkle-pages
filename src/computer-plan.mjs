import { allSlots, bustDeduction, FINISH_BANK_MINIMUM, highestRivalScore, minimumToBank, TARGET } from './engine.mjs'
import { DICE_COUNT, POINT_UNIT, scoringBonuses, scoringSelections } from './scoring.mjs'

const factorial = [1, 1, 2, 6, 24, 120, 720]
let cachedDistributions
let lastPlan

function rollDistribution(count, rules) {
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
    for (const selection of scoringSelections(dice, slots, rules)) {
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

function allRollDistributions(rules) {
  const key = scoringBonuses(rules).join('|')
  if (key !== cachedDistributions?.key) {
    cachedDistributions = { key, rolls: allSlots.map(index => rollDistribution(index + 1, rules)) }
  }
  return cachedDistributions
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

function buildPlan(distribution, minimum, start, goal, tie, maxDeduction, finishGapStart) {
  const final = tie !== null
  const values = allSlots.map(() => new Float64Array(goal - start))
  const rolls = allSlots.map(() => new Float64Array(goal - start))
  const bankValue = pool => {
    if (pool < minimum || (pool >= finishGapStart && pool < FINISH_BANK_MINIMUM / POINT_UNIT)) return 0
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
  const finish = Math.ceil((TARGET - ownScore) / POINT_UNIT)
  const finishFloor = minimumToBank(game, TARGET - ownScore) / POINT_UNIT
  const finishGapStart = finish > 0 && finish < finishFloor ? finish : Infinity
  const tie = game.finalBy === null ? null : (highestRivalScore(game) - ownScore) / POINT_UNIT
  const goal = tie === null
    ? Math.max(finishFloor, finish)
    : Math.max(finishFloor, Math.floor(tie) + 1)
  // A player can keep accumulating above the target. For a very large lead, plan
  // towards an intermediate milestone and recalculate as the pool approaches it.
  const pool = game.turn.pool / POINT_UNIT
  const cap = Math.min(goal, pool + TARGET / POINT_UNIT)
  const start = cap > TARGET / POINT_UNIT ? Math.min(pool, cap) : 0
  const maxDeduction = tie === null ? bustDeduction(game, ownScore) / POINT_UNIT : 0
  const distribution = allRollDistributions(game)
  const key = [distribution.key, minimum, start, cap, tie, maxDeduction, finishGapStart].join('|')
  if (key !== lastPlan?.key) {
    lastPlan = { key, plan: buildPlan(distribution.rolls, minimum, start, cap, tie, maxDeduction, finishGapStart) }
  }
  return lastPlan.plan
}

function lastTurnValueByLead(distribution, maxLead = TARGET / POINT_UNIT, tieValue = .5) {
  const values = allSlots.map(() => new Float64Array(maxLead + 1))
  // The opponent is behind. Reaching a tie also satisfies the banking minimum:
  // an opponent with no banked points is at least TARGET points behind.
  for (let lead = 0; lead <= maxLead; lead++) {
    for (const [index, outcomes] of distribution.entries()) {
      const reroll = expectedRollValue(outcomes, index + 1, (points, remaining) =>
        points > lead ? 1 : values[remaining - 1][lead - points])
      values[index][lead] = Math.max(lead === 0 ? tieValue : 0, reroll)
    }
  }
  return values[DICE_COUNT - 1]
}

export function finalRoundValues(game, pool, count) {
  const total = (game.scores[game.player] + pool) / POINT_UNIT
  const rivals = game.scores.filter((_, index) => index !== game.player).map(score => score / POINT_UNIT)
  const distribution = allRollDistributions(game)
  const reply = distribution.reply ??= lastTurnValueByLead(distribution.rolls)
  // Use the opponent's odds at TARGET as an upper bound for larger leads.
  // Combine the individual estimates to account for every opponent's reply.
  const value = score => rivals.reduce((chance, rival) => {
    const lead = score - rival
    const finishFloor = FINISH_BANK_MINIMUM / POINT_UNIT
    // At a smaller lead, a legal finish needs 500 points and always beats the leader.
    const rivalValue = game.finishMinimum === true && lead < finishFloor
      ? (distribution.closeReply ??= lastTurnValueByLead(distribution.rolls, finishFloor - 1, 0).at(-1))
      : reply[Math.min(lead, reply.length - 1)]
    return chance * (1 - rivalValue)
  }, 1)
  const bank = value(total)
  // Compare banking now with rolling once more and banking any scoring result.
  // Count a bust as a loss to require a clear benefit before taking that risk.
  const outcomes = distribution.rolls[count - 1]
  const reroll = expectedRollValue(outcomes, count, points => value(total + points))
  return { bank, reroll }
}
