import type {
  Booking,
  BookingInput,
  CatalogItem,
  Category,
  Draft,
  Filters,
  Item,
} from '../models/types.ts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isCategory(value: unknown): value is Category {
  return value === 'mechanics' || value === 'sensors' || value === 'programming'
}

function textBetween(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max
}

export function isEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length <= 120 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  )
}

export const MAX_QUANTITY = 5

export function isQuantity(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_QUANTITY
}

export function isCatalogItem(value: unknown): value is CatalogItem {
  return (
    isRecord(value) &&
    textBetween(value.id, 1, 200) &&
    textBetween(value.title, 3, 80) &&
    isCategory(value.category) &&
    textBetween(value.description, 40, 400) &&
    textBetween(value.feature, 1, 80) &&
    typeof value.capacity === 'number' &&
    Number.isInteger(value.capacity) &&
    value.capacity >= 3 &&
    value.capacity <= 20
  )
}

export function isItem(value: unknown): value is Item {
  return (
    isRecord(value) &&
    isCatalogItem(value) &&
    typeof value.remaining === 'number' &&
    Number.isInteger(value.remaining) &&
    value.remaining >= 0 &&
    value.remaining <= value.capacity
  )
}

function hasBookingFields(value: Record<string, unknown>): boolean {
  return (
    textBetween(value.itemId, 1, 200) &&
    textBetween(value.name, 2, 60) &&
    isEmail(value.email) &&
    isQuantity(value.quantity) &&
    (value.comment === undefined ||
      (typeof value.comment === 'string' && value.comment.length <= 200))
  )
}

// В API разрешены только эти поля; строковое количество сервер не преобразует.
export function isBookingInput(value: unknown): value is BookingInput {
  if (!isRecord(value)) return false
  const allowed = ['itemId', 'name', 'email', 'quantity', 'comment']
  return Object.keys(value).every((key) => allowed.includes(key)) && hasBookingFields(value)
}

export function isBooking(value: unknown): value is Booking {
  return (
    isRecord(value) &&
    hasBookingFields(value) &&
    typeof value.comment === 'string' &&
    textBetween(value.id, 1, 200) &&
    (value.status === 'active' || value.status === 'cancelled') &&
    typeof value.createdAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T/.test(value.createdAt) &&
    Number.isFinite(Date.parse(value.createdAt))
  )
}

export function isDraft(value: unknown): value is Draft {
  return (
    isRecord(value) &&
    ['itemId', 'name', 'email', 'quantity', 'comment'].every(
      (key) => typeof value[key] === 'string',
    )
  )
}

export function isFilters(value: unknown): value is Filters {
  return (
    isRecord(value) &&
    typeof value.search === 'string' &&
    (value.category === '' || isCategory(value.category))
  )
}

export type FieldErrors = Partial<Record<keyof BookingInput, string>>
export type FormResult = { ok: true; data: BookingInput } | { ok: false; errors: FieldErrors }

export function validateForm(form: FormData, itemId: string): FormResult {
  const name = form.get('name')
  const email = form.get('email')
  const rawQuantity = form.get('quantity')
  const comment = form.get('comment')
  const errors: FieldErrors = {}
  if (!itemId) errors.itemId = 'Сначала выберите комплект.'
  if (!textBetween(name, 2, 60)) errors.name = 'Введите имя: от 2 до 60 символов.'
  if (!isEmail(email)) errors.email = 'Введите email в формате name@example.com, до 120 символов.'
  // Сначала проверяем непустую строку; Number("") ошибочно дал бы 0.
  const quantity =
    typeof rawQuantity === 'string' && /^\d+$/.test(rawQuantity.trim())
      ? Number(rawQuantity.trim())
      : NaN
  if (!isQuantity(quantity)) errors.quantity = `Введите целое количество от 1 до ${MAX_QUANTITY}.`
  if (typeof comment !== 'string' || comment.length > 200)
    errors.comment = 'Комментарий - до 200 символов.'
  if (Object.keys(errors).length > 0) return { ok: false, errors }
  // Проверки typeof нужны и здесь для сужения типов после сбора всех ошибок.
  if (typeof name !== 'string' || typeof email !== 'string' || typeof comment !== 'string') {
    return { ok: false, errors: { name: 'Поля должны содержать текст.' } }
  }
  return { ok: true, data: { itemId, name: name.trim(), email: email.trim(), quantity, comment } }
}
