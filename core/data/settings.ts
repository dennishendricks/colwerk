// Settings the user chooses once (settings dialog), stored in `settings.json` in the data directory
import { HISTORY_LIMIT, HISTORY_LIMITS } from './history.ts'
import { type MaskRule, parseMaskRules } from '../mcp/masking.ts'
import {
  csvDelimiters,
  csvEncodings,
  csvEscapes,
  type CsvOptions,
  csvQuotes,
  defaultCsvOptions,
} from '../values/model.ts'

export const sqlCases = ['preserve', 'upper', 'lower'] as const
export const sqlIndents = ['spaces4', 'spaces2', 'tab'] as const
export const sqlLogicalNewlines = ['before', 'after'] as const
export const sqlCommas = ['leading', 'trailing'] as const
export const sqlExpressionWidths = { min: 20, max: 1000 } as const
export const queryRowLimits = { min: 1, max: 100_000 } as const
export const queryTimeouts = { min: 1, max: 86_400 } as const
export const notifyAfterSeconds = { min: 1, max: 3600 } as const

/** Options of Format SQL (app/utils/sql-format.ts); most are passed on to sql-formatter. */
export interface SqlFormatOptions {
  keywordCase: (typeof sqlCases)[number]
  functionCase: (typeof sqlCases)[number]
  dataTypeCase: (typeof sqlCases)[number]
  identifierCase: (typeof sqlCases)[number]
  indent: (typeof sqlIndents)[number]
  logicalOperatorNewline: (typeof sqlLogicalNewlines)[number]
  /** Parenthesized expressions up to this length stay on one line. */
  expressionWidth: number
  commas: (typeof sqlCommas)[number]
  /** `<>` becomes `!=`. */
  bangNotEqual: boolean
}

export const defaultSqlFormatOptions: SqlFormatOptions = {
  keywordCase: 'preserve',
  functionCase: 'preserve',
  dataTypeCase: 'preserve',
  identifierCase: 'preserve',
  indent: 'spaces4',
  logicalOperatorNewline: 'before',
  expressionWidth: 200,
  commas: 'leading',
  bangNotEqual: true,
}

/** Whitespace the editor makes visible: none, only at line ends, or all of it. */
export const editorWhitespaces = ['none', 'trailing', 'all'] as const

/** Defaults of the SQL editor: its checks, what it highlights, and the row limit and timeout (s) of new tabs. */
export interface EditorOptions {
  lintNames: boolean
  lintWrites: boolean
  whitespace: (typeof editorWhitespaces)[number]
  /** Long lines continue on the next row instead of scrolling sideways. */
  wrapLines: boolean
  /** Other occurrences of the selected word. */
  selectionMatches: boolean
  /** Info on tables and columns under the pointer. */
  hoverInfo: boolean
  rowLimit: number
  timeout: number
  /** System notification when a query of a tab out of view (or of a window in the background) finishes. */
  notify: boolean
  /** Only for queries that ran at least this many seconds. */
  notifyAfter: number
}

export const defaultEditorOptions: EditorOptions = {
  lintNames: true,
  lintWrites: true,
  whitespace: 'none',
  wrapLines: false,
  selectionMatches: true,
  hoverInfo: true,
  rowLimit: 200,
  timeout: 60,
  notify: true,
  notifyAfter: 10,
}

export const dateFormats = ['iso', 'locale', 'custom'] as const
export const displayTimeZones = ['utc', 'local'] as const
export const numberFormats = ['plain', 'locale'] as const
export const nullDisplays = ['italic', 'empty', 'custom'] as const
export const gridDensities = ['normal', 'compact'] as const
export const fixedDecimals = { min: 0, max: 10 } as const
/** Longest custom pattern or NULL text. */
export const DISPLAY_TEXT_MAX = 40

/** How the result grid shows values and rows; display only, the values themselves stay as they are. */
export interface DisplayOptions {
  dateFormat: (typeof dateFormats)[number]
  /** Patterns of `dateFormat: 'custom'` (app/utils/cell-display.ts). */
  datePattern: string
  timePattern: string
  timestampPattern: string
  /** Time zone of timestamps with a time zone (or offset). */
  timeZone: (typeof displayTimeZones)[number]
  numberFormat: (typeof numberFormats)[number]
  /** Fixed decimal places of floating point and decimal values; `null` keeps them as they are. */
  decimals: number | null
  nullDisplay: (typeof nullDisplays)[number]
  nullText: string
  zebra: boolean
  density: (typeof gridDensities)[number]
}

export const defaultDisplayOptions: DisplayOptions = {
  dateFormat: 'iso',
  datePattern: 'yyyy-MM-dd',
  timePattern: 'HH:mm:ss',
  timestampPattern: 'yyyy-MM-dd HH:mm:ss',
  timeZone: 'utc',
  numberFormat: 'plain',
  decimals: null,
  nullDisplay: 'italic',
  nullText: '<null>',
  zebra: true,
  density: 'normal',
}

/** Tailwind palettes the colors can use: shade 700 of each reaches 4.5:1 on white, shade 300 on the dark backgrounds. */
export const accentPalettes = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
] as const
/** Gray palettes for backgrounds, text and comments; Tailwind's `olive` misses 4.5:1 for muted text on white. */
export const neutralPalettes = ['slate', 'gray', 'zinc', 'neutral', 'stone', 'mauve', 'mist', 'taupe'] as const
/** `brand` is Colwerk's own palette (app/assets/css/main.css). */
export const primaryPalettes = ['brand', ...accentPalettes] as const

type AccentPalette = (typeof accentPalettes)[number]

/** Palettes of the UI and the SQL highlighting; Nuxt UI derives the shades of both color modes (app/plugins/colors.ts). */
export interface ColorOptions {
  primary: (typeof primaryPalettes)[number]
  neutral: (typeof neutralPalettes)[number]
  keyword: AccentPalette
  string: AccentPalette
  number: AccentPalette
  type: AccentPalette
}

export const defaultColorOptions: ColorOptions = {
  primary: 'brand',
  neutral: 'stone',
  keyword: 'violet',
  string: 'green',
  number: 'orange',
  type: 'sky',
}

export interface Settings {
  editor: EditorOptions
  colors: ColorOptions
  display: DisplayOptions
  csv: CsvOptions
  sqlFormat: SqlFormatOptions
  /** PII masking of exports and MCP answers (core/mcp/masking.ts). */
  masking: { rules: readonly MaskRule[] }
  /** Number of queries the history keeps. */
  history: { limit: number }
  /** Desktop app: download updates in the background and install them at the next start (app/utils/update.ts). */
  updates: { automatic: boolean }
}

/** The changed keys of a save: per section only the keys that changed (arrays such as the mask rules as a whole). */
export type SettingsPatch = { [K in keyof Settings]?: Partial<Settings[K]> }

export const defaultSettings: Settings = {
  editor: defaultEditorOptions,
  colors: defaultColorOptions,
  display: defaultDisplayOptions,
  csv: defaultCsvOptions,
  sqlFormat: defaultSqlFormatOptions,
  masking: { rules: parseMaskRules(undefined) },
  history: { limit: HISTORY_LIMIT },
  updates: { automatic: true },
}

const pick = <T>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)
const int = (value: unknown, range: { min: number; max: number }, fallback: number) =>
  Number.isInteger(value) && (value as number) >= range.min && (value as number) <= range.max
    ? (value as number)
    : fallback

const text = (value: unknown, fallback: string) =>
  typeof value === 'string' && value.length > 0 && value.length <= DISPLAY_TEXT_MAX ? value : fallback

const section = (value: unknown, key: string) =>
  ((value as Record<string, unknown> | null)?.[key] ?? {}) as Record<string, unknown>

/** The known settings of `value`; missing or invalid ones get their default. */
export function parseSettings(value: unknown): Settings {
  const csv = section(value, 'csv')
  const d = defaultCsvOptions
  const sql = section(value, 'sqlFormat')
  const s = defaultSqlFormatOptions
  const width = sql.expressionWidth
  const limit = section(value, 'history').limit
  const editor = section(value, 'editor')
  const e = defaultEditorOptions
  const colors = section(value, 'colors')
  const c = defaultColorOptions
  const display = section(value, 'display')
  const v = defaultDisplayOptions
  return {
    editor: {
      lintNames: bool(editor.lintNames, e.lintNames),
      lintWrites: bool(editor.lintWrites, e.lintWrites),
      whitespace: pick(editorWhitespaces, editor.whitespace, e.whitespace),
      wrapLines: bool(editor.wrapLines, e.wrapLines),
      selectionMatches: bool(editor.selectionMatches, e.selectionMatches),
      hoverInfo: bool(editor.hoverInfo, e.hoverInfo),
      rowLimit: int(editor.rowLimit, queryRowLimits, e.rowLimit),
      timeout: int(editor.timeout, queryTimeouts, e.timeout),
      notify: bool(editor.notify, e.notify),
      notifyAfter: int(editor.notifyAfter, notifyAfterSeconds, e.notifyAfter),
    },
    colors: {
      primary: pick(primaryPalettes, colors.primary, c.primary),
      neutral: pick(neutralPalettes, colors.neutral, c.neutral),
      keyword: pick(accentPalettes, colors.keyword, c.keyword),
      string: pick(accentPalettes, colors.string, c.string),
      number: pick(accentPalettes, colors.number, c.number),
      type: pick(accentPalettes, colors.type, c.type),
    },
    display: {
      dateFormat: pick(dateFormats, display.dateFormat, v.dateFormat),
      datePattern: text(display.datePattern, v.datePattern),
      timePattern: text(display.timePattern, v.timePattern),
      timestampPattern: text(display.timestampPattern, v.timestampPattern),
      timeZone: pick(displayTimeZones, display.timeZone, v.timeZone),
      numberFormat: pick(numberFormats, display.numberFormat, v.numberFormat),
      decimals: display.decimals === null ? null : int(display.decimals, fixedDecimals, v.decimals as never),
      nullDisplay: pick(nullDisplays, display.nullDisplay, v.nullDisplay),
      nullText: text(display.nullText, v.nullText),
      zebra: bool(display.zebra, v.zebra),
      density: pick(gridDensities, display.density, v.density),
    },
    csv: {
      delimiter: pick(csvDelimiters, csv.delimiter, d.delimiter),
      quote: pick(csvQuotes, csv.quote, d.quote),
      escape: pick(csvEscapes, csv.escape, d.escape),
      encoding: pick(csvEncodings, csv.encoding, d.encoding),
      escapeFormulas: bool(csv.escapeFormulas, d.escapeFormulas),
    },
    sqlFormat: {
      keywordCase: pick(sqlCases, sql.keywordCase, s.keywordCase),
      functionCase: pick(sqlCases, sql.functionCase, s.functionCase),
      dataTypeCase: pick(sqlCases, sql.dataTypeCase, s.dataTypeCase),
      identifierCase: pick(sqlCases, sql.identifierCase, s.identifierCase),
      indent: pick(sqlIndents, sql.indent, s.indent),
      logicalOperatorNewline: pick(sqlLogicalNewlines, sql.logicalOperatorNewline, s.logicalOperatorNewline),
      expressionWidth:
        Number.isInteger(width) &&
        (width as number) >= sqlExpressionWidths.min &&
        (width as number) <= sqlExpressionWidths.max
          ? (width as number)
          : s.expressionWidth,
      commas: pick(sqlCommas, sql.commas, s.commas),
      bangNotEqual: typeof sql.bangNotEqual === 'boolean' ? sql.bangNotEqual : s.bangNotEqual,
    },
    masking: { rules: parseMaskRules(section(value, 'masking').rules) },
    history: {
      limit:
        Number.isInteger(limit) && (limit as number) >= HISTORY_LIMITS.min && (limit as number) <= HISTORY_LIMITS.max
          ? (limit as number)
          : HISTORY_LIMIT,
    },
    updates: { automatic: bool(section(value, 'updates').automatic, defaultSettings.updates.automatic) },
  }
}

/** `current` with the keys of `patch` replaced section by section, so a save keeps what other windows changed. */
export function mergeSettings(current: Settings, patch: unknown): Settings {
  return parseSettings(
    Object.fromEntries(Object.entries(current).map(([key, value]) => [key, { ...value, ...section(patch, key) }])),
  )
}
