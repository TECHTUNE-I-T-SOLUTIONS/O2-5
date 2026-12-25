/**
 * SofaScore SuperAPI client.
 *
 * The base URL and API token are configured through environment variables:
 *   SOFASCORE_API_BASE_URL (optional, defaults to the SuperAPI host)
 *   APIFY_API_TOKEN or APIFY_API_TOKEN (required for authenticated calls)
 *
 * All endpoints are plain GET requests with query parameters.
 */

const BASE_URL = process.env.SOFASCORE_API_BASE_URL || 'https://superapis--sofascore.apify.actor'
let disabledUntil = 0

async function request<T>(path: string, params: Record<string, any> = {}): Promise<T> {
  if (Date.now() < disabledUntil) {
    throw new Error('SofaScore API temporarily disabled after a 403 response')
  }
  const url = new URL(`${BASE_URL}${path}`)
  const search = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) search.append(key, String(item))
      }
    } else {
      search.append(key, String(value))
    }
  }

  const token = process.env.APYI_API_TOKEN || process.env.APIFY_API_TOKEN
  if (token) {
    search.append('token', token)
  }

  const queryString = search.toString()
  if (queryString) {
    url.search = queryString
  }

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(300000) })
  if (!response.ok) {
    if (response.status === 403) disabledUntil = Date.now() + 10 * 60 * 1000
    throw new Error(`SofaScore API request failed: ${response.status} ${response.statusText}`)
  }
  return response.json() as Promise<T>
}

export async function getSofaScoreSports(): Promise<any[]> {
  return request<any[]>('/v1/general/sports')
}

export async function getSofaScoreMatches(params: Record<string, any> = {}): Promise<any[]> {
  return request<any[]>('/v1/match/list', params)
}

export async function getSofaScoreMatchDetails(matchId: number): Promise<any> {
  return request<any>('/v1/match/details', { match_id: matchId })
}

export async function getSofaScoreMatchStatistics(matchId: number): Promise<any[]> {
  return request<any[]>('/v1/match/statistics', { match_id: matchId })
}

export async function getSofaScoreMatchLineups(matchId: number): Promise<any> {
  return request<any>('/v1/match/lineups', { match_id: matchId })
}

export async function getSofaScoreTeamDetails(teamId: number): Promise<any> {
  return request<any>('/v1/team/details', { team_id: teamId })
}

export async function getSofaScoreTeamPlayers(teamId: number): Promise<any> {
  return request<any>('/v1/team/players', { team_id: teamId })
}

export async function getSofaScoreTeamStatistics(teamId: number, uniqueTournamentId: number, seasonId: number): Promise<any> {
  return request<any>('/v1/team/statistics', { team_id: teamId, unique_tournament_id: uniqueTournamentId, season_id: seasonId })
}

export async function getSofaScoreTeamTopPlayers(teamId: number, uniqueTournamentId: number, seasonId: number): Promise<any> {
  return request<any>('/v1/team/statistics/top-players', { team_id: teamId, unique_tournament_id: uniqueTournamentId, season_id: seasonId })
}

export async function getSofaScoreStandings(uniqueTournamentId: number, seasonId: number): Promise<any[]> {
  return request<any[]>('/v1/unique-tournament/season/standings', { unique_tournament_id: uniqueTournamentId, season_id: seasonId })
}

