import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const dataFile = resolve(root, process.env.DATA_DIR || '.runtime', 'database.json')
export const seedFile = resolve(root, 'data/seed.json')
export const distDir = resolve(root, 'dist')
