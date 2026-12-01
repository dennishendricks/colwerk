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
    const raw = u32()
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
    let body: string
    if (type === 1) {
      const p = coords()
      body = p.every(Number.isNaN) ? 'EMPTY' : `(${p.join(' ')})`
    } else if (type === 2) {
      body = list(coordsText)
    } else if (type === 3) {
      body = list(() => list(coordsText))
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
 * instead of the byte order before each entity of a collection, and 0xFE at the end. Other BLOBs and compressed
 * geometries give undefined.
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
  figures: { pointOffset: number }[]
  shapes: { parentOffset: number; figureOffset: number; type: number }[]
}

/**
 * SQL Server: a shape's points are those of its figures, a collection's members the shapes whose parent it is.
 * `geography` has latitude in x, WKT puts longitude first. Curves (CLR format version 2) give undefined.
 */
export function clrGeometryToText(g: ClrGeometry, geography: boolean): string | undefined {
  const { points, figures, shapes } = g
  const z = points.some((p) => p.z !== null)
  const m = points.some((p) => p.m !== null)
  const coord = (p: ClrGeometry['points'][number]) =>
    [geography ? p.y : p.x, geography ? p.x : p.y, ...(z ? [p.z] : []), ...(m ? [p.m] : [])].join(' ')
  const pointsOf = (f: number) =>
    `(${points
      .slice(figures[f]!.pointOffset, figures[f + 1]?.pointOffset ?? points.length)
      .map(coord)
      .join(', ')})`
  const figureEnd = (s: number) => shapes.find((t, i) => i > s && t.figureOffset >= 0)?.figureOffset ?? figures.length

  function shape(s: number, keyword: boolean): string {
    const { type, figureOffset } = shapes[s]!
    if (!TYPES[type]) throw new RangeError(`shape type ${type}`)
    let body: string
    if (type > 3) {
      const members = shapes.flatMap((t, i) => (t.parentOffset === s ? [shape(i, type === 7)] : []))
      body = members.length ? `(${members.join(', ')})` : 'EMPTY'
    } else if (figureOffset < 0) {
      body = 'EMPTY'
    } else {
      const rings = Array.from({ length: figureEnd(s) - figureOffset }, (_, i) => pointsOf(figureOffset + i))
      body = type === 3 ? `(${rings.join(', ')})` : rings[0]!
    }
    return keyword ? `${TYPES[type]}${z || m ? ` ${z ? 'Z' : ''}${m ? 'M' : ''}` : ''} ${body}` : body
  }

  try {
    const wkt = shapes.length ? shape(0, true) : 'GEOMETRYCOLLECTION EMPTY'
    return g.srid ? `SRID=${g.srid};${wkt}` : wkt
  } catch {
    return undefined
  }
}
