import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'survey-station:entries'

/**
 * 写盘合并窗口：确认记录等高频动作只更新内存缓存并标记脏，
 * 序列化 + localStorage 写入合并到一个计时回调里执行，
 * 避免在 3800 条大档下把整档 JSON 序列化压进点击响应窗口。
 * 页面隐藏/卸载时会同步 flush，保证“重开后仍能查到本次确认”。
 */
const FLUSH_DEBOUNCE_MS = 80

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (!hasLocalStorage()) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
let listenersBound = false
// 只有应用自身通过 saveRows 改过内存缓存后才允许写盘，
// 避免“页面先加载示例档、外部脚本再写入合成档、随后 reload”时，
// pagehide  flush 用旧缓存覆盖外部播种的数据。
let dirty = false

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
    bindUnloadFlush()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

function writeToDisk(): void {
  if (!hasLocalStorage() || cache === null) return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache))
  dirty = false
}

/** 立即把内存缓存落盘（页面卸载、重置、验收需要即时持久化时调用）。 */
export function flushRows(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (!dirty) return
  writeToDisk()
}

function scheduleFlush(): void {
  if (!hasLocalStorage()) return
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    writeToDisk()
  }, FLUSH_DEBOUNCE_MS)
}

function bindUnloadFlush(): void {
  if (listenersBound || typeof window === 'undefined') return
  listenersBound = true
  const flush = () => flushRows()
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushRows()
  })
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  dirty = true
  scheduleFlush()
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  // 重置是显式动作，立即落盘，避免防抖窗口内重开看到旧数据。
  flushRows()
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
