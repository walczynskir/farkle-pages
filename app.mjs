import { bindGamePageFullscreen } from './vendor/games-chest-ui/game-page.js?v=1.51.3-e3a428a6dd27';
import {
  bank, BUST_PENALTY_FLOOR, canBank, createGame, DEFAULT_DIFFICULTY, DICE_COUNT, DIFFICULTIES, HUMAN, isOpponentCount, MAX_OPPONENTS,
  minimumToBank, outcome, roll, scoreSelection, setAside, TARGET, winningPlayers,
} from './src/engine.mjs'
import { computerStep } from './src/computer.mjs'
import { earnedRewards, HIGH_TURN_SCORE, isRewardList, rewardGoals, rewardIds } from './src/rewards.mjs'
import {
  DEFAULT_STRAIGHT_POINTS, DEFAULT_THREE_PAIRS_POINTS, isBonusPoints, rollBonus, scoringBonuses,
} from './src/scoring.mjs'
import { dieFace, mountDiceView } from './vendor/games-chest-ui/dice-view.mjs?v=1.51.3-e3a428a6dd27'
import { getInitialDiceLayout, placeDie, scatterDice } from './vendor/games-chest-ui/dice-motion.mjs?v=1.51.3-e3a428a6dd27'
import { mountDiceRenderer } from './vendor/games-chest-ui/die-renderer.mjs?v=1.51.3-e3a428a6dd27'
import { mountGameHeader } from './vendor/games-chest-ui/game-header.js?v=1.51.3-e3a428a6dd27'
import { withPlayerTurnIndicator } from './vendor/games-chest-ui/player-avatar.js?v=1.51.3-e3a428a6dd27'
import { mountHistoryPanel } from './vendor/games-chest-ui/history-panel.js?v=1.51.3-e3a428a6dd27'
import { mountScorecard } from './vendor/games-chest-ui/scorecard.js?v=1.51.3-e3a428a6dd27'
import { avatarEditingText, createAvatarEditor } from './vendor/games-chest-ui/shared-player-editor.js?v=1.51.3-e3a428a6dd27'
import { bindSettingsInfo, mountSettingsDialog } from './vendor/games-chest-ui/shared-settings.js?v=1.51.3-e3a428a6dd27'
import { createUndoHistory, renderUndoButtons, undoRedoText } from './vendor/games-chest-ui/shared-undo-redo.js?v=1.51.3-e3a428a6dd27'
import { languages, translate } from './strings.mjs?v=1.2.1'

const $ = id => document.getElementById(id)
const root = document.documentElement
const key = 'games-chest.farkle.v1'
const welcomeKey = 'games-chest-farkle-hide-welcome'
const { catalogue } = GamesChestThemeGallery
const themeIds = [...catalogue.selectableIds, ...catalogue.scenicIds]
const initialLayout = getInitialDiceLayout(DICE_COUNT)
const PLAYER_NAME_LIMIT = 16
const THREE_PAIRS_POINT_OPTIONS = [DEFAULT_THREE_PAIRS_POINTS, 1500]
const defaults = {
  language: 'pl', theme: 'classic', large: false, contrast: false, undo: false,
  bonusStraight: true, straightPoints: DEFAULT_STRAIGHT_POINTS,
  bonusThreePairs: true, threePairsPoints: DEFAULT_THREE_PAIRS_POINTS,
  bustPenalty: false, finishMinimum: true, opponents: 1, difficulty: DEFAULT_DIFFICULTY,
  scoreTotalOnTop: true, avatarsLocked: false, names: [],
}
const resultKeys = ['wins', 'losses', 'ties']
const isBoolean = value => typeof value === 'boolean'
const isDifficulty = value => DIFFICULTIES.includes(value)
const areNames = value => Array.isArray(value) && value.length <= MAX_OPPONENTS + 1
  && value.every(name => typeof name === 'string' && name.length <= PLAYER_NAME_LIMIT)
const idPattern = /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i
const bonusValidators = { bonusStraight: isBoolean, straightPoints: isBonusPoints, bonusThreePairs: isBoolean, threePairsPoints: isBonusPoints }
const backupSchema = {
  game: 'farkle',
  languages,
  options: {
    undo: isBoolean, bustPenalty: isBoolean, finishMinimum: isBoolean, hideWelcome: isBoolean, ...bonusValidators,
    opponents: isOpponentCount, difficulty: isDifficulty, scoreTotalOnTop: isBoolean,
    avatarsLocked: isBoolean, names: areNames,
  },
  validProgress: value => Boolean(value?.results && !Array.isArray(value.results)
    && typeof value.results === 'object' && Object.keys(value).every(key => ['results', 'unlockedThemes'].includes(key))
    && (!Object.hasOwn(value, 'unlockedThemes') || isRewardList(value.unlockedThemes))
    && Object.entries(value.results).every(([id, result]) => idPattern.test(id) && resultKeys.includes(result))),
}

function read(storageKey) {
  try { return JSON.parse(localStorage.getItem(storageKey)) } catch { return null }
}

function createMatchId() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)),
    word => word.toString(16).padStart(8, '0')).join('')
}

function restoreRound(snapshot, legacyThreePairs = true) {
  if (Object.hasOwn(snapshot.match, 'bonusThreePairs')) return snapshot
  return { ...snapshot, match: { ...snapshot.match, bonusThreePairs: legacyThreePairs,
    straightPoints: DEFAULT_STRAIGHT_POINTS, threePairsPoints: DEFAULT_THREE_PAIRS_POINTS } }
}

function newGameBonusPoints({ threePairsPoints }) {
  return {
    straightPoints: DEFAULT_STRAIGHT_POINTS,
    threePairsPoints: THREE_PAIRS_POINT_OPTIONS.includes(threePairsPoints) ? threePairsPoints : DEFAULT_THREE_PAIRS_POINTS,
  }
}

const saved = read(key)
let preferences = { ...defaults, ...saved?.preferences, ...newGameBonusPoints(saved?.preferences ?? {}) }
let records = saved?.records ?? {}
let unlockedThemes = earnedRewards(records, saved?.unlockedThemes)
for (const [name, valid] of Object.entries(bonusValidators)) {
  if (!valid(preferences[name])) preferences[name] = defaults[name]
}
if (!languages.includes(preferences.language)) preferences.language = 'pl'
if (!canSelectTheme(preferences.theme)) preferences.theme = 'classic'
if (!isOpponentCount(preferences.opponents)) preferences.opponents = defaults.opponents
if (!isDifficulty(preferences.difficulty)) preferences.difficulty = defaults.difficulty
if (!isBoolean(preferences.bustPenalty)) preferences.bustPenalty = defaults.bustPenalty
if (!isBoolean(preferences.finishMinimum)) preferences.finishMinimum = defaults.finishMinimum
if (!isBoolean(preferences.scoreTotalOnTop)) preferences.scoreTotalOnTop = defaults.scoreTotalOnTop
if (!isBoolean(preferences.avatarsLocked)) preferences.avatarsLocked = defaults.avatarsLocked
if (!areNames(preferences.names)) preferences.names = defaults.names
const savedScores = saved?.round?.match?.scores
const savedRound = Array.isArray(savedScores) && isOpponentCount(savedScores.length - 1)
  && saved.round.layout?.length === DICE_COUNT
let started = savedRound && saved.started === true
let round = savedRound ? restoreRound(saved.round, started) : { match: createGame(preferences), layout: initialLayout, scoreTurns: [] }
if (savedRound && !started) {
  round = { ...round, match: { ...round.match, ...newGameBonusPoints(round.match) } }
}
let matchId = savedRound && idPattern.test(saved.matchId) ? saved.matchId : createMatchId()
let selection = Array.isArray(saved?.selection) && round.match.player === HUMAN && round.match.turn?.needsSelection
  ? [...new Set(saved.selection)].filter(slot => round.match.turn.slots.includes(slot)) : []
const history = createUndoHistory(savedRound ? saved.history : undefined)
const undoButtons = { undo: $('undo'), redo: $('redo') }
const newGameForm = $('new-game-form')
const playerSetup = GamesChestPlayerSetup.mount($('player-setup'), { maxPlayers: MAX_OPPONENTS + 1 })
const threePairsToggle = $('three-pairs')
const threePairsField = $('three-pairs-points')
const threePairsOptions = newGameForm.elements.threePairsPoints
const seats = [...$('scores').children]
const clockwiseSeats = {
  2: ['bottom', 'top'],
  3: ['bottom', 'left', 'right'],
  4: ['bottom', 'left', 'top', 'right'],
}
const compactLandscape = matchMedia('(orientation: landscape) and (max-height: 480px)')
const panels = mountHistoryPanel($('game-history'), { layout: $('game') })
const scorecard = mountScorecard($('card'))
let scorecardRender
let avatarRender
let flight
let computerTimer
let configuring = false
let pendingBackup
let newRewards = []

const t = (id, values) => translate(preferences.language, id, values)
const number = value => new Intl.NumberFormat(preferences.language).format(value)
const modalOpen = () => document.querySelector('dialog[open]')

function canSelectTheme(id, unlocked = unlockedThemes) {
  return themeIds.includes(id) && (!Object.hasOwn(rewardGoals, id) || unlocked.includes(id))
}

function rewardProgress(id, wins) {
  const goal = rewardGoals[id]
  if (id === 'beach') {
    return { goal, count: Number(unlockedThemes.includes(id)), description: t('rewardHighTurn', { points: number(HIGH_TURN_SCORE) }) }
  }
  if (id === 'copper') {
    return { goal, count: Number(unlockedThemes.includes(id)), description: t('rewardFullTable') }
  }
  return { goal, count: wins, description: t('wins') }
}

function galleryEntries() {
  const wins = Object.values(records).filter(value => value === 'wins').length
  return themeIds.map(id => ({
    id, label: catalogue.name(id, preferences.language), available: canSelectTheme(id),
    reward: Object.hasOwn(rewardGoals, id) ? rewardProgress(id, wins) : undefined,
  }))
}

function defaultPlayerName(player) {
  if (player === HUMAN) return t('you')
  return round.match.scores.length === 2 ? t('opponent') : t('opponentNumber', { n: number(player) })
}

const playerName = player => preferences.names[player] || defaultPlayerName(player)
const avatarLabels = new Map([
  ['Anuluj', 'cancel'], ['Zamknij', 'close'], ['Zapisz', 'saveAvatar'],
  ['Nie udało się zapisać ustawień.', 'saveError'],
])
const avatars = createAvatarEditor({
  storageKey: 'games-chest.farkle.avatars.v1',
  defaultPortraits: true,
  playerName,
  defaultName: defaultPlayerName,
  getName: index => preferences.names[index] ?? '',
  maxNameLength: PLAYER_NAME_LIMIT,
  language: () => preferences.language,
  translate: label => avatarLabels.has(label) ? t(avatarLabels.get(label)) : label,
  editing: {
    isLocked: () => preferences.avatarsLocked,
    save(index, { name, locked }) {
      const names = Array.from({ length: Math.max(index + 1, preferences.names.length) },
        (_, seat) => seat === index ? name.trim() : preferences.names[seat] ?? '')
      return savePlayerPreferences({ names, avatarsLocked: locked })
    },
  },
  onSave: () => {
    avatarRender = undefined
    refreshAppearance()
    render()
  },
  onClose: () => {
    if (preferences.avatarsLocked) GamesChestToolbar.focus($('settings-button'))
  },
})

function accessible(element, name) {
  element.setAttribute('aria-label', name)
  element.title = name
}

const diceView = mountDiceView($('dice'), {
  count: DICE_COUNT,
  heldRack: $('held-dice'),
  label: (index, slot) => [
    t('die', { n: number(index + 1) }), number(slot.value), slot.selected ? t('setAside') : '',
  ].filter(Boolean).join(' · '),
  onSelect: index => {
    const { match } = round
    if (flight || match.player !== HUMAN || !match.turn?.needsSelection || !match.turn.slots.includes(index)) return
    selection = selection.includes(index) ? selection.filter(slot => slot !== index) : [...selection, index]
    save()
    render()
  },
})

const updateHeader = mountGameHeader($('game-header'), {
  brand: $('brand'), language: $('language'), theme: $('theme'),
  contrast: $('contrast'), textSize: $('large-text').labels[0],
})

const themePreviews = new Map()
const previewValues = [1, 5, 3, 6, 2, 4]
const previewPips = Array.from({ length: DICE_COUNT + 1 }, (_, value) =>
  Array.from(dieFace(value).children, ({ style }) =>
    (Number(style.gridRowStart) - 1) * 3 + Number(style.gridColumnStart)))

function themePreview({ id }) {
  if (themePreviews.has(id)) return themePreviews.get(id)

  function part(className) {
    const element = document.createElement('span')
    element.className = className
    return element
  }

  const scene = part('farkle-theme-preview gc-theme-preview-scene')
  scene.dataset.gcPalette = id
  scene.toggleAttribute('data-scenic-preview', catalogue.scenicIds.includes(id))
  const table = part('farkle-theme-preview__table gc-theme-table')
  const felt = part('table-felt gc-theme-panel gc-theme-felt')
  felt.setAttribute('data-gc-table-felt', '')
  const rack = part('farkle-theme-preview__dice')
  const dice = initialLayout.map((pose, index) => {
    const die = part('die-button')
    const camera = part('die-camera')
    const cube = part('die-cube')
    const value = previewValues[index]
    const [side, front] = [1, 2, 3].filter(face => face !== Math.min(value, 7 - value))
    cube.dataset.value = String(value)
    cube.append(...[value, side, 7 - value, 7 - side, 7 - front, front].map(dieFace))
    camera.append(part('die-shadow'), cube)
    die.append(camera)
    placeDie(die, pose)
    return die
  })
  rack.append(...dice)
  felt.append(rack)
  table.append(felt)
  scene.append(table)
  mountDiceRenderer(rack, dice, previewPips)
  themePreviews.set(id, scene)
  return scene
}

const updateTheme = GamesChestThemeGallery.mountTrigger($('theme'), {
  dialog: $('theme-gallery'),
  open: () => GamesChestThemeGallery.open($('theme-gallery'), {
    entries: galleryEntries(),
    current: preferences.theme,
    trigger: $('theme'),
    preview: themePreview,
    choose: theme => setPreference('theme', theme),
  }),
})
const openNewGame = GamesChestNewGameDialog.mount($('new-game'), { sharedWindow: true })
const updateNewGame = GamesChestNewGame.mount($('new-game-controls'), {
  startId: 'new-start',
  optionsId: 'new-options',
  dialog: $('new-game'),
  onStart: opener => {
    if (flight) return
    if (started && round.match.turn) showNewGame(opener, false)
    else startGame()
  },
  onOptions: opener => { if (!flight) showNewGame(opener, true) },
})
const updateToolbar = GamesChestToolbar.mount($('toolbar'))

bindSettingsInfo($('new-game'))
const gameSettings = mountSettingsDialog($('settings'), {
  sharedWindow: true,
  opener: $('settings-button'),
  restoreFocus: () => GamesChestToolbar.focus($('settings-button')),
});
const paintProgressOverview = GamesChestProgressOverview.mount({
  trigger: $('my-progress'), dialog: $('progress'),
})
const renderHelp = GamesChestHelpDialog.mount($('help'), {
  opener: $('help-button'),
  restoreFocus: () => GamesChestToolbar.focus($('help-button')),
})
const backupDialog = $('backup-confirm')
const backupError = $('backup-error')
const openBackupConfirmation = GamesChestDialogWindow.mountConfirmation(backupDialog, {
  beforeConfirm: applyBackup,
})

function refreshAppearance() {
  root.lang = preferences.language
  root.dir = preferences.language === 'ar' ? 'rtl' : 'ltr'
  root.dataset.gcPalette = preferences.contrast ? 'contrast' : preferences.theme
  root.dataset.theme = root.dataset.gcPalette
  const scenic = catalogue.scenicIds.includes(root.dataset.gcPalette)
  if (scenic) root.dataset.scenicReward = root.dataset.gcPalette
  else delete root.dataset.scenicReward
  $('table').classList.toggle('gc-theme-scene-table', scenic)
  root.toggleAttribute('data-high-contrast', preferences.contrast)
  root.toggleAttribute('data-large-text', preferences.large)
  $('language').value = preferences.language
  $('large-text').checked = preferences.large
  $('contrast').setAttribute('aria-pressed', String(preferences.contrast))
  $('undo-enabled').checked = preferences.undo
  $('score-total-on-top').checked = preferences.scoreTotalOnTop
  $('avatars-locked').checked = preferences.avatarsLocked
  for (const element of document.querySelectorAll('[data-text]')) element.textContent = t(element.dataset.text)
  const floor = number(BUST_PENALTY_FLOOR)
  $('bust-penalty-detail').textContent = t('bustPenaltyDetail', { floor })
  $('help-bust-penalty').textContent = t('helpBustPenalty', {
    floor, score: number(BUST_PENALTY_FLOOR + 200), pool: number(300),
  })
  for (const label of newGameForm.querySelectorAll('[data-number]')) {
    label.textContent = number(Number(label.dataset.number))
  }
  for (const [id, label] of [['language', 'language'], ['large-text', 'large'], ['contrast', 'highContrast'],
    ['game-picker-button', 'games'], ['help-button', 'help'], ['settings-button', 'settings'],
    ['game-picker-close', 'close'], ['scorecard-close', 'close']]) accessible($(id), t(label))
  gameSettings.render(preferences.language)
  renderHelp({ heading: t('help'), closeLabel: t('close') })
  for (const button of document.querySelectorAll('.settings-close')) accessible(button, t('close'))
  for (const [action, button] of Object.entries(undoButtons)) {
    const label = undoRedoText(action, preferences.language)
    accessible(button, label)
    button.querySelector('[data-gc-toolbar-label]').textContent = label
  }
  $('undo-label').textContent = undoRedoText('undoRedo', preferences.language)
  $('undo-help').textContent = undoRedoText('helpUndo', preferences.language)
  accessible($('settings').querySelector('.setting-info'), $('undo-label').textContent)
  accessible($('score-total-info'), t('scoreTotalOnTop'))
  const lockLabel = avatarEditingText('label', preferences.language)
  $('avatars-lock-label').textContent = lockLabel
  accessible($('avatars-lock-info'), lockLabel)
  $('avatars-lock-help').textContent = avatarEditingText('detail', preferences.language)
  $('dice').setAttribute('aria-label', t('title'))
  $('scores').setAttribute('aria-label', t('scores'))
  $('toolbar').setAttribute('aria-label', t('title'))
  updateHeader?.()
  updateTheme(catalogue.name(preferences.theme, preferences.language), t('theme'))
  $('theme').querySelector('.gc-theme-swatch').dataset.gcPalette = catalogue.palette(preferences.theme)
  $('goal').textContent = t('goal', { target: number(TARGET) })
  $('straight-option-label').textContent = t('straightRule', { points: number(DEFAULT_STRAIGHT_POINTS) })
}

function serialize(nextPreferences = preferences, nextRecords = records, nextUnlocks = unlockedThemes) {
  return JSON.stringify({ preferences: nextPreferences, records: nextRecords, unlockedThemes: nextUnlocks, round, matchId, started, selection,
    history: history.save() })
}

function save(nextPreferences = preferences) {
  try {
    localStorage.setItem(key, serialize(nextPreferences))
    $('save-note').textContent = ''
    return true
  } catch {
    $('save-note').textContent = t('saveError')
    return false
  }
}

function savePlayerPreferences(changes) {
  const next = { ...preferences, ...changes }
  if (!save(next)) return false
  preferences = next
  return true
}

function setPreference(setting, value) {
  preferences = { ...preferences, [setting]: value }
  refreshAppearance()
  save()
  render()
}

function record(result) {
  if (!result || Object.hasOwn(records, matchId)) return []
  records = { ...records, [matchId]: result }
  const previous = unlockedThemes
  unlockedThemes = earnedRewards(records, unlockedThemes, round, result)
  return unlockedThemes.filter(id => !previous.includes(id))
}

function earlierTurnsUnknown({ match, scoreTurns, earlierTurnsUnknown: unknown }) {
  return unknown ?? (scoreTurns === undefined && Boolean(match.lastTurn))
}

function commitRound(next) {
  round = next
  selection = []
  const finished = outcome(round.match)
  if (finished && !Object.hasOwn(records, matchId)) {
    window.GamesChestCoins?.submit(matchId, {result:'natural',won:finished==='wins'})
  }
  newRewards = record(finished)
  save()
  render()
}

function updateRound(match, layout = round.layout, awaitingBustConfirmation = false) {
  const { lastTurn } = match
  const next = { ...round, match, layout, awaitingBustConfirmation }
  if (lastTurn && lastTurn !== round.match.lastTurn) {
    next.earlierTurnsUnknown = earlierTurnsUnknown(round)
    next.scoreTurns = [...(round.scoreTurns ?? []), { player: lastTurn.player, points: lastTurn.points }]
  }
  commitRound(next)
}

function renderScorecard() {
  const { match: { scores }, scoreTurns } = round
  const { language, scoreTotalOnTop, names } = preferences
  const unknown = earlierTurnsUnknown(round)
  if (scorecardRender?.scores === scores && scorecardRender.scoreTurns === scoreTurns
      && scorecardRender.unknown === unknown && scorecardRender.language === language
      && scorecardRender.scoreTotalOnTop === scoreTotalOnTop && scorecardRender.names === names) return
  scorecardRender = { scores, scoreTurns, unknown, language, scoreTotalOnTop, names }

  const rows = []
  for (const { player, points } of scoreTurns ?? []) {
    if (player === HUMAN || !rows.length) rows.push(Array(scores.length).fill(null))
    rows.at(-1)[player] = points
  }
  const latest = new Set()
  const categories = rows.map((row, id) => ({ row, id })).reverse().map(({ row, id }) => ({
    id,
    label: number(id + 1),
    cells: row.map((points, index) => {
      if (points === null) return { text: '—' }
      const recent = !latest.has(index)
      latest.add(index)
      const text = number(points)
      return { text, recent, accessibleLabel: recent ? t('lastRecordedScore', { score: text }) : undefined }
    }),
  }))
  panels.update('scores-panel', () => {
    scorecard.configure({
      categoryLabel: t('scorecardRound'),
      adaptiveHeaders: true,
      columns: scores.map((_, index) => ({
        label: playerName(index),
        shortLabel: index !== HUMAN && scores.length > 2 && !names[index]
          ? t('opponentShort', { n: number(index) }) : undefined,
        truncateLabel: Boolean(names[index]),
        highlight: index === HUMAN,
      })),
      categories,
      totalLabel: t('total'),
      totalPosition: scoreTotalOnTop ? 'top' : 'bottom',
    })
    $('card').querySelectorAll('tbody tr:not([data-scorecard-total])').forEach((row, i) => {
      row.dataset.gcHistoryAnchor = String(categories[i].id)
    })
    scorecard.update({ categories, totals: scores.map(number) })
    $('scorecard-earlier').hidden = !unknown
  })
}

function renderAvatars(count) {
  const { avatarsLocked, language, names } = preferences
  if (avatarRender?.count === count && avatarRender.avatarsLocked === avatarsLocked
      && avatarRender.language === language && avatarRender.names === names) return
  avatarRender = { count, avatarsLocked, language, names }
  for (const [index, seat] of seats.slice(0, count).entries()) {
    const portrait = withPlayerTurnIndicator(avatars.avatar(index), { minTouchTarget: true })
    portrait.classList.add('seat-avatar')
    seat.firstElementChild.replaceWith(portrait)
  }
}

function renderProgress() {
  const counts = { wins: 0, losses: 0, ties: 0 }
  for (const result of Object.values(records)) if (Object.hasOwn(counts, result)) counts[result]++
  for (const [result, count] of Object.entries(counts)) $(result).textContent = number(count)
  const next = rewardIds.find(id => !unlockedThemes.includes(id))
  const progress = next && rewardProgress(next, counts.wins)
  paintProgressOverview({
    language: preferences.language,
    primary: { kind: 'wins', count: counts.wins },
    rewards: {
      unlocked: unlockedThemes.length, total: rewardIds.length,
      next: progress && { name: catalogue.name(next, preferences.language), goal: progress.goal,
        count: progress.count, detail: progress.description },
    },
  })
}

function message(match, points, nextCount) {
  const { turn, player, lastTurn } = match
  if (flight) return ''
  const penalty = lastTurn?.points < 0 ? t('bustDeducted', {
    player: playerName(lastTurn.player), pool: number(lastTurn.lost), deduction: number(-lastTurn.points),
  }) : ''
  const result = outcome(match)
  if (result) {
    let resultText
    if (result === 'wins' || (match.scores.length === 2 && !preferences.names[1])) {
      resultText = t({ wins: 'win', losses: 'loss', ties: 'tie' }[result])
    } else {
      const winners = winningPlayers(match)
      const names = new Intl.ListFormat(preferences.language).format(winners.map(playerName))
      resultText = t(winners.length === 1 ? 'namedWinner' : 'namedTie', { names })
    }
    return penalty ? penalty + ' ' + resultText : resultText
  }
  if (!turn.rolls && lastTurn) {
    const resultText = penalty || t(lastTurn.reason === 'bust' ? 'bust' : 'banked', {
      player: playerName(lastTurn.player), points: number(lastTurn.reason === 'bust' ? lastTurn.lost : lastTurn.points),
    })
    return round.awaitingBustConfirmation ? resultText + ' ' + t('tapToContinue') : resultText
  }
  if (player !== HUMAN) return ''
  if (!turn.rolls) return t('opening', { points: number(minimumToBank(match)) })
  if (turn.needsSelection && turn.slots.length === DICE_COUNT && selection.length < DICE_COUNT) {
    const bonus = rollBonus(turn.dice, match)
    if (bonus) return t(bonus.kind === 'straight' ? 'chooseStraight' : 'chooseThreePairs', { points: number(bonus.points) })
  }
  if (points === null) {
    if (selection.length === turn.slots.length && turn.slots.length < DICE_COUNT && rollBonus(turn.dice, match)) {
      return t('bonusSameRoll')
    }
    return t(selection.length ? 'invalid' : 'chooseDice')
  }
  const bankPoints = turn.pool + points
  const minimum = minimumToBank(match, bankPoints)
  const missing = minimum - bankPoints
  if (missing > 0) return t(minimum > minimumToBank(match) ? 'belowFinishMinimum' : 'belowMinimum', { points: number(missing) })
  return nextCount === DICE_COUNT ? t('hotDice') : ''
}

function renderRewardNotice() {
  const notice = $('theme-reward-notice')
  let text = ''
  if (!flight && newRewards.length) {
    const names = new Intl.ListFormat(preferences.language).format(
      newRewards.map(id => catalogue.name(id, preferences.language)))
    text = t(newRewards.length === 1 ? 'themeUnlocked' : 'themesUnlocked', { names })
  }
  if (notice.textContent !== text) notice.textContent = text
}

function render() {
  const { match, layout, awaitingBustConfirmation } = round
  const { turn, player, scores, lastTurn, finalBy } = match
  const human = Boolean(turn && player === HUMAN)
  const points = scoreSelection(match, selection)
  const bankPoints = (turn?.pool ?? 0) + (points ?? 0)
  const nextCount = turn ? (turn.slots.length - (points === null ? 0 : selection.length) || DICE_COUNT) : 0
  const ready = Boolean(human && !flight && (!turn.needsSelection || points !== null))
  const bankable = ready && (turn.needsSelection
    ? bankPoints >= minimumToBank(match, bankPoints)
    : canBank(match))
  const canContinue = awaitingBustConfirmation === true && !flight
  const active = flight?.player ?? (canContinue ? HUMAN : turn ? player : null)
  const winners = flight ? [] : winningPlayers(match)
  $('table-play-area').dataset.playerCount = scores.length
  renderAvatars(scores.length)
  for (const [index, seat] of seats.entries()) {
    seat.hidden = index >= scores.length
    seat.setAttribute('aria-current', String(index === active))
    seat.toggleAttribute('data-winner', winners.includes(index))
    if (seat.hidden) continue
    seat.dataset.seatPosition = clockwiseSeats[scores.length][index]
    const name = playerName(index)
    seat.querySelector('.seat-name').textContent = name
    const compact = seat.querySelector('.seat-name-short')
    if (compact) {
      compact.textContent = preferences.names[index] || t('opponentShort', { n: number(index) })
      compact.title = name
    }
    $('total-' + index).textContent = number(scores[index])
  }
  if (!flight) renderScorecard()
  const [straight, pairs] = scoringBonuses(match)
  $('rule').textContent = t(straight ? 'tableStraightOn' : 'tableStraightOff', { points: number(straight) })
  $('three-pairs-rule').textContent = t(pairs ? 'tableThreePairsOn' : 'tableThreePairsOff', { points: number(pairs) })
  $('help-bonuses').textContent = [$('rule').textContent, $('three-pairs-rule').textContent].join(' · ')
  $('bust-penalty-rule').hidden = !match.bustPenalty
  $('help-bust').hidden = Boolean(match.bustPenalty)
  $('help-bust-penalty').hidden = !match.bustPenalty
  $('help-finish-minimum').hidden = !match.finishMinimum
  const turnLabel = canContinue ? 'humanTurnEnded' : active === null ? 'finished' : active === HUMAN ? 'humanTurn'
    : scores.length === 2 ? 'computerTurn' : 'computerTurnNumber'
  $('turn-label').textContent = active !== HUMAN && preferences.names[active]
    ? t('namedTurn', { name: playerName(active) })
    : t(turnLabel, { n: active === null ? '' : number(active) })
  $('final-turn').hidden = !turn || finalBy === null
  $('pool').textContent = number(flight?.pool ?? turn?.pool ?? 0)
  $('selection').textContent = points === null ? '—' : '+' + number(points)
  $('turn-status').textContent = message(match, points, nextCount)
  renderRewardNotice()
  const rollButton = $('roll')
  const bankButton = $('bank')
  const felt = $('table-felt')
  rollButton.hidden = !canContinue && (!human || (flight && !turn.rolls))
  rollButton.disabled = !canContinue && !ready
  felt.toggleAttribute('data-can-roll', ready)
  felt.toggleAttribute('data-can-continue', canContinue)
  bankButton.hidden = !human || !turn.rolls
  bankButton.disabled = !bankable
  bankButton.textContent = ready && bankPoints > 0 ? t('bankAmount', { points: number(bankPoints) }) : t('bank')
  rollButton.textContent = canContinue ? t('continueTurn')
    : turn?.rolls ? t('rerollCount', { n: number(nextCount) }) : t('roll')
  $('play-again').hidden = Boolean(turn)

  const shown = flight ?? (turn?.rolls ? turn : human ? null : lastTurn)
  const canSelect = human && turn.needsSelection && !flight
  const dice = shown?.dice.map((value, index) => {
    if (value === null) return null
    const aside = !shown.slots.includes(index)
    return { value, selected: aside || (canSelect && selection.includes(index)), disabled: aside || !canSelect }
  }) ?? []
  diceView.render(dice, { layout, busy: Boolean(flight) })
  renderProgress()
  updateNewGame({ label: t('newGame'), startLabel: t('repeat'), optionsLabel: t('options'),
    confirmStart: Boolean(started && turn) })
  renderUndoButtons(undoButtons, history, preferences.undo, Boolean(flight || (turn && !human && !canContinue)))
  updateFullscreen()
  GameVictory(!flight && outcome(match) === 'wins', t('win'), $('table'))
}

function focusAction() {
  if (modalOpen()) return
  const control = [$('roll'), $('bank'), $('play-again')].find(button => !button.hidden && !button.disabled)
  if (control) control.focus({ preventScroll: true })
  else $('dice').querySelector('button:not([hidden]):not(:disabled)')?.focus({ preventScroll: true })
}

async function applyRoll(before, after) {
  diceView.cancel()
  const { player, turn } = before
  const layout = scatterDice(round.layout, initialLayout.map((_, index) => !turn.slots.includes(index)))
  const thrown = after.turn?.needsSelection ? after.turn : after.lastTurn
  const animate = diceView.canAnimate()
  if (animate) flight = { player, dice: thrown.dice, slots: turn.slots, pool: turn.pool }
  const awaitingBustConfirmation = Boolean(player === HUMAN && after.turn && thrown.reason === 'bust')
  updateRound(after, layout, awaitingBustConfirmation)
  if (animate) {
    try { await diceView.animate(turn.slots, layout) }
    finally { flight = undefined; render() }
  }
}

async function playerAction(action) {
  const { match } = round
  if (flight || !match.turn || match.player !== HUMAN || modalOpen()) return
  let next = match
  if (match.turn.needsSelection) {
    if (scoreSelection(match, selection) === null) return
    next = setAside(match, selection)
  }
  if (action === 'bank' && !canBank(next)) return
  const resolved = action === 'bank' ? bank(next) : roll(next)
  history.remember(round)
  started = true
  if (action === 'bank') updateRound(resolved)
  else await applyRoll(next, resolved)
  focusAction()
  scheduleComputer()
}

function continueAfterBust() {
  if (!round.awaitingBustConfirmation || flight || modalOpen()) return
  commitRound({ ...round, awaitingBustConfirmation: false })
  scheduleComputer()
}

function scheduleComputer() {
  clearTimeout(computerTimer)
  const { match } = round
  if (match.turn && match.player !== HUMAN && !round.awaitingBustConfirmation && !flight && !modalOpen()) {
    computerTimer = setTimeout(playComputer, match.turn.needsSelection ? 420 : 520)
  }
}

async function playComputer() {
  const { match } = round
  if (!match.turn || match.player === HUMAN || round.awaitingBustConfirmation || flight || modalOpen()) return
  const next = computerStep(match)
  const rolled = !match.turn.needsSelection
    && (next.turn?.needsSelection || next.lastTurn?.reason === 'bust' && next.player !== match.player)
  if (rolled) await applyRoll(match, next)
  else updateRound(next)
  if (next.player === HUMAN || !next.turn) focusAction()
  scheduleComputer()
}

function updateThreePairsPoints() {
  threePairsField.disabled = !configuring || !threePairsToggle.checked
  threePairsField.hidden = threePairsField.disabled
}

threePairsToggle.addEventListener('change', updateThreePairsPoints)

function showNewGame(opener, options) {
  configuring = options
  $('scoring-options').hidden = !options
  $('bust-penalty-field').hidden = !options
  $('finish-minimum-field').hidden = !options
  $('player-setup').hidden = !options
  $('straight').checked = preferences.bonusStraight
  threePairsToggle.checked = preferences.bonusThreePairs
  threePairsOptions.value = String(preferences.threePairsPoints)
  updateThreePairsPoints()
  $('bust-penalty').checked = preferences.bustPenalty
  $('finish-minimum').checked = preferences.finishMinimum
  playerSetup.set({
    players: preferences.opponents + 1, difficulty: preferences.difficulty,
    levels: DIFFICULTIES.map(value => ({ value, label: t(value) })),
  })
  $('replacement').hidden = !started || !round.match.turn
  openNewGame({ opener, initialFocus: options ? playerSetup.countInput : $('new-game').querySelector('[data-gc-dialog-cancel]') })
}

function startGame(options = {}) {
  panels.reset()
  const requested = { ...preferences, ...options }
  const nextPreferences = { ...requested, ...newGameBonusPoints(requested) }
  const match = createGame(nextPreferences)
  if (started && round.match.turn) record('losses')
  preferences = nextPreferences
  started = false
  matchId = createMatchId()
  history.clear()
  commitRound({ match, layout: initialLayout, scoreTurns: [] })
  focusAction()
  scheduleComputer()
}

function restoreHistory(move) {
  if (flight || (round.match.turn && round.match.player !== HUMAN && !round.awaitingBustConfirmation)) return
  const snapshot = history[move](round)
  if (!snapshot) return
  commitRound(restoreRound(snapshot))
  focusAction()
  scheduleComputer()
}

function downloadBackup() {
  const status = $('backup-status')
  status.textContent = ''
  try {
    const text = GamesChestBackup.stringify({ ...preferences, hideWelcome: read(welcomeKey) === true },
      { results: records, unlockedThemes }, backupSchema)
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'farkle-kopia.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    status.textContent = t('saveError')
  }
}

async function prepareBackup(file) {
  if (!file || backupDialog.open) return
  const status = $('backup-status')
  status.textContent = ''
  try {
    if (file.size > GamesChestBackup.maxBytes) throw new RangeError()
    const text = await file.text()
    const options = JSON.parse(text)?.configuration?.options ?? {}
    const validators = { ...backupSchema.options }
    for (const name of ['opponents', 'difficulty', 'scoreTotalOnTop', 'avatarsLocked', 'names', 'bustPenalty', 'finishMinimum',
      'bonusThreePairs', 'straightPoints', 'threePairsPoints']) {
      if (!Object.hasOwn(options, name)) delete validators[name]
    }
    const parsed = GamesChestBackup.parse(text, { ...backupSchema, options: validators })
    if (!$('settings').open || backupDialog.open) return
    pendingBackup = parsed
    $('backup-preview').textContent = t('backupPreview', { count: number(Object.keys(parsed.progress.results).length) })
    backupError.hidden = true
    backupError.textContent = ''
    openBackupConfirmation({ opener: $('backup-import'), heading: t('backupImport'), closeLabel: t('close') })
  } catch (error) {
    status.textContent = t({ game: 'backupGame', version: 'backupVersion' }[error.code] ?? 'backupError')
  }
}

function applyBackup() {
  if (!pendingBackup) return false
  const { hideWelcome, ...imported } = pendingBackup.preferences
  const newRecords = { ...pendingBackup.progress.results, ...records }
  const newUnlocks = earnedRewards(newRecords, [...unlockedThemes, ...(pendingBackup.progress.unlockedThemes ?? [])])
  const newPreferences = { ...preferences, ...imported,
    ...newGameBonusPoints(imported),
    theme: canSelectTheme(imported.theme, newUnlocks) ? imported.theme : preferences.theme }
  try {
    const previousWelcome = localStorage.getItem(welcomeKey)
    localStorage.setItem(welcomeKey, String(hideWelcome))
    try { localStorage.setItem(key, serialize(newPreferences, newRecords, newUnlocks)) }
    catch (error) {
      if (previousWelcome === null) localStorage.removeItem(welcomeKey)
      else localStorage.setItem(welcomeKey, previousWelcome)
      throw error
    }
  } catch {
    backupError.hidden = false
    backupError.textContent = t('saveError')
    return false
  }
  preferences = newPreferences
  records = newRecords
  unlockedThemes = newUnlocks
  refreshAppearance()
  render()
  $('backup-status').textContent = t('backupDone')
  return true
}

function updateFullscreen() {
  const active = document.body.hasAttribute('data-gc-page-fullscreen')
  const summary = $('table-summary')
  if (compactLandscape.matches) {
    if (summary.nextElementSibling !== $('table-actions')) $('table-actions').before(summary)
  } else if (summary.parentElement !== $('table-feedback')) {
    $('table-feedback').append(summary)
  }
  const button = $('fullscreen')
  const label = t(active ? 'exitFullscreen' : 'fullscreen')
  accessible(button, label)
  button.setAttribute('aria-pressed', String(active))
  button.querySelector('[data-gc-toolbar-label]').textContent = label
  updateToolbar()
}

newGameForm.addEventListener('submit', event => {
  event.preventDefault()
  if (flight) return
  const rules = {
    bustPenalty: $('bust-penalty').checked,
    finishMinimum: $('finish-minimum').checked,
    opponents: playerSetup.players - 1,
    difficulty: playerSetup.difficulty,
    bonusStraight: $('straight').checked,
    bonusThreePairs: threePairsToggle.checked,
    threePairsPoints: threePairsField.disabled ? preferences.threePairsPoints : Number(threePairsOptions.value),
  }
  $('new-game').close()
  startGame(configuring ? rules : undefined)
})
$('play-again').addEventListener('click', () => startGame())
$('roll').addEventListener('click', () => {
  if (round.awaitingBustConfirmation) continueAfterBust()
  else playerAction('roll')
})
$('table-felt').addEventListener('click', event => {
  if (round.awaitingBustConfirmation) continueAfterBust()
  else if (!event.target.closest('button, #held-zone')) playerAction('roll')
})
$('bank').addEventListener('click', () => playerAction('bank'))
$('language').addEventListener('change', event => setPreference('language', event.target.value))
$('large-text').addEventListener('change', event => setPreference('large', event.target.checked))
$('contrast').addEventListener('click', () => setPreference('contrast', !preferences.contrast))
$('undo-enabled').addEventListener('change', event => setPreference('undo', event.target.checked))
$('score-total-on-top').addEventListener('change', event => setPreference('scoreTotalOnTop', event.target.checked))
$('avatars-locked').addEventListener('change', event => {
  if (savePlayerPreferences({ avatarsLocked: event.target.checked })) render()
  else event.target.checked = preferences.avatarsLocked
})
$('undo').addEventListener('click', () => restoreHistory('undo'))
$('redo').addEventListener('click', () => restoreHistory('redo'))
$('backup-export').addEventListener('click', downloadBackup)
$('backup-import').addEventListener('click', () => $('backup-file').click())
$('backup-file').addEventListener('change', event => {
  prepareBackup(event.target.files[0])
  event.target.value = ''
})
backupDialog.addEventListener('close', () => {
  if (!backupDialog.open) pendingBackup = undefined
})
document.addEventListener('close', scheduleComputer, true)
document.addEventListener('gc-welcome-close', () => {
  if (!$('settings').open) focusAction()
  scheduleComputer()
})
bindGamePageFullscreen(document.body, {
  onChange(active) {
    $('game').classList.toggle('expanded', active)
    updateFullscreen()
  }
})
compactLandscape.addEventListener('change', updateFullscreen)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && !modalOpen() && !document.fullscreenElement && $('game').classList.contains('expanded')) {
    $('fullscreen').click()
  }
})

refreshAppearance()
render()
scheduleComputer()
if (!isSecureContext && location.protocol === 'http:' && location.port === '5195') {
  const setup = new URL('/', location.origin)
  setup.port = '5196'
  const install = $('local-webapp-install')
  install.href = setup.href
  install.hidden = false
}
document.addEventListener('DOMContentLoaded', () => {
  GamesChestWelcome.mount({
    game: 'farkle',
    destination: $('welcome-entry'),
    getContent: language => translate(language, 'welcome'),
  })
})

if (window === window.top && isSecureContext) {
  // The shared panels attach to the game page after the game's initial render.
  const { pwaInstall, pwaUpdate } = $('game-entry').dataset
  for (const url of [pwaInstall, pwaUpdate]) {
    const script = document.createElement('script')
    script.src = url
    if (url === pwaUpdate) script.dataset.versionUrl = 'version.json'
    document.head.append(script)
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  }
}

window.GamesChestCoins?.configure({
  sky:()=>galleryEntries().find(entry=>entry.id==='starry-sky'),
  saved:()=>JSON.parse(localStorage.getItem(key))?.unlockedThemes?.includes('starry-sky'),
  grant() { if (!unlockedThemes.includes('starry-sky')) { unlockedThemes.push('starry-sky'); save() } },
  use:()=>setPreference('theme','starry-sky')
});
