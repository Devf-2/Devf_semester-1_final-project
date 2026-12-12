import type { Booking, BookingInput, Item } from '../models/types.ts'
import { isBooking, isItem, isRecord } from '../domain/validation.ts'

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status = 0,
  ) {
    super(message)
  }
}

async function request(path: string, options?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, options)
  } catch {
    throw new ApiError('Нет связи с сервером. Проверьте, запущен ли он.', 'NETWORK_ERROR')
  }
  let value: unknown
  try {
    value = await response.json()
  } catch {
    throw new ApiError(
      'Сервер вернул ответ, который не удалось прочитать.',
      'INVALID_RESPONSE',
      response.status,
    )
  }
  if (!response.ok) {
    if (
      isRecord(value) &&
      isRecord(value.error) &&
      typeof value.error.message === 'string' &&
      typeof value.error.code === 'string'
    ) {
      throw new ApiError(value.error.message, value.error.code, response.status)
    }
    throw new ApiError(`Ошибка сервера: HTTP ${response.status}.`, 'HTTP_ERROR', response.status)
  }
  const expectedStatus = options?.method === 'POST' ? 201 : 200
  if (response.status !== expectedStatus)
    throw new ApiError(
      `Неожиданный ответ сервера (HTTP ${response.status}).`,
      'INVALID_RESPONSE',
      response.status,
    )
  return value
}

export async function getItems(): Promise<Item[]> {
  const value = await request('/items')
  if (!Array.isArray(value) || !value.every(isItem))
    throw new ApiError('Некорректный каталог в ответе сервера.', 'INVALID_RESPONSE')
  return value
}

export async function getBookings(): Promise<Booking[]> {
  const value = await request('/bookings')
  if (!Array.isArray(value) || !value.every(isBooking))
    throw new ApiError('Некорректные заявки в ответе сервера.', 'INVALID_RESPONSE')
  return value
}

export async function createBooking(data: BookingInput): Promise<Booking> {
  const value = await request('/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (
    !isBooking(value) ||
    value.status !== 'active' ||
    value.itemId !== data.itemId ||
    value.quantity !== data.quantity
  )
    throw new ApiError('Ответ после отправки не удалось проверить.', 'INVALID_RESPONSE')
  return value
}

export async function cancelBooking(id: string): Promise<Booking> {
  const value = await request(`/bookings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled' }),
  })
  if (!isBooking(value) || value.status !== 'cancelled' || value.id !== id)
    throw new ApiError('Ответ после отмены не удалось проверить.', 'INVALID_RESPONSE')
  return value
}
