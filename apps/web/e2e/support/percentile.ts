/** Percentil por rango más cercano: el valor que no superan el `p` % de las medidas. */
export const percentile = (values: readonly number[], p: number) =>
  values.toSorted((a, b) => a - b)[Math.ceil((values.length * p) / 100) - 1]!;
