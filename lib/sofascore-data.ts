/**
 * Normalized SofaScore SuperAPI football data.
 *
 * This module fetches matches from the SofaScore SuperAPI and normalizes
 * them into a shape that can be stored in the existing Supabase tables.
 */

import {
  getSofaScoreMatches
} from './sofascore-api'

export interface SofaScoreTeam {
  id: number
  name: string
  shortName?: string
}

export type SofaScoreMatchStatus = 'SCHEDULED' | 'FINISHED' | 'IN_PROGRESS'

export interface SofaScoreMatch {
  id: number
  utcDate: string
  status: SofaScoreMatchStatus
  homeTeam: SofaScoreTeam
  awayTeam: SofaScoreTeam
  homeScore: number | null
  awayScore: number | null
  winner: 'HOME' | 'AWAY' | 'DRAW' | null
  competition: { id: number; name: string } | null
  seasonYear: number | null
  stage: string | null
  matchday: number | null
}

interface RawMatch {
  id: number
  timestamp: number
  status: {
    type: string
  }
  homeTeam: SofaScoreTeam
  awayTeam: SofaScoreTeam
  homeScore?: { current: number | null }
  awayScore?: { current: number | null }
  tournament?: { id: number; name: string }
  uniqueTournament?: { id: number; name: string }
  season?: { id: number; name: string; year?: string }
  round?: { number?: number; name?: string }
}

function mapStatus(type: string): SofaScoreMatchStatus {
  if (type === 'finished') return 'FINISHED'
  if (type === 'inprogress') return 'IN_PROGRESS'
  return 'SCHEDULED'
}

function normalizeMatch(raw: RawMatch): SofaScoreMatch {
  const status = mapStatus(raw.status.type)
  const homeScore = raw.homeScore?.current ?? null
  const awayScore = raw.awayScore?.current ?? null
  let winner: SofaScoreMatch['winner'] = null
  if (status === 'FINISHED') {
    if (homeScore === null || awayScore === null) {
      // Incomplete final score; leave winner null.
    } else if (homeScore > awayScore) {
      winner = 'HOME'
    } else if (homeScore < awayScore) {
      winner = 'AWAY'
    } else {
      winner = 'DRAW'
    }
  }
  const seasonYear = raw.season?.year
    ? Number(String(raw.season.year).match(/\d{4}/)?.[0])
    : null

  return {
    id: raw.id,
    utcDate: new Date(raw.timestamp * 1000).toISOString(),
    status,
    homeTeam: raw.homeTeam,
    awayTeam: raw.awayTeam,
    homeScore,
    awayScore,
    winner,
    competition: raw.tournament
      ? { id: raw.tournament.id, name: raw.tournament.name }
      : raw.uniqueTournament
        ? { id: raw.uniqueTournament.id, name: raw.uniqueTournament.name }
        : null,
    seasonYear: Number.isFinite(seasonYear) ? seasonYear : null,
    stage: raw.round?.name ?? null,
    matchday: raw.round?.number ?? null
  }
}

export async function fetchFootballMatches(dateRange?: { start: Date; end: Date }): Promise<SofaScoreMatch[]> {
  const params: Record<string, any> = { sport_slug: 'football' }
  const matches = await getSofaScoreMatches(params)
  const all = matches.map(normalizeMatch)
  if (!dateRange) return all
  return all.filter(m => {
    const t = new Date(m.utcDate).getTime()
    return t >= dateRange.start.getTime() && t < dateRange.end.getTime()
  })
}
