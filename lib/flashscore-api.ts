/**
 * FlashScore SuperAPI client.
 *
 * Uses the same Apify token as the SofaScore SuperAPI.
 */

const BASE_URL = process.env.FLASHSCORE_API_BASE_URL || 'https://superapis--flashscore.apify.actor'
let disabledUntil = 0

async function request<T>(path: string, params: Record<string, any> = {}): Promise<T> {
  if (Date.now() < disabledUntil) {
    throw new Error('FlashScore API temporarily disabled after a 403 response')
  }
  const url = new URL(`${BASE_URL}${path}`)
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) search.append(key, String(value))
  }
  const token = process.env.APYI_API_TOKEN || process.env.APIFY_API_TOKEN
  if (token) search.append('token', token)
  const query = search.toString()
  if (query) url.search = query

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(300000) })
  if (!response.ok) {
    if (response.status === 403) disabledUntil = Date.now() + 10 * 60 * 1000
    throw new Error(`FlashScore API request failed: ${response.status} ${response.statusText}`)
  }
  return response.json() as Promise<T>
}

export async function getFlashScoreMatches(sportId: number, day: number): Promise<any[]> {
  return request<any[]>('/v2/matches/list', { sport_id: sportId, day })
}

export async function getFlashScoreMatchStats(matchId: string): Promise<any> {
  return request<any>('/v2/matches/match/stats', { match_id: matchId })
}

export async function getFlashScoreLineups(matchId: string): Promise<any[]> {
  return request<any[]>('/v2/matches/match/lineups', { match_id: matchId })
}

export async function getFlashScoreH2H(matchId: string): Promise<any[]> {
  return request<any[]>('/v2/matches/h2h', { match_id: matchId })
}

export async function getFlashScorePrediction(matchId: string): Promise<any> {
  return request<any>('/v2/matches/match/prediction', { match_id: matchId })
}
