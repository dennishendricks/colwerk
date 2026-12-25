// Compression of the text export formats (gzip, zstd), streamed: the file is compressed as its rows arrive
import { once } from 'node:events'
import { createGzip, createZstdCompress } from 'node:zlib'
import type { Compression } from '../file-formats.ts'
import type { Write } from './common.ts'

/** `write` through the compression; `end` writes what is still buffered, `destroy` drops it after an error. */
export function compress(write: Write, compression: Compression) {
  const z = compression === 'gzip' ? createGzip() : createZstdCompress()
  let pending = Promise.resolve()
  z.on('data', (chunk: Buffer) => {
    pending = pending.then(() => write(chunk))
    // A failed write is thrown by the next `write` or by `end`; until then it is not unhandled.
    pending.catch(() => {})
  })
  return {
    write: async (data: Uint8Array) => {
      if (!z.write(data)) await once(z, 'drain')
      await pending
    },
    end: async () => {
      const ended = once(z, 'end')
      z.end()
      await ended
      await pending
    },
    destroy: () => void z.destroy(),
  }
}
