import { createApp } from './app.mjs'
import { createStorage } from './storage.mjs'
import { dataFile, distDir, seedFile } from './config.mjs'

const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '127.0.0.1'
const storage = createStorage(dataFile, seedFile)
try {
  storage.read()
} catch (error) {
  console.error('Данные недоступны; API вернёт STORAGE_ERROR:', error.message)
}
const server = createApp(storage, distDir)
server.on('error', (error) => {
  console.error('Сервер не запущен:', error.message)
  process.exitCode = 1
})
server.listen(port, host, () => {
  console.log(`Робополка: http://${host}:${port}`)
  console.log(`Данные: ${dataFile}`)
})
