import { after, NextResponse } from 'next/server'
import { runSofaScoreSyncAndPredictions } from '@/lib/prediction-runner'

export async function POST(request: Request) {
  const { searchParams } = new URL(request.url)
  const dateParam = searchParams.get('date') || undefined
  const targetDate = dateParam ? new Date(dateParam) : undefined

  if (targetDate && Number.isNaN(targetDate.getTime())) {
    return NextResponse.json({ success: false, error: 'Invalid date' }, { status: 400 })
  }

  // Keep the HTTP response fast: sync and predictions run after it is sent.
  after(async () => {
    try {
      await runSofaScoreSyncAndPredictions(targetDate)
    } catch (error) {
      console.error('[CRON] Background sync/prediction error:', error)
    }
  })

  return NextResponse.json({
    success: true,
    message: 'SofaScore sync and predictions started in background',
    triggeredAt: new Date().toISOString(),
    ...(targetDate ? { forDate: targetDate.toISOString().split('T')[0] } : {})
  })
}

export async function GET(request: Request) {
  return POST(request)
}
