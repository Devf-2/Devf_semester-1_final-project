import styles from './item-card.css?inline'
import { categories } from '../models/types.ts'
import type { Item } from '../models/types.ts'

// Вход: card.data = { item, selected, disabled }. Выход: событие item-select,
// detail: строковый id. Внутренние кнопки не являются публичным API компонента.
export class ItemCard extends HTMLElement {
  private root = this.attachShadow({ mode: 'open' })
  private item: Item | null = null
  private selected = false
  private disabled = false
  private button: HTMLButtonElement

  constructor() {
    super()
    // Только постоянная разметка; пользовательские значения ниже - через textContent.
    this.root.innerHTML = `<style>${styles}</style><article class="card">
      <p class="card__category"></p><h3 class="card__title"></h3>
      <p class="card__label">Учебная задача</p><p class="card__feature"></p>
      <div class="card__bottom"><span class="card__remaining" data-testid="card-remaining"></span>
      <button class="card__button" type="button" data-testid="select-item">Выбрать</button></div></article>`
    const button = this.root.querySelector('button')
    if (!(button instanceof HTMLButtonElement)) throw new Error('В карточке нет кнопки')
    this.button = button
  }

  set data(value: { item: Item; selected: boolean; disabled: boolean }) {
    this.item = value.item
    this.selected = value.selected
    this.disabled = value.disabled
    this.render()
  }

  connectedCallback(): void {
    this.button.addEventListener('click', this.select)
  }
  disconnectedCallback(): void {
    this.button.removeEventListener('click', this.select)
  }

  private select = (): void => {
    if (!this.item || this.disabled) return
    this.dispatchEvent(
      new CustomEvent<string>('item-select', {
        detail: this.item.id,
        bubbles: true,
        composed: true,
      }),
    )
  }

  private render(): void {
    if (!this.item) return
    const item = this.item
    const setText = (selector: string, value: string): void => {
      const element = this.root.querySelector(selector)
      if (element) element.textContent = value
    }
    this.root.querySelector('.card')?.classList.toggle('card--selected', this.selected)
    const category = this.root.querySelector('.card__category')
    if (category) category.className = `card__category card__category--${item.category}`
    setText('.card__category', categories[item.category])
    setText('.card__title', item.title)
    setText('.card__feature', item.feature)
    setText('.card__remaining', `Доступно ${item.remaining} из ${item.capacity}`)
    this.button.textContent = this.selected ? 'Выбрано' : 'Выбрать'
    this.button.setAttribute('aria-pressed', String(this.selected))
    this.button.setAttribute('aria-label', `Выбрать комплект "${item.title}"`)
    this.button.disabled = this.disabled
  }
}

customElements.define('item-card', ItemCard)
