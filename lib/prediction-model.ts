import { createClient } from '@supabase/supabase-js'

export const MODEL_VERSION = 'poisson-v2'
export const PREDICTION_WINDOW_DAYS = 8

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

interface MatchRow {
  id: number
  utc_date: string
  competition_id: number | null
  season_year: number | null
  home_team_id: number | null
  away_team_id: number | null
  score_fulltime_home: number | null
  score_fulltime_away: number | null
  winner: string | null
}

interface VenueStats {
  games: number
  gf: number
  ga: number
  cleanSheets: number
  scoringGames: number
}

export interface TeamStats {
  matches: number
  home: VenueStats
  away: VenueStats
  wins: number
  draws: number
  losses: number
  recent: Array<{ utc_date: string; gf: number; ga: number; result: 'W' | 'D' | 'L' }>
}

export interface PredictionContext {
  match: any
  homeTeamId: number
  awayTeamId: number
  competitionId: number | null
  cutoff: string
  leagueMatchCount: number
  league: { home: number; away: number }
  home: TeamStats
  away: TeamStats
  h2h: MatchRow[]
  expectedHomeGoals: number
  expectedAwayGoals: number
  probabilities: {
    over25: number
    under25: number
    btts: number
    homeWin: number
    draw: number
    awayWin: number
    homeDouble: number
    awayDouble: number
  }
  confidence: number
  reliable: boolean
  dataFacts: string[]
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const pct = (value: number) => Math.round(value * 100)

function nigerianDate(now = new Date()) {
  return new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Nigerian match day is 23:00Z on the previous day to 23:00Z on the given day. */
export function dayRange(date: Date | string = nigerianDate()) {
  const dateString = date instanceof Date ? date.toISOString().slice(0, 10) : date
  const start = new Date(`${dateString}T00:00:00Z`)
  start.setUTCHours(start.getUTCHours() - 1, 0, 0, 0)
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000), dateString }
}

export function generationWindow(targetDate?: Date) {
  if (targetDate) {
    const { start, end, dateString } = dayRange(targetDate)
    return { start, end, label: dateString }
  }

  const { start, dateString } = dayRange()
  const end = new Date(start.getTime() + PREDICTION_WINDOW_DAYS * 24 * 60 * 60 * 1000)
  return { start, end, label: `${dateString}..${nigerianDate(end)}` }
}

const cache = new Map<string, { at: number; value: any }>()

async function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.value as T
  const value = await loader()
  cache.set(key, { at: Date.now(), value })
  return value
}

function validScore(match: MatchRow) {
  return match.score_fulltime_home !== null && match.score_fulltime_away !== null &&
    match.home_team_id !== null && match.away_team_id !== null
}

async function loadCompetitionMatches(competitionId: number | null, seasonYear: number | null, cutoff: string) {
  if (!competitionId) return [] as MatchRow[]
  const scope = seasonYear ? `${competitionId}:${seasonYear}` : `${competitionId}:all`
  return cached(`competition:${scope}:${cutoff}`, async () => {
    let query = supabase
      .from('fd_matches')
      .select('id,utc_date,competition_id,season_year,home_team_id,away_team_id,score_fulltime_home,score_fulltime_away,winner')
      .eq('competition_id', competitionId)
      .eq('status', 'FINISHED')
      .lt('utc_date', cutoff)
      .order('utc_date', { ascending: false })
      .limit(1500)
    if (seasonYear) query = query.eq('season_year', seasonYear)

    const { data, error } = await query
    if (error || !data) return [] as MatchRow[]
    return (data as MatchRow[]).filter(validScore)
  })
}

async function loadTeamMatches(teamId: number, cutoff: string) {
  return cached(`team:${teamId}:${cutoff}`, async () => {
    const { data, error } = await supabase
      .from('fd_matches')
      .select('id,utc_date,competition_id,season_year,home_team_id,away_team_id,score_fulltime_home,score_fulltime_away,winner')
      .eq('status', 'FINISHED')
      .lt('utc_date', cutoff)
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
      .order('utc_date', { ascending: false })
      .limit(150)

    if (error || !data) return [] as MatchRow[]
    return (data as MatchRow[]).filter(validScore)
  })
}

async function loadGlobalMatches(cutoff: string) {
  return cached(`global:${cutoff}`, async () => {
    const { data, error } = await supabase
      .from('fd_matches')
      .select('id,utc_date,competition_id,season_year,home_team_id,away_team_id,score_fulltime_home,score_fulltime_away,winner')
      .eq('status', 'FINISHED')
      .lt('utc_date', cutoff)
      .order('utc_date', { ascending: false })
      .limit(1500)

    if (error || !data) return [] as MatchRow[]
    return (data as MatchRow[]).filter(validScore)
  })
}

function teamStats(matches: MatchRow[], teamId: number): TeamStats {
  const stats: TeamStats = {
    matches: 0,
    home: { games: 0, gf: 0, ga: 0, cleanSheets: 0, scoringGames: 0 },
    away: { games: 0, gf: 0, ga: 0, cleanSheets: 0, scoringGames: 0 },
    wins: 0,
    draws: 0,
    losses: 0,
    recent: []
  }

  for (const match of matches) {
    const isHome = match.home_team_id === teamId
    const isAway = match.away_team_id === teamId
    if (!isHome && !isAway) continue

    const gf = isHome ? match.score_fulltime_home! : match.score_fulltime_away!
    const ga = isHome ? match.score_fulltime_away! : match.score_fulltime_home!
    const venue = isHome ? stats.home : stats.away

    stats.matches++
    venue.games++
    venue.gf += gf
    venue.ga += ga
    if (ga === 0) venue.cleanSheets++
    if (gf > 0) venue.scoringGames++

    const result = gf > ga ? 'W' : gf === ga ? 'D' : 'L'
    if (result === 'W') stats.wins++
    else if (result === 'D') stats.draws++
    else stats.losses++

    stats.recent.push({ utc_date: match.utc_date, gf, ga, result })
  }

  stats.recent.sort((a, b) => b.utc_date.localeCompare(a.utc_date))
  stats.recent = stats.recent.slice(0, 10)
  return stats
}

function leagueAverages(matches: MatchRow[]) {
  let homeGoals = 0
  let awayGoals = 0
  for (const match of matches) {
    homeGoals += match.score_fulltime_home!
    awayGoals += match.score_fulltime_away!
  }
  const count = matches.length
  return {
    count,
    home: count > 0 ? homeGoals / count : 1.45,
    away: count > 0 ? awayGoals / count : 1.15
  }
}

function smooth(value: number, sample: number, prior: number, weight: number) {
  return (value * sample + prior * weight) / (sample + weight)
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}

function poisson(lambda: number, goals: number) {
  let factorial = 1
  for (let i = 2; i <= goals; i++) factorial *= i
  return Math.exp(-lambda) * Math.pow(lambda, goals) / factorial
}

function outcomeProbabilities(homeLambda: number, awayLambda: number) {
  const maxGoals = 12
  const homePmf = Array.from({ length: maxGoals + 1 }, (_, goals) => poisson(homeLambda, goals))
  const awayPmf = Array.from({ length: maxGoals + 1 }, (_, goals) => poisson(awayLambda, goals))

  let over25 = 0
  let btts = 0
  let homeWin = 0
  let draw = 0
  let awayWin = 0

  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const p = homePmf[h] * awayPmf[a]
      if (h + a >= 3) over25 += p
      if (h >= 1 && a >= 1) btts += p
      if (h > a) homeWin += p
      else if (h === a) draw += p
      else awayWin += p
    }
  }

  return {
    over25,
    under25: 1 - over25,
    btts,
    homeWin,
    draw,
    awayWin,
    homeDouble: homeWin + draw,
    awayDouble: awayWin + draw
  }
}

function formString(stats: TeamStats) {
  return stats.recent.slice(0, 5).map(match => match.result).join('') || 'N/A'
}

function rate(value: number, games: number) {
  return games > 0 ? (value / games).toFixed(2) : 'N/A'
}

export async function loadPredictionContext(matchId: number): Promise<PredictionContext | null> {
  const { data: match, error } = await supabase
    .from('fd_matches')
    .select('*, home_team:fd_teams!home_team_id(*), away_team:fd_teams!away_team_id(*)')
    .eq('id', matchId)
    .single()

  if (error || !match) return null

  const homeTeamId = Number(match.home_team_id)
  const awayTeamId = Number(match.away_team_id)
  const competitionId = match.competition_id ? Number(match.competition_id) : null
  const seasonYear = match.season_year ? Number(match.season_year) : null
  const cutoff = String(match.utc_date)

  const [competitionMatches, homeTeamMatches, awayTeamMatches, globalMatches] = await Promise.all([
    loadCompetitionMatches(competitionId, seasonYear, cutoff),
    loadTeamMatches(homeTeamId, cutoff),
    loadTeamMatches(awayTeamId, cutoff),
    loadGlobalMatches(cutoff)
  ])

  const competitionEnough = competitionMatches.length >= 20 &&
    competitionMatches.some(m => m.home_team_id === homeTeamId || m.away_team_id === homeTeamId) &&
    competitionMatches.some(m => m.home_team_id === awayTeamId || m.away_team_id === awayTeamId)

  const modelMatches = competitionEnough ? competitionMatches : globalMatches
  const league = leagueAverages(modelMatches)

  const home = teamStats(competitionEnough ? competitionMatches : homeTeamMatches, homeTeamId)
  const away = teamStats(competitionEnough ? competitionMatches : awayTeamMatches, awayTeamId)
  const h2h = modelMatches
    .filter(m =>
      (m.home_team_id === homeTeamId && m.away_team_id === awayTeamId) ||
      (m.home_team_id === awayTeamId && m.away_team_id === homeTeamId)
    )
    .sort((a, b) => b.utc_date.localeCompare(a.utc_date))

  const homeAttack = smooth(
    home.home.games ? home.home.gf / home.home.games : league.home,
    home.home.games,
    league.home,
    4
  )
  const awayDefense = smooth(
    away.away.games ? away.away.ga / away.away.games : league.home,
    away.away.games,
    league.home,
    4
  )
  const awayAttack = smooth(
    away.away.games ? away.away.gf / away.away.games : league.away,
    away.away.games,
    league.away,
    4
  )
  const homeDefense = smooth(
    home.home.games ? home.home.ga / home.home.games : league.away,
    home.home.games,
    league.away,
    4
  )

  const homeRecentGf = average(home.recent.slice(0, 5).map(m => m.gf))
  const homeRecentGa = average(home.recent.slice(0, 5).map(m => m.ga))
  const awayRecentGf = average(away.recent.slice(0, 5).map(m => m.gf))
  const awayRecentGa = average(away.recent.slice(0, 5).map(m => m.ga))

  const blend = (base: number, recent: number | null, prior: number, samples: number) =>
    recent === null ? base : base * 0.8 + smooth(recent, Math.min(samples, 5), prior, 2) * 0.2

  let expectedHomeGoals = league.home *
    clamp(blend(homeAttack, homeRecentGf, league.home, home.recent.length) / league.home, 0.45, 2.2) *
    clamp(blend(awayDefense, awayRecentGa, league.home, away.recent.length) / league.home, 0.45, 2.2)

  let expectedAwayGoals = league.away *
    clamp(blend(awayAttack, awayRecentGf, league.away, away.recent.length) / league.away, 0.45, 2.2) *
    clamp(blend(homeDefense, homeRecentGa, league.away, home.recent.length) / league.away, 0.45, 2.2)

  if (h2h.length >= 3) {
    const h2hHome = average(h2h.slice(0, 5).map(m =>
      m.home_team_id === homeTeamId ? m.score_fulltime_home! : m.score_fulltime_away!
    ))!
    const h2hAway = average(h2h.slice(0, 5).map(m =>
      m.home_team_id === homeTeamId ? m.score_fulltime_away! : m.score_fulltime_home!
    ))!
    expectedHomeGoals = expectedHomeGoals * 0.9 + h2hHome * 0.1
    expectedAwayGoals = expectedAwayGoals * 0.9 + h2hAway * 0.1
  }

  expectedHomeGoals = clamp(expectedHomeGoals, 0.15, 5)
  expectedAwayGoals = clamp(expectedAwayGoals, 0.15, 5)

  const probabilities = outcomeProbabilities(expectedHomeGoals, expectedAwayGoals)
  const teamSamples = Math.min(home.matches, away.matches)
  const coverage = clamp(league.count / 80, 0, 1) * 0.6 + clamp(teamSamples / 12, 0, 1) * 0.4
  const confidence = Math.round(35 + coverage * 65)
  const reliable = league.count >= 15 && teamSamples >= 3

  const dataFacts = [
    `${league.count} completed matches used through ${cutoff.slice(0, 10)}`,
    `Home ${rate(home.home.gf, home.home.games)} scored / ${rate(home.home.ga, home.home.games)} conceded per home match (n=${home.home.games})`,
    `Away ${rate(away.away.gf, away.away.games)} scored / ${rate(away.away.ga, away.away.games)} conceded per away match (n=${away.away.games})`,
    `Recent form: home ${formString(home)}, away ${formString(away)}`
  ]
  if (h2h.length > 0) {
    const h2hGoals = average(h2h.slice(0, 5).map(m => m.score_fulltime_home! + m.score_fulltime_away!))!
    dataFacts.push(`H2H: ${h2h.slice(0, 5).length} matches, ${h2hGoals.toFixed(2)} goals per game`)
  }

  return {
    match,
    homeTeamId,
    awayTeamId,
    competitionId,
    cutoff,
    leagueMatchCount: league.count,
    league,
    home,
    away,
    h2h,
    expectedHomeGoals,
    expectedAwayGoals,
    probabilities,
    confidence,
    reliable,
    dataFacts
  }
}

export function marketExplanation(context: PredictionContext, market: 'OVER_2_5' | 'WIN_DRAW' | 'GG') {
  const base = `${context.dataFacts.join('. ')}. Expected goals: ${context.expectedHomeGoals.toFixed(2)}-${context.expectedAwayGoals.toFixed(2)}.`
  if (market === 'OVER_2_5') {
    return `${base} Poisson outcome model: Over 2.5 ${pct(context.probabilities.over25)}%, Under 2.5 ${pct(context.probabilities.under25)}%.`
  }
  if (market === 'GG') {
    return `${base} Poisson outcome model: both teams to score ${pct(context.probabilities.btts)}%, at least one clean sheet ${pct(1 - context.probabilities.btts)}%.`
  }
  return `${base} Poisson outcome model: home win ${pct(context.probabilities.homeWin)}%, draw ${pct(context.probabilities.draw)}%, away win ${pct(context.probabilities.awayWin)}%. Home win-or-draw ${pct(context.probabilities.homeDouble)}%, away win-or-draw ${pct(context.probabilities.awayDouble)}%.`
}

export function modelConfidence(context: PredictionContext) {
  return context.reliable ? context.confidence : Math.min(context.confidence, 40)
}

export interface PredictionRunSummary {
  processed: number
  failed: number
  skipped: number
  matchCount: number
}

export async function getScheduledMatches(start: Date, end: Date) {
  const { data, error } = await supabase
    .from('fd_matches')
    .select('id,utc_date,home_team:fd_teams!home_team_id(name),away_team:fd_teams!away_team_id(name),competition:fd_competitions!competition_id(name)')
    .in('status', ['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED'])
    .gte('utc_date', start.toISOString())
    .lt('utc_date', end.toISOString())
    .order('utc_date', { ascending: true })

  if (error) throw new Error(error.message)
  return data ?? []
}

export async function getPredictionsNeedingUpdate(matchIds: number[], predictionType: string, force: boolean) {
  if (matchIds.length === 0) return []
  const { data, error } = await supabase
    .from('fd_predictions')
    .select('match_id,ai_model_used')
    .eq('prediction_type', predictionType)
    .in('match_id', matchIds)

  if (error) throw new Error(error.message)
  const current = new Set((data ?? []).filter(p => p.ai_model_used === MODEL_VERSION).map(p => Number(p.match_id)))
  return force ? matchIds : matchIds.filter(id => !current.has(id))
}
