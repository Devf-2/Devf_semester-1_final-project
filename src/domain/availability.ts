import type { Booking, CatalogItem } from '../models/types.ts'
import { isQuantity } from './validation.ts'


export function getRemaining(item: CatalogItem, bookings: readonly Booking[]): number {
  const reserved = bookings
    .filter((booking) => booking.itemId === item.id && booking.status === 'active')
    .reduce((sum, booking) => sum + booking.quantity, 0)
  return item.capacity - reserved
}

export function canReserve(quantity: number, remaining: number): boolean {
  return isQuantity(quantity) && quantity <= remaining
}
