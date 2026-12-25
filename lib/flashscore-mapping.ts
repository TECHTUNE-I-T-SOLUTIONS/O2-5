/**
 * Maps SofaScore fixtures to FlashScore fixtures by date and team names,
 * then exposes the FlashScore data that SofaScore does not provide.
 */

import { getFlashScoreMatchStats, getFlashScoreMatches, getFlashScoreLineups } from './flashscore-api'

const dayCache = new Map<number, { at: number; matches: any[] }>()

export function normalizeTeamName(name: string) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|cf|sc|club|de|the)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '')
}

function teamNamesMatch(a: string, b: string) {
  const left = normalizeTeamName(a)
  const right = normalizeTeamName(b)
  if (!left || !right) return false
  return left === right || left.includes(right) || right.includes(left)
}

async function matchesForDay(day: number): Promise<any[]> {
  const cached = dayCache.get(day)
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.matches
  const tournaments = await getFlashScoreMatches(1, day)
  const matches = tournaments.flatMap((tournament: any) => tournament.matches ?? [])
  dayCache.set(day, { at: Date.now(), matches })
  return matches
}

export async function findFlashScoreMatch(homeTeamName: string, awayTeamName: string, utcDate: string): Promise<string | null> {
  const target = new Date(utcDate)
  const today = new Date()
  const targetMidnight = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate())
  const todayMidnight = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  const day = Math.round((targetMidnight - todayMidnight) / (24 * 60 * 60 * 1000))
  if (day < -7 || day > 7) return null

  const matches = await matchesForDay(day)
  const found = matches.find((match: any) =>
    teamNamesMatch(match.home_team?.name, homeTeamName) &&
    teamNamesMatch(match.away_team?.name, awayTeamName)
  )
  return found?.match_id ?? null
}

function statNumber(value: any) {
  const n = Number(String(value ?? '').replace('%', ''))
  return Number.isFinite(n) ? n : null
}

export async function getFlashScoreMatchData(flashScoreMatchId: string) {
  const [stats, lineups] = await Promise.all([
    getFlashScoreMatchStats(flashScoreMatchId).catch(() => null),
    getFlashScoreLineups(flashScoreMatchId).catch(() => [])
  ])
  // Both calls are cached per match by the API layer; this function stays pure.

  const values = new Map<string, { home: any; away: any }>()
  for (const item of stats?.match ?? []) {
    values.set(String(item.name).toLowerCase(), { home: item.home_team, away: item.away_team })
  }
  const xg = values.get('expected goals (xg)')
  const shots = values.get('shots on target')
  const corners = values.get('corner kicks')

  const availableNames = new Set<string>()
  const missingNames = new Set<string>()
  for (const side of lineups ?? []) {
    for (const key of ['predictedLineups', 'startingLineups', 'substitutes']) {
      for (const player of side[key] ?? []) {
        if (player?.name) availableNames.add(normalizeTeamName(player.name))
      }
    }
    for (const player of side.missingPlayers ?? []) {
      if (player?.name) missingNames.add(normalizeTeamName(player.name))
    }
  }

  return {
    homeXG: xg ? statNumber(xg.home) : null,
    awayXG: xg ? statNumber(xg.away) : null,
    homeShotsOnTarget: shots ? statNumber(shots.home) : null,
    awayShotsOnTarget: shots ? statNumber(shots.away) : null,
    homeCorners: corners ? statNumber(corners.home) : null,
    awayCorners: corners ? statNumber(corners.away) : null,
    availableNames,
    missingNames
  }
}
