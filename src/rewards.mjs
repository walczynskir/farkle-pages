import { HUMAN, MAX_OPPONENTS } from './engine.mjs'

export const rewardGoals = Object.freeze({
  garden: 1,
  tropics: 3,
  beach: 1,
  'orange-grove': 5,
  copper: 1,
  'starry-sky': 10,
})
export const rewardIds = Object.freeze(Object.keys(rewardGoals))
export const HIGH_TURN_SCORE = 2000

export function isRewardList(ids) {
  return Array.isArray(ids) && ids.every(id => rewardIds.includes(id))
}

export function earnedRewards(records, saved, finishedRound, result) {
  const earned = new Set(Array.isArray(saved) ? saved : [])
  const wins = Object.values(records).filter(value => value === 'wins').length
  for (const id of ['garden', 'tropics', 'orange-grove', 'starry-sky']) {
    if (wins >= rewardGoals[id]) earned.add(id)
  }
  if (finishedRound && !finishedRound.match.turn) {
    if (finishedRound.scoreTurns?.some(({ player, points }) => player === HUMAN && points >= HIGH_TURN_SCORE)) {
      earned.add('beach')
    }
    if (result === 'wins' && finishedRound.match.scores.length === MAX_OPPONENTS + 1) earned.add('copper')
  }
  return rewardIds.filter(id => earned.has(id))
}
