export const categories = {
  mechanics: 'Механика',
  sensors: 'Датчики',
  programming: 'Программирование',
}

export type Category = keyof typeof categories

export interface CatalogItem {
  id: string
  title: string
  category: Category
  description: string
  feature: string
  capacity: number
}

export interface Item extends CatalogItem {
  remaining: number
}

export interface BookingInput {
  itemId: string
  name: string
  email: string
  quantity: number
  comment?: string
}

export interface Booking extends BookingInput {
  comment: string
  id: string
  status: 'active' | 'cancelled'
  createdAt: string
}


export interface Draft {
  itemId: string
  name: string
  email: string
  quantity: string
  comment: string
}

export interface Filters {
  search: string
  category: Category | ''
}
