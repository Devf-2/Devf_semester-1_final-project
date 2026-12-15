import { ApiError, cancelBooking, createBooking, getBookings, getItems } from '../api/client.ts'
import { ItemCard } from '../components/item-card.ts'
import { isCategory, MAX_QUANTITY, validateForm } from '../domain/validation.ts'
import type { FieldErrors } from '../domain/validation.ts'
import type { Booking, Draft, Filters, Item } from '../models/types.ts'
import { loadDraft, removeDraft, saveDraft } from '../storage/draft.ts'
import { loadFilters, saveFilters } from '../storage/filters.ts'

function element(id: string): HTMLElement {
  const found = document.getElementById(id)
  if (!found) throw new Error(`В HTML не найден #${id}`)
  return found
}

function input(id: string): HTMLInputElement {
  const found = element(id)
  if (!(found instanceof HTMLInputElement)) throw new Error(`#${id} должен быть input`)
  return found
}

function button(id: string): HTMLButtonElement {
  const found = element(id)
  if (!(found instanceof HTMLButtonElement)) throw new Error(`#${id} должен быть button`)
  return found
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка. Попробуйте обновить данные.'
}

function statusLabel(status: Booking['status']): string {
  return status === 'active' ? 'Действует' : 'Отменена'
}

async function loadCatalog(): Promise<Item[]> {
  try {
    return await getItems()
  } catch (error) {
    const reason = message(error).replace(/[.!?]+$/, '')
    throw new Error(`Не удалось загрузить каталог: ${reason}. Повторите попытку.`, { cause: error })
  }
}

export function start(): void {
  const form = element('booking-form')
  const categoryElement = element('category')
  const comment = element('comment')
  if (
    !(form instanceof HTMLFormElement) ||
    !(categoryElement instanceof HTMLSelectElement) ||
    !(comment instanceof HTMLTextAreaElement)
  ) {
    throw new Error('Проверьте форму, select и textarea в index.html')
  }
  const category = categoryElement
  const name = input('name')
  const email = input('email')
  const quantity = input('quantity')
  const search = input('search')
  const fields = { name, email, quantity, comment }
  const updateCommentCount = () => {
    element('comment-count').textContent = `${comment.value.length} / ${comment.maxLength}`
  }
  comment.addEventListener('input', updateCommentCount)
  element('quantity-hint').textContent = `От 1 до ${MAX_QUANTITY} комплектов в одной заявке`

  let items: Item[] = []
  let bookings: Booking[] = []
  let selectedId = ''
  let filters: Filters = { search: '', category: '' }
  let loaded = false
  let loading = false
  let saving = false

  const cards = new Map<string, ItemCard>()

  function storageWarning(text: string): void {
    const target = element('storage-message')
    target.hidden = false
    target.textContent = text
  }


  function feedback(
    area: 'form' | 'bookings',
    text: string,
    state: 'ok' | 'error' | 'retry' = 'ok',
  ): void {
    const target = element(`${area}-message`)
    target.textContent = text
    target.classList.toggle('feedback--error', state !== 'ok')
    button(`${area}-retry`).hidden = state !== 'retry'
  }

  function showErrors(errors: FieldErrors): void {
    element('error-itemId').textContent = errors.itemId || ''
    for (const key of ['name', 'email', 'quantity', 'comment'] as const) {
      element(`error-${key}`).textContent = errors[key] || ''
      fields[key].setAttribute('aria-invalid', String(Boolean(errors[key])))
    }
  }

  function selectedItem(): Item | undefined {
    return items.find((item) => item.id === selectedId)
  }

  function updateCards(): void {
    for (const item of items) {
      const card = cards.get(item.id)
      if (card) card.data = { item, selected: item.id === selectedId, disabled: saving || loading }
    }
  }

  function renderDetails(): void {
    const item = selectedItem()
    element('details-title').textContent = item?.title || 'Комплект не выбран'
    element('details-description').textContent =
      item?.description || 'Выберите комплект в каталоге, чтобы посмотреть описание и остаток.'
    element('details-facts').hidden = !item
    element('details-feature').textContent = item?.feature || ''
    element('details-remaining').textContent = item
      ? `${item.remaining} из ${item.capacity} комплектов`
      : ''
    element('form-selection').textContent = item
      ? `Комплект: ${item.title}`
      : 'Сначала выберите комплект в каталоге.'
  }

  function renderCatalog(): void {
    const query = filters.search.trim().toLocaleLowerCase('ru')
    const visible = items.filter(
      (item) =>
        (item.title.toLocaleLowerCase('ru').includes(query) ||
          item.description.toLocaleLowerCase('ru').includes(query)) &&
        (!filters.category || item.category === filters.category),
    )
    element('result-count').textContent = loaded ? `${visible.length} из ${items.length}` : ''
    const empty = element('catalog-empty')
    empty.hidden = visible.length > 0
    empty.textContent = !loaded
      ? 'Каталог пока не загружен. Нажмите "Обновить данные".'
      : items.length === 0
        ? 'В каталоге пока нет комплектов.'
        : 'Ничего не найдено. Измените запрос или сбросьте фильтры выше.'
    const nodes = visible.map((item) => {
      let card = cards.get(item.id)
      if (!card) {
        card = new ItemCard()
        card.dataset.testid = 'item-card'
        card.dataset.itemId = item.id
        cards.set(item.id, card)
      }
      return card
    })
    updateCards()
    element('items').replaceChildren(...nodes)
  }

  function renderBookings(): void {
    const list = element('bookings-list')
    element('booking-count').textContent = loaded
      ? `${bookings.filter((row) => row.status === 'active').length} активных`
      : ''
    list.replaceChildren()
    if (bookings.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'empty'
      empty.textContent = loaded
        ? 'Заявок пока нет. Выберите комплект в каталоге.'
        : 'Заявки пока не загружены.'
      list.append(empty)
    }
    for (const booking of bookings) {
      const article = document.createElement('article')
      article.className = 'booking'
      article.dataset.testid = 'booking'
      article.dataset.bookingId = booking.id
      const content = document.createElement('div')
      const title = document.createElement('h3')
      title.className = 'booking__title'
      title.textContent = items.find((item) => item.id === booking.itemId)?.title || booking.itemId
      const meta = document.createElement('p')
      meta.className = 'booking__meta'
      meta.textContent = `${booking.quantity} шт. / ${booking.name} / ${new Date(booking.createdAt).toLocaleString('ru-RU')}`
      const status = document.createElement('span')
      status.dataset.testid = 'booking-status'
      status.className = `booking__status${booking.status === 'cancelled' ? ' booking__status--cancelled' : ''}`
      status.textContent = statusLabel(booking.status)
      content.append(title, meta, status)
      if (booking.comment) {
        const note = document.createElement('p')
        note.className = 'booking__comment'
        note.textContent = booking.comment
        content.append(note)
      }
      article.append(content)
      if (booking.status === 'active') {
        const cancel = document.createElement('button')
        cancel.className = 'button button--quiet'
        cancel.type = 'button'
        cancel.textContent = 'Отменить заявку'
        cancel.dataset.cancelId = booking.id
        cancel.dataset.testid = 'cancel-booking'
        cancel.setAttribute(
          'aria-label',
          `Отменить заявку на "${title.textContent}", ${booking.quantity} шт.`,
        )
        cancel.disabled = saving || loading
        article.append(cancel)
      }
      list.append(article)
    }
  }

  function setBusy(busy: boolean): void {
    saving = busy
    form.setAttribute('aria-busy', String(busy))
    for (const field of Object.values(fields)) field.disabled = busy
    for (const id of ['save-draft', 'clear-form']) button(id).disabled = busy
    for (const id of ['refresh', 'form-retry', 'bookings-retry', 'submit'])
      button(id).disabled = busy || loading
    for (const cancel of document.querySelectorAll<HTMLButtonElement>('[data-cancel-id]'))
      cancel.disabled = busy || loading
    updateCards()
  }

  async function refresh(manual = false): Promise<boolean> {
    if (loading) return false
    loading = true
    setBusy(saving)
    element('catalog').setAttribute('aria-busy', 'true')
    const target = element('data-message')
    target.classList.remove('toolbar__message--error')
    target.textContent = 'Обновляем каталог и заявки...'
    try {
      const [nextItems, nextBookings] = await Promise.all([loadCatalog(), getBookings()])
      items = nextItems
      bookings = nextBookings
      loaded = true
      if (manual) {
        showErrors({})
        feedback('form', '')
        feedback('bookings', '')
      }
      if (selectedId && !selectedItem()) {
        selectedId = ''
        feedback(
          'form',
          'Комплект больше не найден. Остальные поля сохранены. Выберите другой комплект.',
          'error',
        )
      }
      renderCatalog()
      renderDetails()
      renderBookings()
      target.textContent = 'Каталог и заявки актуальны.'
      return true
    } catch (error) {
      target.classList.add('toolbar__message--error')
      target.textContent =
        error instanceof ApiError
          ? `${message(error)} ${loaded ? 'Показаны последние загруженные данные. ' : ''}Нажмите "Обновить данные".`
          : message(error)
      if (!loaded) {
        renderCatalog()
        renderBookings()
      }
      return false
    } finally {
      loading = false
      setBusy(saving)
      element('catalog').setAttribute('aria-busy', 'false')
    }
  }

  function persistFilters(): void {
    filters = { search: search.value, category: isCategory(category.value) ? category.value : '' }
    try {
      saveFilters(filters)
    } catch {
      storageWarning('Не удалось сохранить фильтры в этой вкладке. Поиск продолжает работать.')
    }
    renderCatalog()
  }

  search.addEventListener('input', persistFilters)
  category.addEventListener('change', persistFilters)
  button('reset-filters').addEventListener('click', () => {
    search.value = ''
    category.value = ''
    persistFilters()
  })
  element('items').addEventListener('defense-select', (event) => {
    if (saving || loading || !(event instanceof CustomEvent) || typeof event.detail !== 'string')
      return
    if (!items.some((item) => item.id === event.detail)) return
    selectedId = event.detail
    showErrors({})
    updateCards()
    renderDetails()
    feedback('form', '')
    if (window.matchMedia('(max-width: 700px)').matches) {
      element('details-title').focus()
    }
  })

  for (const id of ['refresh', 'form-retry', 'bookings-retry']) {
    button(id).addEventListener('click', async () => {
      if (saving || loading) return
      const updated = await refresh(true)
      if (id === 'refresh') return
      const area = id === 'form-retry' ? 'form' : 'bookings'
      if (!updated) feedback(area, 'Не удалось обновить данные. Попробуйте ещё раз.', 'retry')
      else if (!element(`${area}-message`).textContent) feedback(area, 'Данные обновлены.')
      element(`${area}-message`).focus()
    })
  }

  form.addEventListener('input', (event) => {
    const field = event.target
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return
    element(`error-${field.name}`).textContent = ''
    field.removeAttribute('aria-invalid')
    if (button('form-retry').hidden) feedback('form', '')
  })

  button('save-draft').addEventListener('click', () => {
    const draft: Draft = {
      itemId: selectedId,
      name: name.value,
      email: email.value,
      quantity: quantity.value,
      comment: comment.value,
    }
    try {
      saveDraft(draft)
      feedback('form', 'Черновик сохранён в этом браузере. Он ещё не резервирует комплект.')
    } catch {
      feedback(
        'form',
        'Черновик не сохранён: браузерное хранилище недоступно. Введённые поля оставлены.',
        'error',
      )
    }
  })

  function clearDraft(): void {
    try {
      removeDraft()
    } catch {
      storageWarning(
        'Не удалось удалить сохранённый черновик. При следующем открытии он может восстановиться.',
      )
    }
  }

  button('clear-form').addEventListener('click', () => {
    form.reset()
    updateCommentCount()
    selectedId = ''
    clearDraft()
    showErrors({})
    updateCards()
    renderDetails()
    feedback('form', 'Форма очищена. Заявки на сервере сохранены.')
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (saving || loading) return
    if (!loaded) {
      feedback('form', 'Каталог ещё не загружен. Обновите данные перед отправкой.', 'retry')
      element('form-message').focus()
      return
    }
    const result = validateForm(new FormData(form), selectedId)
    showErrors(result.ok ? {} : result.errors)
    if (!result.ok) {
      feedback('form', 'Проверьте выделенные поля.', 'error')
      const invalid = Object.values(fields).find(
        (field) => field.getAttribute('aria-invalid') === 'true',
      )
      if (invalid) invalid.focus()
      else element('error-itemId').focus()
      return
    }
    setBusy(true)
    feedback('bookings', '')
    feedback('form', 'Сохраняем заявку на сервере...')
    button('submit').textContent = 'Сохраняем...'
    try {
      await createBooking(result.data)
      form.reset()
      updateCommentCount()
      clearDraft()
      feedback('form', 'Заявка сохранена. Обновляем данные...')
      const updated = await refresh()
      if (!updated)
        feedback(
          'form',
          'Заявка сохранена. Но обновить данные не удалось. Обновите список без повторной отправки.',
          'retry',
        )
      else if (selectedItem())
        feedback('form', 'Заявка сохранена. Её можно отменить в списке ниже.')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CAPACITY_EXCEEDED') {
        element('data-message').textContent = 'Для проверки остатка обновите данные.'
        showErrors({ quantity: error.message })
        feedback('form', 'Заявка не создана. Обновите остаток или измените количество.', 'retry')
      } else if (
        error instanceof ApiError &&
        ['NETWORK_ERROR', 'INVALID_RESPONSE'].includes(error.code)
      ) {
        feedback(
          'form',
          `${error.message} Исход отправки неизвестен. Обновите список заявок перед повтором.`,
          'retry',
        )
      } else {
        feedback('form', message(error), 'error')
      }
    } finally {
      setBusy(false)
      button('submit').textContent = 'Забронировать комплект'
      if (quantity.getAttribute('aria-invalid') === 'true') quantity.focus()
      else element('form-message').focus()
    }
  })

  element('bookings-list').addEventListener('click', async (event) => {
    if (saving || loading || !(event.target instanceof HTMLButtonElement)) return
    const id = event.target.dataset.cancelId
    if (!id) return
    setBusy(true)
    feedback('bookings', 'Отменяем заявку...')
    try {
      await cancelBooking(id)
      showErrors({})
      feedback('form', '')
      const updated = await refresh()
      if (updated) feedback('bookings', 'Заявка отменена. Количество возвращено в остаток.')
      else
        feedback(
          'bookings',
          'Заявка отменена. Не удалось обновить список. Обновите данные.',
          'retry',
        )
    } catch (error) {
      feedback('bookings', `${message(error)} Обновите данные перед повтором отмены.`, 'retry')
    } finally {
      setBusy(false)
      element('bookings-message').focus()
    }
  })

  try {
    filters = loadFilters()
    search.value = filters.search
    category.value = filters.category
  } catch {
    storageWarning(
      'Сохранённые фильтры повреждены или недоступны. Можно искать заново; чужие данные не затронуты.',
    )
  }
  try {
    const draft = loadDraft()
    if (draft) {
      selectedId = draft.itemId
      name.value = draft.name
      email.value = draft.email
      quantity.value = draft.quantity
      comment.value = draft.comment
      feedback('form', 'Черновик восстановлен. Доступное количество проверяется заново.')
    }
  } catch {
    storageWarning(
      'Черновик повреждён или недоступен. Можно заполнить форму заново; другие данные браузера не изменены.',
    )
  }
  updateCommentCount()
  void refresh()
}
