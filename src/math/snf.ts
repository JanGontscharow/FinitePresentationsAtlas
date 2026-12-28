export function bigAbs(x: bigint): bigint {
  return x < 0n ? -x : x;
}

export function bigGcd(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export interface SnfWithTransformResult {
  /** Positive diagonal invariant factors d_1 | d_2 | ... | d_s. */
  diag: bigint[];
  /**
   * Unimodular n x n right-transform matrix V such that U * M * V = D.
   * Row j of V gives the image of generator x_j in Z/d_1 x ... x Z/d_s x Z^{n-s}.
   */
  V: bigint[][];
}

/**
 * Computes the Smith Normal Form invariant factors of an m x n integer matrix
 * together with the unimodular column-transform matrix V (U * M * V = D).
 */
export function smithNormalFormWithTransform(
  matrix: bigint[][],
  numCols?: number
): SnfWithTransformResult {
  const m = matrix.length;
  const n = numCols ?? (m === 0 ? 0 : matrix[0].length);
  const V: bigint[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<bigint>(n).fill(0n);
    row[i] = 1n;
    return row;
  });

  if (m === 0 || n === 0) {
    return { diag: [], V };
  }

  const A = matrix.map((row) => row.slice());
  let row = 0;
  let col = 0;
  const diag: bigint[] = [];

  const swapCols = (c1: number, c2: number): void => {
    if (c1 === c2) return;
    for (let i = 0; i < m; i++) {
      const tmp = A[i][c1];
      A[i][c1] = A[i][c2];
      A[i][c2] = tmp;
    }
    for (let i = 0; i < n; i++) {
      const tmp = V[i][c1];
      V[i][c1] = V[i][c2];
      V[i][c2] = tmp;
    }
  };

  while (row < m && col < n) {
    let bestR = -1;
    let bestC = -1;
    let bestVal = 0n;

    for (let i = row; i < m; i++) {
      for (let j = col; j < n; j++) {
        const val = bigAbs(A[i][j]);
        if (val > 0n && (bestR === -1 || val < bestVal)) {
          bestVal = val;
          bestR = i;
          bestC = j;
          if (bestVal === 1n) break;
        }
      }
      if (bestVal === 1n) break;
    }

    if (bestR === -1) break;

    if (bestR !== row) {
      const tmp = A[row];
      A[row] = A[bestR];
      A[bestR] = tmp;
    }
    if (bestC !== col) {
      swapCols(col, bestC);
    }
    if (A[row][col] < 0n) {
      for (let j = col; j < n; j++) A[row][j] = -A[row][j];
    }

    let changed = true;
    while (changed) {
      changed = false;
      const pivot = A[row][col];

      for (let i = row + 1; i < m; i++) {
        if (A[i][col] !== 0n) {
          const q = A[i][col] / pivot;
          const rowA = A[row];
          const curA = A[i];
          for (let j = col; j < n; j++) {
            const rv = rowA[j];
            if (rv !== 0n) curA[j] -= q * rv;
          }
          if (A[i][col] !== 0n) {
            const tmp = A[row];
            A[row] = A[i];
            A[i] = tmp;
            if (A[row][col] < 0n) {
              for (let j = col; j < n; j++) A[row][j] = -A[row][j];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      for (let j = col + 1; j < n; j++) {
        if (A[row][j] !== 0n) {
          const q = A[row][j] / pivot;
          for (let i = row; i < m; i++) {
            const cVal = A[i][col];
            if (cVal !== 0n) A[i][j] -= q * cVal;
          }
          for (let i = 0; i < n; i++) {
            const vVal = V[i][col];
            if (vVal !== 0n) V[i][j] -= q * vVal;
          }
          if (A[row][j] !== 0n) {
            swapCols(col, j);
            if (A[row][col] < 0n) {
              for (let k = col; k < n; k++) A[row][k] = -A[row][k];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      if (pivot > 1n) {
        outer: for (let i = row + 1; i < m; i++) {
          for (let j = col + 1; j < n; j++) {
            if (A[i][j] % pivot !== 0n) {
              for (let k = col; k < n; k++) {
                A[row][k] += A[i][k];
              }
              changed = true;
              break outer;
            }
          }
        }
      }
    }

    diag.push(bigAbs(A[row][col]));
    row++;
    col++;
  }

  return { diag, V };
}

/**
 * Computes the Smith Normal Form invariant factors of an m x n integer matrix using BigInt.
 * Returns the list of positive diagonal entries d_1 | d_2 | ... | d_s.
 */
export function smithNormalFormDiagonal(matrix: bigint[][]): bigint[] {
  const m = matrix.length;
  const n = m === 0 ? 0 : matrix[0].length;
  if (m === 0 || n === 0) return [];

  const A = matrix.map((row) => row.slice());
  let row = 0;
  let col = 0;
  const diag: bigint[] = [];

  while (row < m && col < n) {
    let bestR = -1;
    let bestC = -1;
    let bestVal = 0n;

    for (let i = row; i < m; i++) {
      for (let j = col; j < n; j++) {
        const val = bigAbs(A[i][j]);
        if (val > 0n && (bestR === -1 || val < bestVal)) {
          bestVal = val;
          bestR = i;
          bestC = j;
          if (bestVal === 1n) break;
        }
      }
      if (bestVal === 1n) break;
    }

    if (bestR === -1) break;

    if (bestR !== row) {
      const tmp = A[row];
      A[row] = A[bestR];
      A[bestR] = tmp;
    }
    if (bestC !== col) {
      for (let i = 0; i < m; i++) {
        const tmp = A[i][col];
        A[i][col] = A[i][bestC];
        A[i][bestC] = tmp;
      }
    }
    if (A[row][col] < 0n) {
      for (let j = col; j < n; j++) A[row][j] = -A[row][j];
    }

    let changed = true;
    while (changed) {
      changed = false;
      const pivot = A[row][col];

      for (let i = row + 1; i < m; i++) {
        if (A[i][col] !== 0n) {
          const q = A[i][col] / pivot;
          const rowA = A[row];
          const curA = A[i];
          for (let j = col; j < n; j++) {
            const rv = rowA[j];
            if (rv !== 0n) curA[j] -= q * rv;
          }
          if (A[i][col] !== 0n) {
            const tmp = A[row];
            A[row] = A[i];
            A[i] = tmp;
            if (A[row][col] < 0n) {
              for (let j = col; j < n; j++) A[row][j] = -A[row][j];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      for (let j = col + 1; j < n; j++) {
        if (A[row][j] !== 0n) {
          const q = A[row][j] / pivot;
          for (let i = row; i < m; i++) {
            const cVal = A[i][col];
            if (cVal !== 0n) A[i][j] -= q * cVal;
          }
          if (A[row][j] !== 0n) {
            for (let i = 0; i < m; i++) {
              const tmp = A[i][col];
              A[i][col] = A[i][j];
              A[i][j] = tmp;
            }
            if (A[row][col] < 0n) {
              for (let k = col; k < n; k++) A[row][k] = -A[row][k];
            }
            changed = true;
            break;
          }
        }
      }
      if (changed) continue;

      if (pivot > 1n) {
        outer: for (let i = row + 1; i < m; i++) {
          for (let j = col + 1; j < n; j++) {
            if (A[i][j] % pivot !== 0n) {
              for (let k = col; k < n; k++) {
                A[row][k] += A[i][k];
              }
              changed = true;
              break outer;
            }
          }
        }
      }
    }

    diag.push(bigAbs(A[row][col]));
    row++;
    col++;
  }

  return diag;
}

export function formatAbelianGroup(
  freeRank: number,
  torsionFactors: readonly bigint[]
): string {
  const parts: string[] = [];
  if (freeRank === 1) parts.push('Z');
  else if (freeRank > 1) parts.push(`Z^${freeRank}`);
  for (const d of torsionFactors) {
    if (d > 1n) parts.push(`Z/${d.toString()}Z`);
  }
  return parts.length === 0 ? '0' : parts.join(' x ');
}
