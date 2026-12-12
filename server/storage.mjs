import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { isBooking, isCatalogItem, isRecord } from '../src/domain/validation.ts'
import { getRemaining } from '../src/domain/availability.ts'

function parseDatabase(text) {
  const data = JSON.parse(text)
  if (
    !isRecord(data) ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.bookings) ||
    !data.items.every(isCatalogItem) ||
    !data.bookings.every(isBooking)
  ) {
    throw new Error('Неверная структура файла данных')
  }
  const itemIds = new Set(data.items.map((item) => item.id))
  const bookingIds = new Set(data.bookings.map((booking) => booking.id))
  if (
    itemIds.size !== data.items.length ||
    bookingIds.size !== data.bookings.length ||
    data.bookings.some((booking) => !itemIds.has(booking.itemId)) ||
    data.items.some((item) => getRemaining(item, data.bookings) < 0)
  ) {
    throw new Error('В данных есть повторные id, неизвестный комплект или отрицательный остаток')
  }
  return data
}

export function createStorage(dataFile, seedFile) {
  function write(data) {
    mkdirSync(dirname(dataFile), { recursive: true })
    const temporaryFile = `${dataFile}.tmp`
    writeFileSync(temporaryFile, JSON.stringify(data, null, 2), 'utf8')
    renameSync(temporaryFile, dataFile)
  }

  function reset() {
    const seed = parseDatabase(readFileSync(seedFile, 'utf8'))
    write(seed)
  }

  function read() {
    if (!existsSync(dataFile)) reset()
    return parseDatabase(readFileSync(dataFile, 'utf8'))
  }

  return { read, write, reset }
}
