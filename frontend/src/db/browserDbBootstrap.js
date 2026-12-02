import initSqlJs from 'sql.js'
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { localDb } from './localDatabaseManager.js'

let configured = false

export function ensureBrowserSqliteConfigured() {
  if (configured) return
  configured = true
  localDb.setSqlLoader(() =>
    initSqlJs({
      locateFile: () => sqlWasmUrl,
    })
  )
}
