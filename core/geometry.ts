import { toHex } from './values.ts'

// Geometries arrive as WKB (DuckDB), EWKB (PostGIS), a 4-byte SRID followed by WKB (MySQL), SpatiaLite BLOBs or
// SQL Server's CLR format (parsed by mssql) and are shown as ISO WKT, with a PostGIS-style `SRID=…;` prefix when
// the value carries an SRID.

const TYPES = [
  '',
  'POINT',
  'LINESTRING',
  'POLYGON',
  'MULTIPOINT',
  'MULTILINESTRING',
  'MULTIPOLYGON',
  'GEOMETRYCOLLECTION',
]
const EWKB_Z = 0x80000000
const EWKB_M = 0x40000000
const EWKB_SRID = 0x20000000

/** WKB or EWKB as WKT; other geometry types (curves, surfaces) and malformed values stay hex. */
export function wkbToText(bytes: Uint8Array, srid = 0): string {
  try {
    return wkb(bytes, srid)
  } catch {
    return toHex(bytes)
  }
}

/** Throws on malformed values. `le`: fixed byte order, the byte before each type is then only a marker. */
function wkb(bytes: Uint8Array, srid: number, le?: boolean): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let o = 0

  function geometry(keyword: boolean): string {
    const marker = view.getUint8(o++)
    const little = le ?? marker === 1
    const u32 = () => ((o += 4), view.getUint32(o - 4, little))
    const f64 = () => ((o += 8), view.getFloat64(o - 8, little))
    let raw = u32()
    // SpatiaLite's compressed lines and polygons: class type + 1,000,000.
    const compressed = le !== undefined && raw >= 1_000_000 && raw < 2_000_000
    if (compressed) raw -= 1_000_000
    if (raw & EWKB_SRID) srid = u32() || srid
    // ISO: type + 1000 (Z), 2000 (M), 3000 (ZM); EWKB: flag bits.
    const iso = Math.floor((raw & 0xffff) / 1000)
    const type = (raw & 0xffff) % 1000
    const z = !!(raw & EWKB_Z) || iso === 1 || iso === 3
    const m = !!(raw & EWKB_M) || iso === 2 || iso === 3
    if (!TYPES[type]) throw new RangeError(`WKB type ${raw}`)
    const coords = () => Array.from({ length: 2 + Number(z) + Number(m) }, f64)
    const coordsText = () => coords().join(' ')
    const list = (item: () => string) => {
      const items = Array.from({ length: u32() }, item)
      return items.length ? `(${items.join(', ')})` : 'EMPTY'
    }
    // Compressed: the first and last vertex in full, the others as float32 deltas of X, Y (and Z) from the vertex
    // before; M stays a double.
    const f32 = () => ((o += 4), view.getFloat32(o - 4, little))
    const points = () => {
      if (!compressed) return list(coordsText)
      const n = u32()
      let prev: number[] = []
      const vertices = Array.from({ length: n }, (_, i) => {
        prev =
          i === 0 || i === n - 1
            ? coords()
            : [...prev.slice(0, 2 + Number(z)).map((v) => v + f32()), ...(m ? [f64()] : [])]
        return prev.join(' ')
      })
      return vertices.length ? `(${vertices.join(', ')})` : 'EMPTY'
    }
    let body: string
    if (type === 1) {
      const p = coords()
      body = p.every(Number.isNaN) ? 'EMPTY' : `(${p.join(' ')})`
    } else if (type === 2) {
      body = points()
    } else if (type === 3) {
      body = list(points)
    } else {
      body = list(() => geometry(type === 7))
    }
    return keyword ? `${TYPES[type]}${z || m ? ` ${z ? 'Z' : ''}${m ? 'M' : ''}` : ''} ${body}` : body
  }

  const wkt = geometry(true)
  // With a fixed byte order (SpatiaLite) the value must end here, so other BLOBs are not taken for geometries.
  if (le !== undefined && o !== bytes.length) throw new RangeError('trailing bytes')
  return srid ? `SRID=${srid};${wkt}` : wkt
}

/** PostGIS: hex-encoded EWKB, as `geometry` and `geography` are sent in text format. */
export function hexEwkbToText(hex: string): string {
  return wkbToText(Uint8Array.from(hex.match(/../g) ?? [], (h) => Number.parseInt(h, 16)))
}

/** MySQL/MariaDB: the SRID (4 bytes, little-endian) followed by WKB. */
export function mysqlGeometryToText(bytes: Uint8Array): string {
  return wkbToText(bytes.subarray(4), new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true))
}

/**
 * SpatiaLite BLOB: 0x00, byte order, SRID, MBR (4 doubles), 0x7C, then the class type and body as in WKB, with 0x69
 * instead of the byte order before each entity of a collection, and 0xFE at the end. Other BLOBs give undefined.
 */
export function spatialiteToText(bytes: Uint8Array): string | undefined {
  const n = bytes.length
  if (n < 44 || bytes[0] !== 0x00 || bytes[1]! > 1 || bytes[38] !== 0x7c || bytes[n - 1] !== 0xfe) return undefined
  const le = bytes[1] === 1
  try {
    return wkb(bytes.subarray(38, n - 1), new DataView(bytes.buffer, bytes.byteOffset).getInt32(2, le), le)
  } catch {
    return undefined
  }
}

/** A SQL Server `geometry` or `geography` value as mssql parses it (lib/udt.js). */
export interface ClrGeometry {
  srid: number
  points: { x: number; y: number; z: number | null; m: number | null }[]
  /** `attribute` in format version 2: 1 line, 2 arc, 3 composite curve (its segments in `segments`). */
  figures: { attribute?: number; pointOffset: number }[]
  shapes: { parentOffset: number; figureOffset: number; type: number }[]
  /** Of all composite curves in figure order: 0 line, 1 arc, 2 first line, 3 first arc (a new curve). */
  segments?: { type: number }[]
}

// SQL Server's shape types beyond those of WKB.
const CLR_TYPES: Record<number, string> = {
  8: 'CIRCULARSTRING',
  9: 'COMPOUNDCURVE',
  10: 'CURVEPOLYGON',
  11: 'FULLGLOBE',
}

/**
 * SQL Server: a shape's points are those of its figures, a collection's members the shapes whose parent it is.
 * `geography` has latitude in x, WKT puts longitude first. Malformed values give undefined.
 */
export function clrGeometryToText(g: ClrGeometry, geography: boolean): string | undefined {
  const { points, figures, shapes } = g
  const z = points.some((p) => p.z !== null)
  const m = points.some((p) => p.m !== null)
  const coord = (p: ClrGeometry['points'][number]) =>
    [geography ? p.y : p.x, geography ? p.x : p.y, ...(z ? [p.z] : []), ...(m ? [p.m] : [])].join(' ')
  const figurePoints = (f: number) =>
    points.slice(figures[f]!.pointOffset, figures[f + 1]?.pointOffset ?? points.length).map(coord)
  const pointsOf = (f: number) => `(${figurePoints(f).join(', ')})`
  const figureEnd = (s: number) => shapes.find((t, i) => i > s && t.figureOffset >= 0)?.figureOffset ?? figures.length

  // The segments of each composite curve: a first line or arc starts the next curve.
  const curveSegments = new Map<number, number[]>()
  function splitSegments() {
    const segments = g.segments ?? []
    let next = 0
    for (const [f, figure] of figures.entries()) {
      if (figure.attribute !== 3) continue
      if (next >= segments.length) throw new RangeError('missing segments')
      const types = [segments[next++]!.type]
      while (next < segments.length && segments[next]!.type < 2) types.push(segments[next++]!.type)
      curveSegments.set(f, types)
    }
  }

  /** A composite curve: runs of lines and of arcs, each segment sharing its first point with the one before. */
  function compound(f: number): string {
    const vertices = figurePoints(f)
    const parts: string[] = []
    let at = 0
    let run: { arc: boolean; from: number } | undefined
    for (const type of [...curveSegments.get(f)!, -1]) {
      const arc = type === 1 || type === 3
      if (run && (type === -1 || arc !== run.arc)) {
        const text = `(${vertices.slice(run.from, at + 1).join(', ')})`
        parts.push(run.arc ? `CIRCULARSTRING ${text}` : text)
        run = undefined
      }
      if (type === -1) break
      run ??= { arc, from: at }
      at += arc ? 2 : 1
    }
    if (at !== vertices.length - 1) throw new RangeError('segments do not match the points')
    return `(${parts.join(', ')})`
  }

  /** A ring of a curve polygon, or the curve of a circular string or compound curve. */
  function curve(f: number, keyword: boolean): string {
    const { attribute } = figures[f]!
    if (attribute === 3) return keyword ? `COMPOUNDCURVE ${compound(f)}` : compound(f)
    if (attribute === 2 && keyword) return `CIRCULARSTRING ${pointsOf(f)}`
    return pointsOf(f)
  }

  function shape(s: number, keyword: boolean): string {
    const { type, figureOffset } = shapes[s]!
    const name = TYPES[type] || CLR_TYPES[type]
    if (!name) throw new RangeError(`shape type ${type}`)
    if (type === 11) return name
    let body: string
    if (type === 8 || type === 9) {
      body = figureOffset < 0 ? 'EMPTY' : curve(figureOffset, false)
      // A compound curve of a single line or arc.
      if (type === 9 && figures[figureOffset]?.attribute !== 3 && figureOffset >= 0)
        body = `(${curve(figureOffset, true)})`
    } else if (type === 10) {
      const rings =
        figureOffset < 0
          ? []
          : Array.from({ length: figureEnd(s) - figureOffset }, (_, i) => curve(figureOffset + i, true))
      body = rings.length ? `(${rings.join(', ')})` : 'EMPTY'
    } else if (type > 3) {
      const members = shapes.flatMap((t, i) => (t.parentOffset === s ? [shape(i, type === 7)] : []))
      body = members.length ? `(${members.join(', ')})` : 'EMPTY'
    } else if (figureOffset < 0) {
      body = 'EMPTY'
    } else {
      const rings = Array.from({ length: figureEnd(s) - figureOffset }, (_, i) => pointsOf(figureOffset + i))
      body = type === 3 ? `(${rings.join(', ')})` : rings[0]!
    }
    return keyword ? `${name}${z || m ? ` ${z ? 'Z' : ''}${m ? 'M' : ''}` : ''} ${body}` : body
  }

  try {
    if (g.segments?.length) splitSegments()
    const wkt = shapes.length ? shape(0, true) : 'GEOMETRYCOLLECTION EMPTY'
    return g.srid ? `SRID=${g.srid};${wkt}` : wkt
  } catch {
    return undefined
  }
}
