import { createStorage } from './storage.mjs'
import { dataFile, seedFile } from './config.mjs'

createStorage(dataFile, seedFile).reset()
console.log(`Учебные данные сброшены: ${dataFile}`)
