import type { Filters } from '../models/types.ts'
import { isFilters } from '../domain/validation.ts'

const KEY = 'robopolka:filters:v1'

export function loadFilters(): Filters {
  const raw = sessionStorage.getItem(KEY)
  if (raw === null) return { search: '', category: '' }
  const value: unknown = JSON.parse(raw)
  if (!isFilters(value)) throw new Error('Неверный формат фильтров')
  return value
}

export function saveFilters(filters: Filters): void {
  sessionStorage.setItem(KEY, JSON.stringify(filters))
}
