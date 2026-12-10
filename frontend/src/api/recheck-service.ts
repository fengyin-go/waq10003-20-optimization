import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  applyReadingConfirmation,
  claimPrepTask,
  createCaseFromGroup,
  decideWaitEast,
  markEastArrived,
  performWestIndoor,
  qaConclusionText,
  qaItemText,
  qaNoteText,
  reconcileCase,
  registerForeignSupplement,
  scanScenarioGroups,
  submitFormalConclusion,
  type ActionResult,
  type RecheckCase,
} from '@/domain/recheck'
import { listRecheckCases, upsertRecheckCase } from '@/data/recheck-store'

// 面板与工作台之间的刷新事件（跨组件、跨动作链路）。
export const RECHECK_CHANGED_EVENT = 'survey:recheck-changed'

export function notifyRecheckChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(RECHECK_CHANGED_EVENT))
  }
}

export function formatNow(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatDate(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * 扫描读数档，确保每个识别到的西台棱镜复测轮次都有复测单；
 * 已存在的单子用最新读数快照对账（保留工作流状态）。
 * 成本：一次线性扫描 + 仅场景行的正则，3800 行也在毫秒级。
 */
export function syncScenarioCases(): RecheckCase[] {
  const rows = listRows('tsreading')
  const groups = scanScenarioGroups(rows)
  const cases = listRecheckCases()
  for (const group of groups) {
    const caseNo = `FC-XT-${group.token}`
    const existing = cases.find((item) => item.caseNo === caseNo)
    if (existing) {
      reconcileCase(existing, rows)
      upsertRecheckCase(existing)
    } else {
      const created = createCaseFromGroup(group, formatNow())
      upsertRecheckCase(created)
    }
  }
  return listRecheckCases()
}

function findCaseForRow(cases: RecheckCase[], rowId: number): RecheckCase | undefined {
  return cases.find((c) => {
    if (c.west?.rowId === rowId || c.east?.rowId === rowId) return true
    return c.foreign.some((f) => f.rowId === rowId)
  })
}

function nextRowId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

/**
 * 把复测单投影到质量检查台账（qacheck 模块）。
 * 同一复测单始终对应同一笔台账行（按 qaLedgerId / 附注标记幂等），
 * 台账「登记编号」使用工作台同一实际用号（RD-W18）。
 */
function projectQaLedger(c: RecheckCase): void {
  const qaRows = listRows('qacheck')
  const marker = `复测单:${c.caseNo}`
  let target = c.qaLedgerId != null ? qaRows.find((row) => Number(row.id) === c.qaLedgerId) : undefined
  if (!target) {
    target = qaRows.find((row) => String(row['附注'] ?? '').includes(marker))
  }
  if (!target) {
    target = qaRows.find(
      (row) => String(row['登记编号'] ?? '') === c.primaryRegNo && String(row['检查项'] ?? '').includes(c.caseNo),
    )
  }

  const fields: Record<string, string> = {
    检查项: qaItemText(c),
    检查结论: qaConclusionText(c),
    检查日期: formatDate(),
    登记编号: c.primaryRegNo,
    负责人: c.west?.owner || '原单复核员',
    生效版本: `v${Math.max(1, c.qaVersion)}`,
    附注: qaNoteText(c),
  }
  const nextStatus = c.formal.issued ? '已确认' : '待确认'

  if (target) {
    const unchanged =
      String(target['检查项'] ?? '') === fields['检查项'] &&
      String(target['检查结论'] ?? '') === fields['检查结论'] &&
      String(target['登记编号'] ?? '') === fields['登记编号'] &&
      String(target['附注'] ?? '') === fields['附注'] &&
      target.status === nextStatus
    c.qaLedgerId = Number(target.id)
    if (unchanged) return
    const updated: EntryRow = {
      ...target,
      ...fields,
      status: nextStatus,
      pending: nextStatus !== '已确认',
      abnormal: false,
    }
    const index = qaRows.findIndex((row) => Number(row.id) === Number(target!.id))
    qaRows[index] = updated
    saveRows('qacheck', [...qaRows])
  } else {
    const row: EntryRow = {
      id: nextRowId(qaRows),
      ...fields,
      status: nextStatus,
      pending: nextStatus !== '已确认',
      abnormal: false,
    }
    c.qaLedgerId = row.id
    c.qaVersion = 1
    saveRows('qacheck', [...qaRows, row])
  }
  c.qaVersion += 1
}

/**
 * 领取西面棱镜位置准备工作后，投影一笔观测组台账记录。
 * 同一复测单只投影一笔（prepTask.ledgerId / 任务用号幂等）。
 */
function projectPrepLedger(c: RecheckCase): void {
  if (!c.prepTask.claimed) return
  const observRows = listRows('observset')
  let target = c.prepTask.ledgerId != null
    ? observRows.find((row) => Number(row.id) === c.prepTask.ledgerId)
    : undefined
  const taskNo = c.prepTask.taskNo
  if (!target) {
    target = observRows.find((row) => String(row['登记编号'] ?? '') === taskNo)
  }
  const fields: Record<string, string> = {
    组名: `${c.prism}·西面位置准备组`,
    观测员: '观测组（仅核西面棱镜位置）',
    记录员: c.west?.owner || '原单复核员',
    登记编号: taskNo,
    负责人: '观测组',
    生效版本: 'v1',
    附注: `据${c.caseNo}原单（${c.primaryRegNo}）领取；工作范围：${c.prepTask.scope}；仅核西面棱镜位置，不含东面测面；关联复测单 ${c.caseNo}`,
  }
  if (target) {
    const index = observRows.findIndex((row) => Number(row.id) === Number(target!.id))
    observRows[index] = { ...target, ...fields, status: '待确认', pending: true, abnormal: false }
    c.prepTask.ledgerId = Number(target.id)
    saveRows('observset', [...observRows])
    return
  }
  const row: EntryRow = {
    id: nextRowId(observRows),
    ...fields,
    status: '待确认',
    pending: true,
    abnormal: false,
  }
  c.prepTask.ledgerId = row.id
  saveRows('observset', [...observRows, row])
}

function persist(c: RecheckCase): void {
  c.updatedAt = formatNow()
  upsertRecheckCase(c)
}

/**
 * 读数工作台「确认记录」成功后的业务挂钩：
 * 把该条真实读数并入对应西台棱镜复测轮次，并同步质量检查台账。
 * 重复点击（性能五次测量）按事件键与台账内容幂等处理。
 */
export function handleReadingConfirmed(row: EntryRow): ActionResult {
  const rows = listRows('tsreading')
  const fresh = rows.find((item) => Number(item.id) === Number(row.id)) ?? row
  let cases = listRecheckCases()
  let c = findCaseForRow(cases, Number(fresh.id))

  if (!c) {
    // 面板尚未扫描过（例如直接调用）：先做一次场景扫描建单。
    syncScenarioCases()
    cases = listRecheckCases()
    c = findCaseForRow(cases, Number(fresh.id))
  }
  if (!c) {
    return { ok: true, message: '该读数不属于西台棱镜复测轮次，仅完成原记录确认' }
  }

  const result = applyReadingConfirmation(c, fresh, formatNow())
  if (!result.ok) {
    notifyRecheckChanged()
    return result
  }

  // 西面锚点确认后建立/更新质量检查台账复测单；东/异组确认也刷新台账文案。
  if (c.west && (c.west.confirmed || c.west.arrivedExplicit)) {
    projectQaLedger(c)
  }
  persist(c)
  notifyRecheckChanged()
  return result
}

function requireCase(caseNo: string): RecheckCase | undefined {
  return listRecheckCases().find((item) => item.caseNo === caseNo)
}

export function doWestIndoor(caseNo: string, by?: string): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const result = performWestIndoor(c, formatNow(), by || c.west?.owner || '原单复核员')
  projectQaLedger(c)
  persist(c)
  notifyRecheckChanged()
  return result
}

export function doWaitEast(caseNo: string): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const result = decideWaitEast(c, formatNow())
  projectQaLedger(c)
  persist(c)
  notifyRecheckChanged()
  return result
}

export function claimPrepWork(caseNo: string): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const result = claimPrepTask(c, formatNow())
  if (result.ok) {
    projectPrepLedger(c)
    projectQaLedger(c)
  }
  persist(c)
  notifyRecheckChanged()
  return result
}

export function arriveEast(caseNo: string): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const result = markEastArrived(c, formatNow())
  projectQaLedger(c)
  persist(c)
  notifyRecheckChanged()
  return result
}

export function registerForeign(caseNo: string, rowId?: number): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const rows = listRows('tsreading')
  const row = rowId != null ? rows.find((item) => Number(item.id) === rowId) : undefined
  const result = registerForeignSupplement(c, row, formatNow())
  projectQaLedger(c)
  persist(c)
  notifyRecheckChanged()
  return result
}

export function submitFormal(caseNo: string): ActionResult {
  const c = requireCase(caseNo)
  if (!c) return { ok: false, message: '复测单不存在' }
  const result = submitFormalConclusion(c, formatNow())
  if (result.ok) {
    projectQaLedger(c)
  }
  persist(c)
  notifyRecheckChanged()
  return result
}

/** 供工作台「复测单」按钮按读数行定位单号。 */
export function caseNoForRow(row: EntryRow): string | null {
  const cases = listRecheckCases()
  const c = findCaseForRow(cases, Number(row.id))
  return c?.caseNo ?? null
}
