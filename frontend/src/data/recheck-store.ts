import type { RecheckCase } from '@/domain/recheck'

/**
 * 复测轮次台账（独立于 survey-station:entries 的读数/模块行）。
 * 单独成键：3800 条读数的大档在确认时不会被反复序列化；
 * 复测单数据量小，采用同步落盘，保证并发动作与重开后状态一致。
 */
const STORAGE_KEY = 'survey-station:recheck-cases:v1'

interface RecheckStoreData {
  cases: RecheckCase[]
  updatedAt: string
}

let cache: RecheckCase[] | null = null

function readStorage(): RecheckCase[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return []
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Partial<RecheckStoreData> | RecheckCase[]
    const cases = Array.isArray(parsed) ? parsed : parsed.cases ?? []
    return Array.isArray(cases) ? cases : []
  } catch {
    return []
  }
}

export function listRecheckCases(): RecheckCase[] {
  if (cache === null) cache = readStorage()
  return cache
}

export function getRecheckCase(caseNo: string): RecheckCase | undefined {
  return listRecheckCases().find((item) => item.caseNo === caseNo)
}

export function saveRecheckCases(cases: RecheckCase[]): void {
  cache = cases
  if (typeof window !== 'undefined' && window.localStorage) {
    const payload: RecheckStoreData = { cases, updatedAt: new Date().toISOString() }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }
}

export function upsertRecheckCase(caseItem: RecheckCase): RecheckCase[] {
  const cases = listRecheckCases()
  const index = cases.findIndex((item) => item.caseNo === caseItem.caseNo)
  if (index >= 0) {
    cases[index] = caseItem
  } else {
    cases.push(caseItem)
  }
  saveRecheckCases(cases)
  return cases
}

export function resetRecheckCases(): RecheckCase[] {
  cache = []
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY)
  }
  return cache
}

export function recheckStorageKey(): string {
  return STORAGE_KEY
}
