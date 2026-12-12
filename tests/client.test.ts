import { afterEach, expect, test, vi } from 'vitest'
import { cancelBooking, createBooking, getItems } from '../src/api/client.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

const input = { itemId: 'a', name: 'Тест', email: 'test@example.com', quantity: 1 }
const booking = {
  ...input,
  id: 'one',
  status: 'active',
  comment: '',
  createdAt: '2026-12-13T10:00:00.000Z',
}

test('создание требует 201 и активную заявку с тем же комплектом и количеством', async () => {
  const transport = vi.fn()
  vi.stubGlobal('fetch', transport)
  transport.mockResolvedValueOnce(Response.json(booking, { status: 201 }))
  await expect(createBooking(input)).resolves.toEqual(booking)
  transport.mockResolvedValueOnce(Response.json(booking, { status: 200 }))
  await expect(createBooking(input)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  for (const change of [{ status: 'cancelled' }, { itemId: 'other' }, { quantity: 2 }]) {
    transport.mockResolvedValueOnce(Response.json({ ...booking, ...change }, { status: 201 }))
    await expect(createBooking(input)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  }
})

test('отмена требует отменённую заявку с нужным id', async () => {
  const cancelled = { ...booking, status: 'cancelled' }
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(booking))
      .mockResolvedValueOnce(Response.json({ ...cancelled, id: 'other' }))
      .mockResolvedValueOnce(Response.json(cancelled)),
  )
  await expect(cancelBooking('one')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  await expect(cancelBooking('one')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  await expect(cancelBooking('one')).resolves.toEqual(cancelled)
})

test('U4: HTTP-ошибка не превращается в успех', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'STORAGE_ERROR', message: 'Не удалось прочитать данные' },
        }),
        { status: 500 },
      ),
    ),
  )
  await expect(getItems()).rejects.toMatchObject({ status: 500, code: 'STORAGE_ERROR' })
})

test('U4: транспортный отказ отличается от HTTP-ошибки', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
  await expect(getItems()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 })
})

test('U4: успешный ответ проверен и разобран', async () => {
  const rows = [
    {
      id: 'a',
      title: 'Набор',
      category: 'mechanics',
      description: 'Учебный набор для изучения механики и простых передач.',
      feature: 'Передача',
      capacity: 5,
      remaining: 3,
    },
  ]
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(rows))))
  await expect(getItems()).resolves.toEqual(rows)
})

test('U4: неправильные типы в успешном ответе отклоняются', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[{"id": 5}]')))
  await expect(getItems()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
})

test('повтор POST при сетевой ошибке не выполняется', async () => {
  const fetchMock = vi.fn().mockRejectedValue(new TypeError('offline'))
  vi.stubGlobal('fetch', fetchMock)
  await expect(
    createBooking({ itemId: 'a', name: 'Тест', email: 'test@example.com', quantity: 1 }),
  ).rejects.toThrow()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
