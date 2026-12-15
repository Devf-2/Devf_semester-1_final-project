import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createApp } from '../server/app.mjs'
import { createStorage } from '../server/storage.mjs'
import { seedFile, distDir } from '../server/config.mjs'

let directory, dataFile, storage, server, origin
const valid = { itemId: 'item-a', name: ' Ученик ', email: ' test@example.com ', quantity: 1 }

async function open(store = storage) {
  server = createApp(store, distDir)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
}
async function close() {
  if (server?.listening) await new Promise((resolve) => server.close(resolve))
}
async function request(path, method = 'GET', body) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, headers: response.headers, body: await response.json() }
}
beforeEach(async () => {
  directory = mkdtempSync(resolve(tmpdir(), 'robopolka-test-'))
  dataFile = resolve(directory, 'database.json')
  storage = createStorage(dataFile, seedFile)
  await open()
})
afterEach(async () => {
  await close()
  rmSync(directory, { recursive: true, force: true })
})

test('S01: seed, 12 комплектов, три категории и ёмкости A/B 5/8', async () => {
  const result = await request('/api/items')
  expect(result.status).toBe(200)
  expect(result.body).toHaveLength(12)
  expect(new Set(result.body.map((item) => item.category)).size).toBe(3)
  expect(result.body.find((item) => item.id === 'item-a').remaining).toBe(5)
  expect(result.body.find((item) => item.id === 'item-b').remaining).toBe(8)
  expect((await request('/api/bookings')).body).toEqual([])
})

test('лимит защиты: 3 комплекта разрешены, 4 отклоняются даже при достаточном остатке', async () => {
  const data = { ...valid, itemId: 'item-b' }
  const created = await request('/api/bookings', 'POST', { ...data, quantity: 3 })
  expect(created.status).toBe(201)
  const rejected = await request('/api/bookings', 'POST', { ...data, quantity: 4 })
  expect(rejected.status).toBe(400)
  expect(rejected.body.error.code).toBe('VALIDATION_ERROR')
  expect(rejected.body.error.message).toContain('от 1 до 3')
  expect((await request('/api/bookings')).body).toEqual([created.body])
})

test('S06 + S11: вся последовательность лимита, повторная отмена и перезапуск', async () => {
  const first = await request('/api/bookings', 'POST', { ...valid, quantity: 3 })
  expect(first.status).toBe(201)
  expect(first.body.name).toBe('Ученик')
  expect(first.body.comment).toBe('')
  expect((await request('/api/bookings', 'POST', { ...valid, quantity: 2 })).status).toBe(201)
  const before = readFileSync(dataFile, 'utf8')
  const conflict = await request('/api/bookings', 'POST', valid)
  expect(conflict.status).toBe(409)
  expect(conflict.body.error.code).toBe('CAPACITY_EXCEEDED')
  expect(readFileSync(dataFile, 'utf8')).toBe(before)
  expect(
    (await request('/api/bookings', 'POST', { ...valid, itemId: 'item-b', quantity: 3 })).status,
  ).toBe(201)
  const path = `/api/bookings/${first.body.id}`
  const cancelled = await request(path, 'PATCH', { status: 'cancelled' })
  expect(cancelled.status).toBe(200)
  expect(cancelled.body.createdAt).toBe(first.body.createdAt)
  expect((await request(path, 'PATCH', { status: 'cancelled' })).body).toEqual(cancelled.body)
  expect((await request('/api/items/item-a')).body.remaining).toBe(3)
  expect((await request('/api/bookings', 'POST', valid)).status).toBe(201)
  await close()
  await open(createStorage(dataFile, seedFile))
  const rows = (await request('/api/bookings')).body
  expect(rows).toHaveLength(4)
  expect(rows.filter((row) => row.status === 'active')).toHaveLength(3)
  expect((await request('/api/items/item-a')).body.remaining).toBe(2)
  expect((await request('/api/items/item-b')).body.remaining).toBe(5)
})

describe('S10: сервер независимо отклоняет неправильные запросы', () => {
  test.each([
    [{ ...valid, quantity: '2' }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, quantity: 0 }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, quantity: 2.5 }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, quantity: 6 }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, itemId: 'missing' }, 404, 'NOT_FOUND'],
    [{ ...valid, extra: true }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, name: '  ' }, 400, 'VALIDATION_ERROR'],
    [{ ...valid, email: 'wrong' }, 400, 'VALIDATION_ERROR'],
    [[], 400, 'VALIDATION_ERROR'],
  ])('неверное тело: %j', async (body, status, code) => {
    const result = await request('/api/bookings', 'POST', body)
    expect(result.status).toBe(status)
    expect(result.body.error.code).toBe(code)
    expect((await request('/api/bookings')).body).toEqual([])
  })
  test('JSON, Content-Type, неизвестный путь, метод и PATCH', async () => {
    let response = await fetch(`${origin}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    expect(response.status).toBe(400)
    expect((await response.json()).error.code).toBe('INVALID_JSON')
    response = await fetch(`${origin}/api/bookings`, { method: 'POST', body: '{}' })
    expect(response.status).toBe(415)
    const wrongMethod = await request('/api/items', 'POST', {})
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('GET')
    expect((await request('/api/unknown', 'POST', {})).status).toBe(404)
    expect((await request('/api/bookings/missing', 'PATCH', { status: 'cancelled' })).status).toBe(
      404,
    )
  })
  test('ошибка отмены объясняет требование к статусу и сохраняет активную заявку', async () => {
    const created = await request('/api/bookings', 'POST', valid)
    const path = `/api/bookings/${created.body.id}`
    for (const body of [{ status: 'active' }, { status: 'cancelled', quantity: 1 }]) {
      const result = await request(path, 'PATCH', body)
      expect(result.status).toBe(400)
      expect(result.body.error.code).toBe('VALIDATION_ERROR')
      expect(result.body.error.message).toContain('cancelled')
    }
    expect((await request('/api/bookings')).body).toEqual([created.body])
    expect((await request('/api/items/item-a')).body.remaining).toBe(4)
  })
})

test('S12: повреждённый файл не заменяется seed, сервер остаётся доступен', async () => {
  writeFileSync(dataFile, '{broken')
  const result = await request('/api/items')
  expect(result.status).toBe(500)
  expect(result.body.error.code).toBe('STORAGE_ERROR')
  expect(readFileSync(dataFile, 'utf8')).toBe('{broken')
  storage.reset()
  expect((await request('/api/items')).status).toBe(200)
})

test('S12: реальный отказ записи временного файла не меняет базу', async () => {
  storage.read()
  const before = readFileSync(dataFile, 'utf8')
  mkdirSync(`${dataFile}.tmp`)
  const result = await request('/api/bookings', 'POST', valid)
  expect(result.status).toBe(500)
  expect(result.body.error.code).toBe('STORAGE_ERROR')
  expect(readFileSync(dataFile, 'utf8')).toBe(before)
  expect((await request('/api/bookings')).body).toEqual([])
})

test('S13: комментарий сохраняется буквальным текстом', async () => {
  const result = await request('/api/bookings', 'POST', { ...valid, comment: '<b>пример</b>' })
  expect(result.body.comment).toBe('<b>пример</b>')
  expect((await request('/api/bookings')).body[0].comment).toBe('<b>пример</b>')
})
