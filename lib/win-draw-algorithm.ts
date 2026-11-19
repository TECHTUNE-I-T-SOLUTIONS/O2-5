// Legacy entry point. The Win/Draw market now uses the shared Poisson model
// implemented in the enhanced algorithm so every call path produces the same result.
export {
  calculateWinDrawPredictions,
  processAllWinDrawPredictions
} from './win-draw-algorithm-enhanced'
