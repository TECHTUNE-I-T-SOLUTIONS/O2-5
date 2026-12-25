import { after, NextResponse } from 'next/server'
import { runSofaScoreSyncAndPredictions } from '@/lib/prediction-runner'

const CRON_SECRET = process.env.CRON_SECRET || 'default_secret_change_in_production'

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  after(async () => {
    try {
      await runSofaScoreSyncAndPredictions()
    } catch (error) {
      console.error('[CRON] Background daily sync error:', error)
    }
  })

  return NextResponse.json({
    success: true,
    message: 'SofaScore sync and predictions started in background',
    timestamp: new Date().toISOString()
  })
}
