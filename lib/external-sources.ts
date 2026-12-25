/**
 * Supplement loaders for the free sources (OpenLigaDB, Understat).
 *
 * These sources only fill fields that SofaScore/FlashScore did not provide
 * (expected goals per match, motivation via league table). Existing values
 * are never overwritten.
 */

import { normalizeTeamName } from './flashscore-mapping'
import { getUnderstatLeagueData } from './understat-api'
import { findOpenLigaDbLeague, getOpenLigaDbTable } from './openligadb-api'

const UNDERSTAT_LEAGUES: Array<{ slug: string; name: string }> = [
  { slug: 'EPL', name: 'England Premier League' },
  { slug: 'LaLiga', name: 'Spain La Liga' },
  { slug: 'SerieA', name: 'Italy Serie A' },
  { slug: 'Bundesliga', name: 'Germany Bundesliga' },
  { slug: 'Ligue1', name: 'France Ligue 1' },
  { slug: 'PrimeiraLiga', name: 'Portugal Liga Portugal' },
  { slug: 'Brasileirao', name: 'Brazilian Serie A' }
]

function sameTeam(a: string, b: string): boolean {
  const x = normalizeTeamName(a)
  const y = normalizeTeamName(b)
  if (!x || !y) return false
  return x === y || x.includes(y) || y.includes(x)
}

function toNumber(value: any): number | null {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

interface CacheEntry {
  at: number
  value: any
}

const cache = new Map<string, CacheEntry>()

async function cachedFetch<T>(key: string, fn: () => Promise<T>): Promise<T | null> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.value
  try {
    const value = await fn()
    cache.set(key, { at: Date.now(), value })
    return value
  } catch {
    return null
  }
}

export async function loadUnderstatXGAverages(
  homeTeamName: string,
  awayTeamName: string,
  utcDate: string,
  season: string | number | null
): Promise<{ homeXG: number | null; awayXG: number | null }> {
  if (!season) return { homeXG: null, awayXG: null }
  for (const league of UNDERSTAT_LEAGUES) {
    const data = await cachedFetch(`understat:${league.slug}:${season}`, () => getUnderstatLeagueData(league.slug, season))
    if (!data || !Array.isArray(data.dates)) continue
    for (const entry of data.dates) {
      if (!entry || !entry.h || !entry.a || !entry.xG) continue
      if (!sameTeam(String(entry.h.title ?? ''), homeTeamName)) continue
      if (!sameTeam(String(entry.a.title ?? ''), awayTeamName)) continue
      const date = String(entry.datetime ?? '').slice(0, 10)
      if (date !== String(utcDate ?? '').slice(0, 10)) continue
      return { homeXG: toNumber(entry.xG.h), awayXG: toNumber(entry.xG.a) }
    }
  }
  return { homeXG: null, awayXG: null }
}

export async function loadOpenLigaDbMotivation(
  homeTeamName: string,
  awayTeamName: string,
  competitionName: string | null,
  seasonYear: string | number | null
): Promise<{ homeMotivation: boolean | null; awayMotivation: boolean | null }> {
  if (!competitionName || !seasonYear) return { homeMotivation: null, awayMotivation: null }
  let league: any = null
  try {
    league = await findOpenLigaDbLeague(competitionName)
  } catch {
    return { homeMotivation: null, awayMotivation: null }
  }
  if (!league) return { homeMotivation: null, awayMotivation: null }
  const table = await cachedFetch(`olb:table:${league.leagueShortcut}:${seasonYear}`, () =>
    getOpenLigaDbTable(league.leagueShortcut, seasonYear)
  )
  if (!table || !Array.isArray(table)) return { homeMotivation: null, awayMotivation: null }
  const positionFor = new Map<string, number>()
  table.forEach((row: any, index: number) => positionFor.set(normalizeTeamName(String(row?.teamName ?? '')), index + 1))
  const homePosition = positionFor.get(normalizeTeamName(homeTeamName)) ?? null
  const awayPosition = positionFor.get(normalizeTeamName(awayTeamName)) ?? null
  if (homePosition === null || awayPosition === null) return { homeMotivation: null, awayMotivation: null }
  const total = table.length
  const motivated = (position: number) => position <= 6 || position >= total - 2
  return { homeMotivation: motivated(homePosition), awayMotivation: motivated(awayPosition) }
}
