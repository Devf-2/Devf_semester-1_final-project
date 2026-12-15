import { describe, expect, test } from 'vitest'
import { canReserve, getRemaining } from '../src/domain/availability.ts'
import {
  isBooking,
  isBookingInput,
  isDraft,
  isFilters,
  isItem,
  validateForm,
} from '../src/domain/validation.ts'
import type { Booking, CatalogItem } from '../src/models/types.ts'

const item: CatalogItem = {
  id: 'a',
  title: 'Набор',
  category: 'mechanics',
  description: 'Учебный набор для изучения механики и простых передач.',
  feature: 'Передача',
  capacity: 5,
}
const booking: Booking = {
  id: 'one',
  itemId: 'a',
  name: 'Тест',
  email: 'test@example.com',
  quantity: 2,
  comment: '',
  status: 'active',
  createdAt: '2026-12-12T10:00:00.000Z',
}

describe('U1: чистый расчёт остатка', () => {
  test('пустые заявки оставляют полную ёмкость', () => {
    expect(getRemaining(item, [])).toBe(5)
  })
  test('суммирует активные; чужие и отменённые не учитывает; не меняет вход', () => {
    const rows: Booking[] = [
      booking,
      { ...booking, id: 'two', quantity: 1 },
      { ...booking, id: 'three', itemId: 'b' },
      { ...booking, id: 'four', status: 'cancelled' },
    ]
    const original = structuredClone(rows)
    Object.freeze(rows)
    rows.forEach(Object.freeze)
    expect(getRemaining(item, rows)).toBe(2)
    expect(rows).toEqual(original)
  })
})

describe('U2: границы количества', () => {
  test.each([
    [1, 5, true],
    [5, 5, false],
    [0, 5, false],
    [2.5, 5, false],
    [6, 8, false],
    [3, 3, true],
    [4, 3, false],
    [1, 0, false],
  ])('%s при остатке %s -> %s', (quantity, remaining, allowed) => {
    expect(canReserve(quantity, remaining)).toBe(allowed)
  })
})

describe('U3: неизвестные данные и FormData', () => {
  function form(quantity: string): FormData {
    const data = new FormData()
    data.set('name', ' Тест ')
    data.set('email', ' test@example.com ')
    data.set('quantity', quantity)
    data.set('comment', '<b>пример</b>')
    return data
  }
  test('разрешённое преобразование строк и сохранение комментария', () => {
    expect(validateForm(form(' 2 '), 'a')).toEqual({
      ok: true,
      data: {
        itemId: 'a',
        name: 'Тест',
        email: 'test@example.com',
        quantity: 2,
        comment: '<b>пример</b>',
      },
    })
  })
  test.each(['', ' ', '0', '2.5', '4', '6', 'NaN', '0x2', '2e0'])(
    'отклоняет количество %j',
    (value) => {
      expect(validateForm(form(value), 'a').ok).toBe(false)
    },
  )
  test('вместо имени нельзя передать файл', () => {
    const data = form('1')
    data.set('name', new Blob(['name']))
    expect(validateForm(data, 'a')).toMatchObject({
      ok: false,
      errors: { name: expect.any(String) },
    })
  })
  test('без выбранного комплекта заполненная форма отклоняется', () => {
    expect(validateForm(form('1'), '')).toMatchObject({
      ok: false,
      errors: { itemId: expect.any(String) },
    })
  })
  test('сервер принимает число и необязательный комментарий, но не строку/лишние поля', () => {
    const data = { itemId: 'a', name: 'Тест', email: 'test@example.com', quantity: 1 }
    expect(isBookingInput(data)).toBe(true)
    expect(isBookingInput({ ...data, quantity: '1' })).toBe(false)
    expect(isBookingInput({ ...data, status: 'active' })).toBe(false)
    expect(isBookingInput({ ...data, email: 'a@b@c.d' })).toBe(false)
    expect(isBookingInput({ ...data, name: ' ' })).toBe(false)
    expect(isBookingInput(null)).toBe(false)
  })
  test('старые заявки на 4 и 5 комплектов по-прежнему читаются', () => {
    expect(isBooking({ ...booking, quantity: 4 })).toBe(true)
    expect(isBooking({ ...booking, quantity: 5 })).toBe(true)
    expect(isBooking({ ...booking, quantity: 6 })).toBe(false)
  })
  test('хранилища и HTTP проходят runtime-проверку', () => {
    expect(isFilters({ search: '', category: 'unknown' })).toBe(false)
    expect(isFilters({ search: '', category: 'mechanics' })).toBe(true)
    expect(isDraft({ itemId: 'a' })).toBe(false)
    expect(isItem({ ...item, remaining: '5' })).toBe(false)
    expect(isItem({ ...item, remaining: 5 })).toBe(true)
  })
})
