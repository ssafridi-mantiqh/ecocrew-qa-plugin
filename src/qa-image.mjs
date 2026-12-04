/** A plain QA picture for phone forms that ask for a photo (business registration): built in memory, pushed to the phone's Pictures folder. */
import { deflateSync } from 'node:zlib'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}

/** A solid-colour PNG of the given size (default 800x400, the size the app asks for). */
export function solidPng(width = 800, height = 400, [r, g, b] = [46, 125, 50]) {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** Puts a fresh QA picture on the phone as its newest image, so the picker's first tile is that picture. Returns the file name. */
export async function pushQaImage({ exec, device, runId = Date.now().toString(36) }) {
  const local = join(mkdtempSync(join(tmpdir(), 'qa-photo-')), `qa-business-${runId}.png`)
  writeFileSync(local, solidPng())
  const remote = `/sdcard/Pictures/qa-business-${runId}.png`
  const push = await exec('adb', ['-s', device, 'push', local, remote])
  if (push.code !== 0) throw new Error(`Could not copy the QA picture to the phone: ${String(push.stderr ?? push.stdout).trim()}`)
  // without a scan the gallery picker does not list the new file
  await exec('adb', ['-s', device, 'shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file://${remote}`])
  return remote
}
