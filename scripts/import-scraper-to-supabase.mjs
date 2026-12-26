import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'

const envPath = path.resolve('D:/Codes/O2-5/.env.local')
for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const line = raw.trim()
  const m = line.match(/^([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"??/)
  if (m) process.env[m[1]] = m[2].trim()
}

const input = process.argv[2] || 'C:/Users/PRINCE TECHTUNE/AppData/Local/Temp/scraper-export.jsonl'
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

const events = fs.readFileSync(input, 'utf8').trim().split('\n').map(l => JSON.parse(l))

const teams = new Map()
const competitions = new Map()
const matches = []

for (const e of events) {
  const hid = e.participants.home.id
  const aid = e.participants.away.id
  if (!teams.has(hid)) teams.set(hid, { id: hid, name: e.participants.home.name, short_name: null, last_updated: new Date().toISOString() })
  if (!teams.has(aid)) teams.set(aid, { id: aid, name: e.participants.away.name, short_name: null, last_updated: new Date().toISOString() })
  const cid = e.tournament_id ?? null
  if (cid != null && !competitions.has(cid)) competitions.set(cid, { id: cid, name: `Tournament ${cid}`, last_updated: new Date().toISOString() })
  matches.push({
    id: e.id,
    competition_id: cid,
    season_year: e.season_id ?? null,
    utc_date: e.start_utc,
    status: e.status?.class ?? e.status?.type ?? null,
    matchday: e.round?.number ?? null,
    stage: e.stage?.name ?? null,
    group_name: null,
    last_updated: new Date().toISOString(),
    home_team_id: hid,
    away_team_id: aid,
    score_fulltime_home: e.score?.home ?? null,
    score_fulltime_away: e.score?.away ?? null,
    winner: e.winner ?? null,
    updated_at: new Date().toISOString()
  })
}

async function run() {
  if (competitions.size) {
    const { error } = await supabase.from('fd_competitions').upsert([...competitions.values()], { onConflict: 'id' })
    if (error) throw new Error('competitions: ' + error.message)
  }
  if (teams.size) {
    const { error } = await supabase.from('fd_teams').upsert([...teams.values()], { onConflict: 'id' })
    if (error) throw new Error('teams: ' + error.message)
  }
  const chunk = 500
  for (let i = 0; i < matches.length; i += chunk) {
    const { error } = await supabase.from('fd_matches').upsert(matches.slice(i, i + chunk), { onConflict: 'id' })
    if (error) throw new Error('matches: ' + error.message)
  }
  console.log(`Imported: competitions=${competitions.size} teams=${teams.size} matches=${matches.length}`)
}
run().catch(e => { console.error(e.message); process.exit(1) })
