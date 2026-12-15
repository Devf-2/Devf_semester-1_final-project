import type { Draft } from '../models/types.ts'
import { isDraft } from '../domain/validation.ts'

const KEY = 'robopolka:draft:v1:defense'

export function loadDraft(): Draft | null {
  const raw = localStorage.getItem(KEY)
  if (raw === null) return null
  const value: unknown = JSON.parse(raw)
  if (!isDraft(value)) throw new Error('Неверный формат черновика')
  return value
}

export function saveDraft(draft: Draft): void {
  localStorage.setItem(KEY, JSON.stringify(draft))
}

export function removeDraft(): void {
  localStorage.removeItem(KEY)
}
