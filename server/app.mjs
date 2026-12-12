import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { canReserve, getRemaining } from '../src/domain/availability.ts'
import { isBookingInput, isRecord } from '../src/domain/validation.ts'

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function send(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(value))
}

async function readBody(request) {
  const mediaType = request.headers['content-type']?.split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json')
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Нужен Content-Type: application/json.')
  let body = ''
  request.setEncoding('utf8')
  for await (const chunk of request) {
    body += chunk
    if (body.length > 100_000)
      throw new HttpError(400, 'VALIDATION_ERROR', 'Слишком большой запрос.')
  }
  try {
    return JSON.parse(body)
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Тело запроса должно быть корректным JSON.')
  }
}

function routeFor(path) {
  if (path === '/api/items') return { kind: 'items', methods: ['GET'] }
  if (path === '/api/bookings') return { kind: 'bookings', methods: ['GET', 'POST'] }
  const item = path.match(/^\/api\/items\/([^/]+)$/)
  if (item) return { kind: 'item', id: item[1], methods: ['GET'] }
  const booking = path.match(/^\/api\/bookings\/([^/]+)$/)
  if (booking) return { kind: 'booking', id: booking[1], methods: ['PATCH'] }
  throw new HttpError(404, 'NOT_FOUND', 'Маршрут не найден.')
}

function serveStatic(request, response, path, distDir) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD')
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Разрешены GET и HEAD.')
  }
  const file = resolve(distDir, path === '/' ? 'index.html' : `.${path}`)
  if (!file.startsWith(`${resolve(distDir)}${sep}`))
    throw new HttpError(404, 'NOT_FOUND', 'Файл не найден.')
  let bytes
  try {
    bytes = readFileSync(file)
  } catch {
    throw new HttpError(404, 'NOT_FOUND', 'Файл не найден. Для страницы выполните npm run build.')
  }
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  }
  response.writeHead(200, {
    'Content-Type': `${types[extname(file)] || 'application/octet-stream'}; charset=utf-8`,
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(request.method === 'HEAD' ? undefined : bytes)
}

export function createApp(storage, distDir) {
  return createServer(async (request, response) => {
    try {
      let path
      try {
        path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
      } catch {
        throw new HttpError(404, 'NOT_FOUND', 'Некорректный адрес.')
      }
      if (!path.startsWith('/api/') && path !== '/api') {
        serveStatic(request, response, path, distDir)
        return
      }
      const route = routeFor(path)
      if (!route.methods.includes(request.method)) {
        response.setHeader('Allow', route.methods.join(', '))
        throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается для этого адреса.')
      }

      let input
      if (request.method === 'POST' || request.method === 'PATCH') {
        input = await readBody(request)
        if (request.method === 'POST' && !isBookingInput(input))
          throw new HttpError(
            400,
            'VALIDATION_ERROR',
            'Проверьте комплект, имя, email, количество и комментарий. Лишние поля запрещены.',
          )
        if (
          request.method === 'PATCH' &&
          (!isRecord(input) || Object.keys(input).length !== 1 || input.status !== 'cancelled')
        )
          throw new HttpError(
            400,
            'VALIDATION_ERROR',
            'Для отмены передайте только поле status со значением "cancelled".',
          )
      }

      // После чтения тела до записи нет await: чтение, расчёт и запись идут последовательно.
      const data = storage.read()
      if (route.kind === 'items') {
        send(
          response,
          200,
          data.items.map((item) => ({ ...item, remaining: getRemaining(item, data.bookings) })),
        )
      } else if (route.kind === 'item') {
        const item = data.items.find((item) => item.id === route.id)
        if (!item) throw new HttpError(404, 'NOT_FOUND', 'Комплект не найден.')
        send(response, 200, { ...item, remaining: getRemaining(item, data.bookings) })
      } else if (request.method === 'GET') {
        // При одинаковом времени более поздняя запись в файле идёт первой.
        const bookings = [...data.bookings]
          .reverse()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        send(response, 200, bookings)
      } else if (request.method === 'POST') {
        const item = data.items.find((item) => item.id === input.itemId)
        if (!item) throw new HttpError(404, 'NOT_FOUND', 'Комплект не найден.')
        const remaining = getRemaining(item, data.bookings)
        if (!canReserve(input.quantity, remaining))
          throw new HttpError(
            409,
            'CAPACITY_EXCEEDED',
            `Недостаточно комплектов. Сейчас доступно: ${remaining}.`,
          )
        const booking = {
          id: randomUUID(),
          itemId: input.itemId,
          name: input.name.trim(),
          email: input.email.trim(),
          quantity: input.quantity,
          comment: input.comment ?? '',
          status: 'active',
          createdAt: new Date().toISOString(),
        }
        storage.write({ ...data, bookings: [...data.bookings, booking] })
        send(response, 201, booking)
      } else {
        const booking = data.bookings.find((booking) => booking.id === route.id)
        if (!booking) throw new HttpError(404, 'NOT_FOUND', 'Заявка не найдена.')
        const cancelled = { ...booking, status: 'cancelled' }
        if (booking.status !== 'cancelled') {
          storage.write({
            ...data,
            bookings: data.bookings.map((row) => (row.id === booking.id ? cancelled : row)),
          })
        }
        send(response, 200, cancelled)
      }
    } catch (error) {
      if (error instanceof HttpError) {
        send(response, error.status, { error: { code: error.code, message: error.message } })
      } else {
        console.error('Ошибка файлового хранилища:', error.message)
        send(response, 500, {
          error: {
            code: 'STORAGE_ERROR',
            message: 'Не удалось прочитать или сохранить данные. Изменение не подтверждено.',
          },
        })
      }
    }
  })
}
