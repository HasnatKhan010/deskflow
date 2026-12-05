/** Rejects if `promise` has not settled within `ms`, so no request can hang on a dead dependency. */
export function withTimeout(promise, ms, label = 'operation') {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
