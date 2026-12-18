import {
  DEFAULT_STRAIGHT_POINTS, DEFAULT_THREE_PAIRS_POINTS, DICE_COUNT, isBonusPoints, scoreDice, scoringSelections,
} from './scoring.mjs'

export { DICE_COUNT }
export const TARGET = 10000
export const FINISH_BANK_MINIMUM = 500
export const BUST_PENALTY_FLOOR = 1000
export const HUMAN = 0
export const COMPUTER = 1
export const MAX_OPPONENTS = 3
export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard'])
export const DEFAULT_DIFFICULTY = 'medium'
export const allSlots = Object.freeze(Array.from({ length: DICE_COUNT }, (_, index) => index))

function newTurn() {
  return { dice: Array(DICE_COUNT).fill(null), slots: allSlots, pool: 0, rolls: 0, needsSelection: false }
}

export function isOpponentCount(count) {
  return Number.isInteger(count) && count >= 1 && count <= MAX_OPPONENTS
}

export function createGame({ bonusStraight = false, bonusThreePairs = false,
  straightPoints = DEFAULT_STRAIGHT_POINTS, threePairsPoints = DEFAULT_THREE_PAIRS_POINTS,
  bustPenalty = false, finishMinimum = false, difficulty = DEFAULT_DIFFICULTY, opponents = 1 } = {}) {
  if (!DIFFICULTIES.includes(difficulty)) throw new RangeError('Unknown computer difficulty')
  if (!isOpponentCount(opponents)) throw new RangeError('Choose one to three computer opponents')
  if (!isBonusPoints(straightPoints) || !isBonusPoints(threePairsPoints)) throw new RangeError('Invalid bonus points')
  return {
    bonusStraight: bonusStraight === true,
    bonusThreePairs: bonusThreePairs === true,
    straightPoints,
    threePairsPoints,
    bustPenalty: bustPenalty === true,
    finishMinimum: finishMinimum === true,
    difficulty,
    scores: Array(opponents + 1).fill(0),
    player: HUMAN,
    finalBy: null,
    turn: newTurn(),
    lastTurn: null,
  }
}

export function minimumToBank(game, pool = 0) {
  const score = game.scores[game.player]
  const minimum = score > 0 || game.hasBanked?.[game.player] ? 50 : 500
  return game.finishMinimum === true && score < TARGET && score + pool >= TARGET
    ? Math.max(minimum, FINISH_BANK_MINIMUM)
    : minimum
}

export function bustDeduction(game, pool) {
  const pointsAboveFloor = Math.max(0, game.scores[game.player] - BUST_PENALTY_FLOOR)
  return game.bustPenalty === true ? Math.min(pointsAboveFloor, pool) : 0
}

export function highestRivalScore({ scores, player }) {
  return Math.max(...scores.filter((_, index) => index !== player))
}

export function scoreSelection(game, indices) {
  if (!game.turn?.needsSelection || !Array.isArray(indices)
      || new Set(indices).size !== indices.length
      || indices.some(index => !game.turn.slots.includes(index))) return null
  return scoreDice(indices.map(index => game.turn.dice[index]), game)
}

export function setAside(game, indices) {
  const points = scoreSelection(game, indices)
  if (points === null) throw new Error('Select a complete scoring combination')
  const { turn } = game
  const remaining = turn.slots.filter(index => !indices.includes(index))
  return {
    ...game,
    turn: {
      ...turn,
      slots: remaining.length ? remaining : allSlots,
      pool: turn.pool + points,
      needsSelection: false,
    },
  }
}

function endTurn(game, reason) {
  const { player, turn } = game
  const banked = reason === 'bank'
  const points = banked ? turn.pool : 0 - bustDeduction(game, turn.pool)
  const hasBanked = game.scores.map((score, index) =>
    score > 0 || game.hasBanked?.[index] === true || (banked && index === player))
  const scores = game.scores.map((score, index) => index === player ? score + points : score)
  const finalBy = game.finalBy ?? (scores[player] >= TARGET ? player : null)
  const nextPlayer = (player + 1) % scores.length
  return {
    ...game,
    scores,
    hasBanked,
    player: nextPlayer,
    finalBy,
    turn: nextPlayer === finalBy ? null : newTurn(),
    lastTurn: { player, reason, points, lost: banked ? 0 : turn.pool, dice: turn.dice, slots: turn.slots },
  }
}

function randomDie() {
  return 1 + Math.floor(Math.random() * DICE_COUNT)
}

export function roll(game, rollDie = randomDie) {
  const { turn } = game
  if (!turn || turn.needsSelection) throw new Error('Resolve the previous roll before rolling')
  const dice = [...turn.dice]
  for (const slot of turn.slots) {
    const value = rollDie()
    if (!Number.isInteger(value) || value < 1 || value > DICE_COUNT) {
      throw new RangeError('Die must show an integer from 1 to 6')
    }
    dice[slot] = value
  }
  const next = { ...game, turn: { ...turn, dice, rolls: turn.rolls + 1, needsSelection: true } }
  return scoringSelections(dice, turn.slots, game).next().done ? endTurn(next, 'bust') : next
}

export function canBank(game) {
  const { turn } = game
  return Boolean(turn && !turn.needsSelection && turn.pool >= minimumToBank(game, turn.pool))
}

export function bank(game) {
  if (!canBank(game)) throw new Error('Set aside dice and meet the minimum to bank')
  return endTurn(game, 'bank')
}

export function winningPlayers({ turn, scores }) {
  if (turn) return []
  const highest = Math.max(...scores)
  return scores.flatMap((score, player) => score === highest ? [player] : [])
}

export function outcome(game) {
  if (game.turn) return null
  const winners = winningPlayers(game)
  if (!winners.includes(HUMAN)) return 'losses'
  return winners.length === 1 ? 'wins' : 'ties'
}
