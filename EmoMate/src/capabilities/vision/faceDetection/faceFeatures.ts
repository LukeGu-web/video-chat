/**
 * Face feature calculation utilities
 * Extract facial features for emotion detection
 */

/**
 * Calculate average eye open probability
 * Worklet function - can be called in frame processor
 *
 * @param leftEyeProb - Left eye open probability (0-1)
 * @param rightEyeProb - Right eye open probability (0-1)
 * @returns Average eye open probability (0-1)
 */
export const calculateAvgEyeOpen = (
  leftEyeProb: number | null | undefined,
  rightEyeProb: number | null | undefined
): number => {
  'worklet';

  const left = leftEyeProb ?? 0.5; // Default to half-open if not available
  const right = rightEyeProb ?? 0.5;

  return (left + right) / 2;
};
