// Progress of exports and imports: the model shared with the server, and sizes as text
export { type ExportProgress, fraction, type TransferProgress } from '../../core/transfer/progress.ts'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

/** "512 B", "1.5 MB" (decimal units), in the notation of `locale`. */
export function formatBytes(bytes: number, locale: string): string {
  let unit = 0
  while (bytes >= 1000 && unit < UNITS.length - 1) {
    bytes /= 1000
    unit++
  }
  return `${bytes.toLocaleString(locale, { maximumFractionDigits: unit ? 1 : 0 })} ${UNITS[unit]}`
}
