// Legacy entry point. The BTTS market now uses the shared Poisson model
// implemented in the enhanced algorithm so every call path produces the same result.
export { calculateGGPredictions, processAllGGPredictions } from './gg-algorithm-enhanced'
