// Progress of exports and imports, shared by the server that measures it and the views that show it

/** How far a transfer is; without `total` its end is not known. */
export interface TransferProgress {
  done: number
  total?: number
  unit: 'rows' | 'bytes'
}

export interface ExportProgress extends TransferProgress {
  /** Size of the file so far. */
  bytes: number
  elapsedMs: number
}

/** The part done, 0 to 1; undefined if the total is unknown or was an estimate already passed. */
export function fraction({ done, total }: TransferProgress): number | undefined {
  return total && done <= total ? done / total : undefined
}
