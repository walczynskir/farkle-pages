import { bank, bustDeduction, canBank, DEFAULT_DIFFICULTY, highestRivalScore, HUMAN, minimumToBank, roll, setAside, TARGET } from './engine.mjs'
import { finalRoundValues, hardPlan } from './computer-plan.mjs'
import { bestSelection, scoringSelections } from './scoring.mjs'

const bankAt = [0, 200, 300, 450, 550, 650, 850]

function canTriggerFinalRound(game, pool) {
  return game.finalBy === null && pool >= minimumToBank(game, pool) && game.scores[game.player] + pool >= TARGET
}

function hardSelection(game) {
  const { turn } = game
  const selections = [...scoringSelections(turn.dice, turn.slots, game)]
  const finishing = selections.filter(({ points }) => canTriggerFinalRound(game, turn.pool + points))
  const plan = finishing.length ? null : hardPlan(game)
  let best
  let bestValue = -1
  for (const selection of finishing.length ? finishing : selections) {
    const { points, remaining } = selection
    let value
    if (plan) value = plan.selectionValue(turn.pool, points, remaining)
    else {
      const { bank, reroll } = finalRoundValues(game, turn.pool + points, remaining)
      value = Math.max(bank, reroll)
    }
    if (value > bestValue || (value === bestValue && (
      points > best.points || (points === best.points && remaining > best.remaining)
    ))) {
      best = selection
      bestValue = value
    }
  }
  return best
}

function shouldBank(game, difficulty) {
  const { turn, scores, player, finalBy } = game
  const count = turn.slots.length
  if (difficulty === 'hard') {
    if (!canTriggerFinalRound(game, turn.pool)) return hardPlan(game).shouldBank(turn.pool, count)
    const { bank, reroll } = finalRoundValues(game, turn.pool, count)
    return bank >= reroll
  }

  const total = scores[player] + turn.pool
  if (finalBy === null) {
    return difficulty === 'easy' || total >= TARGET || turn.pool + bustDeduction(game, turn.pool) >= bankAt[count]
  }
  const rival = highestRivalScore(game)
  return total > rival || (total === rival && (difficulty === 'easy' || count <= 2))
}

export function computerStep(game, rollDie) {
  if (!game.turn || game.player === HUMAN) throw new Error('It is not a computer turn')
  const { turn, difficulty = DEFAULT_DIFFICULTY } = game
  if (turn.needsSelection) {
    const selection = difficulty === 'hard' ? hardSelection(game) : bestSelection(turn.dice, turn.slots, game)
    return setAside(game, selection.indices)
  }
  return canBank(game) && shouldBank(game, difficulty) ? bank(game) : roll(game, rollDie)
}
