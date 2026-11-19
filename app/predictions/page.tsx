'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import PredictionsList from '@/components/predictions/predictions-list'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { RefreshCw, Calendar } from 'lucide-react'
import { format } from 'date-fns'

const MARKETS = ['OVER_2_5', 'WIN_DRAW', 'GG'] as const
type Market = typeof MARKETS[number]

const getNigerianDate = () => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10)

const addDays = (dateStr: string, days: number) => {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

async function jsonOrThrow(url: string, init?: RequestInit) {
  const response = await fetch(url, init)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}

export default function PredictionsPage() {
  const [over25Predictions, setOver25Predictions] = useState<any[]>([])
  const [winDrawPredictions, setWinDrawPredictions] = useState<any[]>([])
  const [ggPredictions, setGgPredictions] = useState<any[]>([])
  const [dataLoading, setDataLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')

  const currentNigerianDate = getNigerianDate()
  const [selectedDate, setSelectedDate] = useState(currentNigerianDate)
  const maxSelectableDate = addDays(currentNigerianDate, 7)

  const loadPredictions = useCallback(async (signal?: AbortSignal) => {
    setDataLoading(true)
    try {
      const results = await Promise.all(MARKETS.map(type =>
        jsonOrThrow(`/api/predictions?limit=100&type=${type}&date=${selectedDate}`, { signal })
      ))
      if (signal?.aborted) return
      if (!results.every(Array.isArray)) throw new Error('Prediction API returned invalid data')
      setOver25Predictions(results[0])
      setWinDrawPredictions(results[1])
      setGgPredictions(results[2])
      setMessage('')
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        setOver25Predictions([])
        setWinDrawPredictions([])
        setGgPredictions([])
        setMessage(`✗ Could not load predictions: ${(error as Error).message}`)
      }
    } finally {
      if (!signal?.aborted) setDataLoading(false)
    }
  }, [selectedDate])

  useEffect(() => {
    const controller = new AbortController()
    loadPredictions(controller.signal)
    return () => controller.abort()
  }, [loadPredictions])

  const runPredictions = async () => {
    setRunning(true)
    setMessage(`🔄 Calculating all three markets for ${selectedDate}...`)
    try {
      const data = await jsonOrThrow('/api/predictions/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: selectedDate,
          days: 1,
          predictionTypes: MARKETS,
          force: true
        })
      })

      const dayResults = data.results?.[selectedDate] || {}
      const summary = MARKETS.map((type: Market) => {
        const result = dayResults[type]
        if (!result || result.error) return `${type}: error`
        return `${type}: ${result.processed} updated, ${result.failed} failed`
      }).join(' · ')

      setMessage(`✓ ${data.from || selectedDate}: ${summary}`)
      await loadPredictions()
    } catch (error) {
      setMessage(`✗ Failed: ${(error as Error).message}`)
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <Header />
      <main className="min-h-screen bg-background py-8 sm:py-12">
        <div className="max-w-7xl mx-auto px-4">
          <div className="mb-8 sm:mb-12 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1">
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold mb-2 text-accent">Algorithm Predictions</h1>
              <p className="text-sm text-muted-foreground">
                Probabilities from completed match data using a Poisson outcome model. No simulated player availability.
              </p>
              <div className="flex items-center gap-2 mt-2 text-xs sm:text-sm text-muted-foreground">
                <Calendar className="h-3 w-3 sm:h-4 sm:w-4" />
                <span className="truncate">{format(new Date(`${currentNigerianDate}T00:00:00Z`), 'EEEE, MMMM d, yyyy')} (Nigerian Time)</span>
                <label className="text-muted-foreground sm:ml-4">View/run for</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  min={currentNigerianDate}
                  max={maxSelectableDate}
                  className="border border-input bg-background rounded-md px-2 py-1 text-sm"
                />
              </div>
            </div>
            <div className="flex flex-col items-end gap-3 w-full sm:w-auto">
              <Button
                onClick={runPredictions}
                disabled={running || dataLoading}
                className="bg-accent text-accent-foreground hover:bg-accent/90 w-full sm:w-auto min-w-[180px]"
              >
                {running ? (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    Calculating...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Generate for {selectedDate}
                  </>
                )}
              </Button>
              {message && (
                <div className={`text-[10px] sm:text-xs max-w-full sm:max-w-xs text-right px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg ${
                  message.startsWith('✓')
                    ? 'bg-green-500/10 text-green-500 border border-green-500/20'
                    : message.startsWith('✗')
                      ? 'bg-red-500/10 text-red-500 border border-red-500/20'
                      : 'bg-accent/10 text-accent border border-accent/20'
                }`}>
                  <span className="block">{message}</span>
                </div>
              )}
            </div>
          </div>

          {dataLoading ? (
            <div className="py-16 sm:py-20 text-center">
              <RefreshCw className="h-6 w-6 sm:h-8 sm:w-8 text-accent animate-spin mx-auto mb-4" />
              <p className="text-sm text-muted-foreground">Loading predictions...</p>
            </div>
          ) : (
            <Tabs defaultValue="over25" className="w-full">
              <TabsList className="grid w-full grid-cols-3 mb-6 sm:mb-8">
                <TabsTrigger value="over25" className="text-xs sm:text-sm">Over 2.5 Goals</TabsTrigger>
                <TabsTrigger value="windraw" className="text-xs sm:text-sm">Win/Draw</TabsTrigger>
                <TabsTrigger value="gg" className="text-xs sm:text-sm">Both Teams to Score</TabsTrigger>
              </TabsList>

              <TabsContent value="over25">
                <div className="mb-4 sm:mb-6">
                  <h2 className="text-lg sm:text-xl md:text-2xl font-bold mb-2">Over 2.5 Goals Predictions</h2>
                  <p className="text-xs sm:text-sm text-muted-foreground">{over25Predictions.length} matches · model probability of 3+ goals.</p>
                </div>
                <PredictionsList
                  initialPredictions={over25Predictions}
                  predictionType="OVER_2_5"
                  date={selectedDate}
                />
              </TabsContent>

              <TabsContent value="windraw">
                <div className="mb-4 sm:mb-6">
                  <h2 className="text-lg sm:text-xl md:text-2xl font-bold mb-2">Win/Draw Predictions</h2>
                  <p className="text-xs sm:text-sm text-muted-foreground">{winDrawPredictions.length} matches · strongest win-or-draw side from the same goal model.</p>
                </div>
                <PredictionsList
                  initialPredictions={winDrawPredictions}
                  predictionType="WIN_DRAW"
                  date={selectedDate}
                />
              </TabsContent>

              <TabsContent value="gg">
                <div className="mb-4 sm:mb-6">
                  <h2 className="text-lg sm:text-xl md:text-2xl font-bold mb-2">Both Teams to Score (GG)</h2>
                  <p className="text-xs sm:text-sm text-muted-foreground">{ggPredictions.length} matches · model probability that both teams score.</p>
                </div>
                <PredictionsList
                  initialPredictions={ggPredictions}
                  predictionType="GG"
                  date={selectedDate}
                />
              </TabsContent>
            </Tabs>
          )}
        </div>
      </main>
      <Footer />
    </>
  )
}
