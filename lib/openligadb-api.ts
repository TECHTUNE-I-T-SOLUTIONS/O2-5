/**
 * OpenLigaDB public API client.
 *
 * Base URL defaults to https://api.openligadb.de. No authentication is
 * required. All endpoints are GET requests with path parameters.
 */

const BASE_URL = process.env.OPENLIGADB_API_BASE_URL || 'https://api.openligadb.de'

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) {
    throw new Error(`OpenLigaDB request failed: ${response.status} ${response.statusText}`)
  }
  return response.json() as Promise<T>
}

let leaguesCache: { at: number; value: any[] } | null = null

export async function getOpenLigaDbLeagues(): Promise<any[]> {
  if (leaguesCache && Date.now() - leaguesCache.at < 5 * 60 * 1000) return leaguesCache.value
  const value = await request<any[]>('/getavailableleagues')
  leaguesCache = { at: Date.now(), value }
  return value
}

export async function getOpenLigaDbMatchData(shortcut: string, season: string | number): Promise<any[]> {
  return request<any[]>(`/getmatchdata/${shortcut}/${season}`)
}

export async function getOpenLigaDbTable(shortcut: string, season: string | number): Promise<any[]> {
  return request<any[]>(`/getbltable/${shortcut}/${season}`)
}

export function openLigaDbFinalScore(match: any): { home: number | null; away: number | null } | null {
  const final = (match?.matchResults ?? []).find((r: any) => r?.resultTypeKind === 'After90Minutes')
  if (!final) return null
  return { home: final.pointsTeam1 ?? null, away: final.pointsTeam2 ?? null }
}

export function openLigaDbMatchTeams(match: any): { home: string; away: string } | null {
  const home = match?.team1?.teamName
  const away = match?.team2?.teamName
  if (!home || !away) return null
  return { home, away }
}

export async function findOpenLigaDbLeague(competitionName: string): Promise<any | null> {
  const leagues = await getOpenLigaDbLeagues()
  const tokens = String(competitionName ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/) 
    .filter((t: string) => t.length >= 4)
  if (tokens.length === 0) return null
  return leagues.find((l: any) => {
    const name = normalize(l?.leagueName)
    return tokens.some((t: string) => name.includes(t))
  }) ?? null
}

function normalize(value: any): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}
