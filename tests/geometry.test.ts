// WKB → WKT; the WKB values were produced by DuckDB (`hex(geom::blob)`), the EWKB values by PostGIS, the SQL Server
// values by mssql's parser of the CLR format.
import { test } from 'bun:test'
import { assertEquals } from './assert.ts'
import {
  type ClrGeometry,
  clrGeometryToText,
  hexEwkbToText,
  mysqlGeometryToText,
  spatialiteToText,
  wkbToText,
} from '../core/values/geometry.ts'

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, (h) => Number.parseInt(h, 16))

test('geometry: ISO WKB as WKT', () => {
  const cases: [string, string][] = [
    ['0101000000000000000000F8BF9A9999999999B93F', 'POINT (-1.5 0.1)'],
    ['01E9030000000000000000F03F00000000000000400000000000000840', 'POINT Z (1 2 3)'],
    ['01D1070000000000000000F03F00000000000000400000000000001040', 'POINT M (1 2 4)'],
    ['01B90B0000000000000000F03F000000000000004000000000000008400000000000001040', 'POINT ZM (1 2 3 4)'],
    ['0101000000000000000000F87F000000000000F87F', 'POINT EMPTY'],
    ['010200000000000000', 'LINESTRING EMPTY'],
    [
      '0103000000010000000400000000000000000000000000000000000000000000000000F03F0000000000000000000000000000F03F000000000000F03F00000000000000000000000000000000',
      'POLYGON ((0 0, 1 0, 1 1, 0 0))',
    ],
    [
      '0104000000020000000101000000000000000000F03F0000000000000040010100000000000000000008400000000000001040',
      'MULTIPOINT ((1 2), (3 4))',
    ],
    [
      '010500000002000000010200000002000000000000000000F03F000000000000004000000000000008400000000000001040010200000002000000000000000000144000000000000018400000000000001C400000000000002040',
      'MULTILINESTRING ((1 2, 3 4), (5 6, 7 8))',
    ],
    [
      '0106000000020000000103000000010000000400000000000000000000000000000000000000000000000000F03F0000000000000000000000000000F03F000000000000F03F00000000000000000000000000000000010300000000000000',
      'MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), EMPTY)',
    ],
    [
      '0107000000020000000101000000000000000000F03F0000000000000040010200000002000000000000000000F03F000000000000004000000000000008400000000000001040',
      'GEOMETRYCOLLECTION (POINT (1 2), LINESTRING (1 2, 3 4))',
    ],
    // Big-endian
    ['00000000013FF00000000000004000000000000000', 'POINT (1 2)'],
  ]
  for (const [hex, wkt] of cases) assertEquals(wkbToText(bytes(hex)), wkt)
})

test('geometry: unsupported or malformed values stay hex', () => {
  // CIRCULARSTRING EMPTY
  assertEquals(wkbToText(bytes('010800000000000000')), '0x010800000000000000')
  assertEquals(wkbToText(bytes('0101000000')), '0x0101000000')
})

test('geometry: PostGIS EWKB and MySQL keep the SRID', () => {
  assertEquals(hexEwkbToText('0101000020E6100000000000000000F03F0000000000000040'), 'SRID=4326;POINT (1 2)')
  assertEquals(
    hexEwkbToText('01010000A0E6100000000000000000F03F00000000000000400000000000000840'),
    'SRID=4326;POINT Z (1 2 3)',
  )
  assertEquals(
    mysqlGeometryToText(bytes('E61000000101000000000000000000F03F0000000000000040')),
    'SRID=4326;POINT (1 2)',
  )
  assertEquals(mysqlGeometryToText(bytes('000000000101000000000000000000F03F0000000000000040')), 'POINT (1 2)')
})

/** A SpatiaLite BLOB: little-endian header with SRID and MBR, class type and body (hex), end marker. */
function spatialite(srid: number, body: string): Uint8Array {
  const head = new DataView(new ArrayBuffer(39))
  head.setUint8(1, 1)
  head.setInt32(2, srid, true)
  head.setUint8(38, 0x7c)
  return Uint8Array.from([...new Uint8Array(head.buffer), ...bytes(body), 0xfe])
}

test('geometry: SpatiaLite BLOBs', () => {
  const p12 = '000000000000F03F0000000000000040'
  const p34 = '00000000000008400000000000001040'
  assertEquals(spatialiteToText(spatialite(4326, `01000000${p12}`)), 'SRID=4326;POINT (1 2)')
  assertEquals(spatialiteToText(spatialite(0, `02000000020000000${p12.slice(1)}${p34}`)), 'LINESTRING (1 2, 3 4)')
  // Entities of a collection start with 0x69 instead of the byte order.
  assertEquals(
    spatialiteToText(spatialite(4326, `040000000200000069010000000${p12.slice(1)}6901000000${p34}`)),
    'SRID=4326;MULTIPOINT ((1 2), (3 4))',
  )
  // Compressed (class type + 1,000,000): vertices between the first and the last are float32 deltas.
  assertEquals(spatialiteToText(spatialite(0, `42420F0002000000${p12}${p34}`)), 'LINESTRING (1 2, 3 4)')
  assertEquals(
    spatialiteToText(spatialite(0, `42420F0003000000${p12}0000803F0000003F${p34}`)),
    'LINESTRING (1 2, 2 2.5, 3 4)',
  )
  const p00 = '00000000000000000000000000000000'
  assertEquals(
    spatialiteToText(spatialite(0, `43420F000100000004000000${p00}0000803F00000000000000000000803F${p00}`)),
    'POLYGON ((0 0, 1 0, 1 1, 0 0))',
  )
  // Trailing bytes and other BLOBs are not decoded.
  assertEquals(spatialiteToText(spatialite(0, `01000000${p12}00`)), undefined)
  assertEquals(spatialiteToText(bytes('DEADBEEF')), undefined)
})

const pt = (x: number, y: number, z: number | null = null, m: number | null = null) => ({ x, y, z, m })

test('geometry: SQL Server geometry and geography', () => {
  const polygon: ClrGeometry = {
    srid: 0,
    points: [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 0)],
    figures: [{ pointOffset: 0 }],
    shapes: [{ parentOffset: -1, figureOffset: 0, type: 3 }],
  }
  assertEquals(clrGeometryToText(polygon, false), 'POLYGON ((0 0, 1 0, 1 1, 0 0))')
  // geography: latitude in x, WKT has longitude first.
  const point: ClrGeometry = {
    srid: 4326,
    points: [pt(50.7, 7.1)],
    figures: [{ pointOffset: 0 }],
    shapes: [{ parentOffset: -1, figureOffset: 0, type: 1 }],
  }
  assertEquals(clrGeometryToText(point, true), 'SRID=4326;POINT (7.1 50.7)')
  assertEquals(clrGeometryToText({ ...point, srid: 0, points: [pt(1, 2, 3, 4)] }, false), 'POINT ZM (1 2 3 4)')
  const collection: ClrGeometry = {
    srid: 0,
    points: [pt(1, 2), pt(3, 4)],
    figures: [{ pointOffset: 0 }, { pointOffset: 1 }],
    shapes: [
      { parentOffset: -1, figureOffset: 0, type: 7 },
      { parentOffset: 0, figureOffset: 0, type: 1 },
      { parentOffset: 0, figureOffset: 1, type: 4 },
      { parentOffset: 2, figureOffset: 1, type: 1 },
      { parentOffset: 2, figureOffset: -1, type: 1 },
    ],
  }
  assertEquals(clrGeometryToText(collection, false), 'GEOMETRYCOLLECTION (POINT (1 2), MULTIPOINT ((3 4), EMPTY))')
  const multipolygon: ClrGeometry = {
    srid: 0,
    points: [
      pt(0, 0),
      pt(4, 0),
      pt(4, 4),
      pt(0, 0),
      pt(1, 1),
      pt(2, 1),
      pt(2, 2),
      pt(1, 1),
      pt(5, 5),
      pt(6, 5),
      pt(6, 6),
      pt(5, 5),
    ],
    figures: [{ pointOffset: 0 }, { pointOffset: 4 }, { pointOffset: 8 }],
    shapes: [
      { parentOffset: -1, figureOffset: 0, type: 6 },
      { parentOffset: 0, figureOffset: 0, type: 3 },
      { parentOffset: 0, figureOffset: 2, type: 3 },
    ],
  }
  assertEquals(
    clrGeometryToText(multipolygon, false),
    'MULTIPOLYGON (((0 0, 4 0, 4 4, 0 0), (1 1, 2 1, 2 2, 1 1)), ((5 5, 6 5, 6 6, 5 5)))',
  )
  assertEquals(
    clrGeometryToText(
      { srid: 0, points: [], figures: [], shapes: [{ parentOffset: -1, figureOffset: -1, type: 2 }] },
      false,
    ),
    'LINESTRING EMPTY',
  )
})

test('geometry: SQL Server curves', () => {
  const arc: ClrGeometry = {
    srid: 0,
    points: [pt(0, 0), pt(1, 1), pt(2, 0)],
    figures: [{ attribute: 2, pointOffset: 0 }],
    shapes: [{ parentOffset: -1, figureOffset: 0, type: 8 }],
  }
  assertEquals(clrGeometryToText(arc, false), 'CIRCULARSTRING (0 0, 1 1, 2 0)')
  // Segments: first line, line, arc, line; each shares its first point with the one before.
  const compound: ClrGeometry = {
    srid: 0,
    points: [pt(0, 0), pt(1, 1), pt(2, 0), pt(3, 1), pt(4, 0), pt(5, 0)],
    figures: [{ attribute: 3, pointOffset: 0 }],
    shapes: [{ parentOffset: -1, figureOffset: 0, type: 9 }],
    segments: [{ type: 2 }, { type: 0 }, { type: 1 }, { type: 0 }],
  }
  assertEquals(
    clrGeometryToText(compound, false),
    'COMPOUNDCURVE ((0 0, 1 1, 2 0), CIRCULARSTRING (2 0, 3 1, 4 0), (4 0, 5 0))',
  )
  assertEquals(
    clrGeometryToText({ ...arc, shapes: [{ parentOffset: -1, figureOffset: 0, type: 9 }] }, false),
    'COMPOUNDCURVE (CIRCULARSTRING (0 0, 1 1, 2 0))',
  )
  const curvePolygon: ClrGeometry = {
    srid: 0,
    points: [pt(0, 0), pt(2, 2), pt(4, 0), pt(2, -2), pt(0, 0), pt(1, 0), pt(2, 1), pt(3, 0), pt(1, 0)],
    figures: [
      { attribute: 2, pointOffset: 0 },
      { attribute: 1, pointOffset: 5 },
    ],
    shapes: [{ parentOffset: -1, figureOffset: 0, type: 10 }],
  }
  assertEquals(
    clrGeometryToText(curvePolygon, false),
    'CURVEPOLYGON (CIRCULARSTRING (0 0, 2 2, 4 0, 2 -2, 0 0), (1 0, 2 1, 3 0, 1 0))',
  )
  assertEquals(
    clrGeometryToText(
      { srid: 4326, points: [], figures: [], shapes: [{ parentOffset: -1, figureOffset: -1, type: 11 }] },
      true,
    ),
    'SRID=4326;FULLGLOBE',
  )
  // Segments that do not fit the points: not decoded.
  assertEquals(clrGeometryToText({ ...compound, segments: [{ type: 3 }] }, false), undefined)
})
