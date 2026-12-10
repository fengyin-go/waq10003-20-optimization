/**
 * 西台棱镜同轮复测领域逻辑（纯函数/纯状态机，不直接读写浏览器存储）。
 *
 * 业务规则（来自验收场景）：
 * 1. 一次“同轮复测”对应同一张西台棱镜复测单，西测面 RD-W18（359.8°）与
 *    东测面 RD-E18（0.2°）是合法的一对跨零度扇区观测；
 * 2. 另一组送来的 RD-A18（135.8°）是异组补件，只能登记留痕，
 *    任何情况下都不能顶替东面测面；
 * 3. 西面已确认后，当次可办：实办“单面室内核对（仅核西面棱镜位置）”→
 *    观测组可领一笔对应准备工作；或“决定等东面”→ 暂不领任务；
 * 4. 只有东、西两面都实际到齐，才能出具正式复测结论；
 * 5. 同一轮复测重复提交只记一次；已实办的西面核对在东面到齐后保留；
 * 6. 状态全部落事件时间线，已办范围重开仍可查，并兼容历史复测台账。
 */

import type { EntryRow } from '@/data/types'
import { parseAngle } from './angle-sector'

export type FaceRole = 'west' | 'east' | 'foreign' | 'unknown'

export interface FaceBinding {
  role: FaceRole
  /** 场景用号，如 RD-W18（优先取登记编号，否则取正文匹配到的编号） */
  code: string
  /** 读数行的数字 id（工作台 data-testid 与定位用） */
  rowId: number
  /** 登记编号列原值 */
  regNo: string
  angleText: string
  angle: number | null
  verticalAngleText: string
  slopeDistanceText: string
  owner: string
  status: string
  /** 行当前是否已确认 */
  confirmed: boolean
  /** 工作流中显式登记“到齐/到件”（例如东面原件迟到后补登记） */
  arrivedExplicit: boolean
  /** 异组补件的来源组（若数据中可识别） */
  sourceGroup: string
  /** 命中的识别线索，便于排查 */
  hints: string[]
}

export interface RecheckEvent {
  key: string
  at: string
  type: 'create' | 'confirm' | 'arrive' | 'indoor' | 'wait' | 'claim' | 'foreign' | 'formal' | 'update'
  text: string
}

export type CaseStatus =
  | 'draft' // 已从合成档识别出轮次，西面尚未确认
  | 'active' // 西面已确认，东面待齐，未做单面核对
  | 'waiting-east' // 原检查人决定先等东面
  | 'west-indoor-done' // 单面室内核对已实办
  | 'east-ready' // 东、西两面均实际到齐，可出正式结论
  | 'formal-done' // 正式复测结论已出具

export interface WestIndoorState {
  done: boolean
  at: string | null
  by: string
  scope: string
}

export interface PrepTaskState {
  claimed: boolean
  at: string | null
  scope: string
  /** 投影到观测组台账的行 id */
  ledgerId: number | null
  /** 准备工作用号，如 ZB-RD-W18 */
  taskNo: string
}

export interface FormalState {
  issued: boolean
  at: string | null
  conclusion: string
  /** 投影到质量检查台账的行 id */
  ledgerId: number | null
  submitCount: number
}

export interface RecheckCase {
  /** 复测单号，如 FC-XT-18 */
  caseNo: string
  /** 同轮分组键，如 xita-prism-18 */
  roundKey: string
  title: string
  station: string
  prism: string
  /** 轮次 token，如 "18" */
  roundToken: string
  /** 工作台与质量检查台账共用的实际用号（西面原读数编号） */
  primaryRegNo: string
  west: FaceBinding | null
  east: FaceBinding | null
  foreign: FaceBinding[]
  westIndoor: WestIndoorState
  waitEast: { decided: boolean; at: string | null; note: string }
  prepTask: PrepTaskState
  formal: FormalState
  events: RecheckEvent[]
  /** 质量检查台账投影行 id */
  qaLedgerId: number | null
  qaVersion: number
  status: CaseStatus
  createdAt: string
  updatedAt: string
  /** 历史复测（来自旧台账/旧数据的只读兼容记录） */
  historical?: boolean
}

export interface ActionResult {
  ok: boolean
  message: string
  duplicated?: boolean
}

export const STATION_NAME = '西台'
export const PRISM_NAME = '西台棱镜'
export const CASE_NO_PREFIX = 'FC-XT-'
export const PREP_NO_PREFIX = 'ZB-'
export const WEST_INDOOR_SCOPE = '仅核西面棱镜位置'

const CODE_PATTERNS: { role: Exclude<FaceRole, 'unknown'>; re: RegExp }[] = [
  { role: 'west', re: /RD[\s_-]?W\s*0*(\d+)/i },
  { role: 'east', re: /RD[\s_-]?E\s*0*(\d+)/i },
  { role: 'foreign', re: /RD[\s_-]?A\s*0*(\d+)/i },
]

const FACE_FIELD_KEYS = ['测面', '观测面', '面别', '测面别', '盘面', '观测测面']
const GROUP_FIELD_KEYS = ['来源组', '组别', '观测组', '送件组', '责任组']

function rowBlob(row: EntryRow): string {
  return Object.values(row)
    .map((value) => (value === null || value === undefined ? '' : String(value)))
    .join(' ')
}

function pickField(row: EntryRow, keys: string[]): string {
  for (const key of keys) {
    const value = row[key]
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim()
  }
  return ''
}

export interface CodeHit {
  code: string
  role: Exclude<FaceRole, 'unknown'>
  token: string
  source: '登记编号' | '附注/正文'
}

/** 从一条读数行中识别 RD-W18 / RD-E18 / RD-A18 一类场景用号。 */
export function extractCode(row: EntryRow): CodeHit | null {
  const regNo = String(row['登记编号'] ?? '').trim()
  for (const { role, re } of CODE_PATTERNS) {
    const hit = regNo.match(re)
    if (hit) {
      return { code: regNo.includes('RD') ? normalizeCode(regNo, hit[1], role) : `RD-${role[0].toUpperCase()}${hit[1]}`, role, token: hit[1], source: '登记编号' }
    }
  }
  const blob = rowBlob(row)
  for (const { role, re } of CODE_PATTERNS) {
    const hit = blob.match(re)
    if (hit) {
      return { code: `RD-${role[0].toUpperCase()}${hit[1]}`, role, token: hit[1], source: '附注/正文' }
    }
  }
  return null
}

function normalizeCode(regNo: string, token: string, role: FaceRole): string {
  // 保留登记编号里的原始写法（如 RD-W18），只在缺字母分隔时规范化。
  const compact = regNo.replace(/\s+/g, '')
  const m = compact.match(new RegExp(`RD[\\s_-]?${role[0].toUpperCase()}\\s*0*${token}$`, 'i'))
  if (m) {
    return `RD-${role[0].toUpperCase()}${token}`
  }
  return compact
}

function detectRoleByHints(row: EntryRow): { role: FaceRole; hints: string[]; group: string } {
  const hints: string[] = []
  const faceField = pickField(row, FACE_FIELD_KEYS)
  const blob = rowBlob(row)
  const group = pickField(row, GROUP_FIELD_KEYS)
  if (faceField) hints.push(`测面字段=${faceField}`)

  if (/异组|补件|另一组|外来|外组/.test(blob)) hints.push('正文含异组/补件线索')
  if (/西台|西面|西测面|西棱镜|西测/.test(blob) || /西/.test(faceField)) hints.push('西面线索')
  if (/东台|东面|东测面|东棱镜|东测/.test(blob) || /东/.test(faceField)) hints.push('东面线索')

  let role: FaceRole = 'unknown'
  if (/异组|补件|另一组|外来|外组/.test(blob)) role = 'foreign'
  else if (/西台|西面|西测面|西棱镜/.test(blob) || /西/.test(faceField)) role = 'west'
  else if (/东台|东面|东测面|东棱镜/.test(blob) || /东/.test(faceField)) role = 'east'
  return { role, hints, group }
}

/** 把一条读数行绑定为测面引用快照。 */
export function buildBinding(row: EntryRow, forcedRole?: FaceRole): FaceBinding {
  const codeHit = extractCode(row)
  const hint = detectRoleByHints(row)
  const role: FaceRole = forcedRole ?? codeHit?.role ?? hint.role
  const code = codeHit?.code ?? String(row['登记编号'] ?? `#${row.id}`)
  const angleText = String(row['水平角'] ?? '')
  return {
    role,
    code,
    rowId: Number(row.id),
    regNo: String(row['登记编号'] ?? ''),
    angleText,
    angle: parseAngle(angleText),
    verticalAngleText: String(row['垂直角'] ?? ''),
    slopeDistanceText: String(row['斜距'] ?? ''),
    owner: String(row['负责人'] ?? ''),
    status: String(row.status ?? ''),
    confirmed: String(row.status ?? '') === '已确认',
    arrivedExplicit: false,
    sourceGroup: hint.group || (/异组|补件|另一组/.test(rowBlob(row)) ? '异组补件组' : ''),
    hints: [...(codeHit ? [`用号识别=${codeHit.source}`] : []), ...hint.hints],
  }
}

export interface ScenarioGroup {
  token: string
  west: FaceBinding | null
  east: FaceBinding | null
  foreign: FaceBinding[]
  rows: EntryRow[]
}

/**
 * 扫描全部读数行，按 RD-W/E/A + 轮次号分组识别西台棱镜复测轮次。
 * 3800 行也只是一次线性扫描，且只对带场景用号的行做重解析。
 */
export function scanScenarioGroups(rows: EntryRow[]): ScenarioGroup[] {
  const groups = new Map<string, ScenarioGroup>()
  const ensure = (token: string): ScenarioGroup => {
    let group = groups.get(token)
    if (!group) {
      group = { token, west: null, east: null, foreign: [], rows: [] }
      groups.set(token, group)
    }
    return group
  }
  for (const row of rows) {
    const hit = extractCode(row)
    if (!hit) continue
    const group = ensure(hit.token)
    group.rows.push(row)
    const binding = buildBinding(row, hit.role)
    if (hit.role === 'west') {
      if (!group.west || binding.confirmed) group.west = binding
    } else if (hit.role === 'east') {
      if (!group.east || binding.confirmed) group.east = binding
    } else if (hit.role === 'foreign') {
      const existing = group.foreign.find((item) => item.rowId === binding.rowId || item.code === binding.code)
      if (!existing) group.foreign.push(binding)
    }
  }
  return [...groups.values()].filter((group) => group.west || group.east || group.foreign.length > 0)
}

export function caseNoForToken(token: string): string {
  return `${CASE_NO_PREFIX}${token}`
}

export function roundKeyForToken(token: string): string {
  return `xita-prism-${token}`
}

export function createCaseFromGroup(group: ScenarioGroup, at: string): RecheckCase {
  const primary = group.west?.code ?? group.east?.code ?? group.foreign[0]?.code ?? `RD-${group.token}`
  const caseNo = caseNoForToken(group.token)
  const c: RecheckCase = {
    caseNo,
    roundKey: roundKeyForToken(group.token),
    title: `${PRISM_NAME}复测单（第 ${group.token} 轮 · 跨零度扇区）`,
    station: STATION_NAME,
    prism: PRISM_NAME,
    roundToken: group.token,
    primaryRegNo: primary,
    west: group.west ? { ...group.west } : null,
    east: group.east ? { ...group.east } : null,
    foreign: group.foreign.map((item) => ({ ...item })),
    westIndoor: { done: false, at: null, by: '', scope: WEST_INDOOR_SCOPE },
    waitEast: { decided: false, at: null, note: '' },
    prepTask: { claimed: false, at: null, scope: WEST_INDOOR_SCOPE, ledgerId: null, taskNo: `${PREP_NO_PREFIX}${primary}` },
    formal: { issued: false, at: null, conclusion: '', ledgerId: null, submitCount: 0 },
    events: [],
    qaLedgerId: null,
    qaVersion: 0,
    status: 'draft',
    createdAt: at,
    updatedAt: at,
  }
  addEvent(c, 'create', 'create', at, `建立${caseNo}：${PRISM_NAME}同轮复测，主用号 ${primary}`)
  if (c.west) addEvent(c, 'faces-detected', 'update', at, describeFaces(c))
  return c
}

function describeFaces(c: RecheckCase): string {
  const parts: string[] = []
  if (c.west) parts.push(`西面 ${c.west.code}（${c.west.angleText}°）`)
  if (c.east) parts.push(`东面 ${c.east.code}（${c.east.angleText}°）`)
  c.foreign.forEach((f) => parts.push(`异组补件 ${f.code}（${f.angleText}°）`))
  return `识别到测面记录：${parts.join('；')}`
}

/** 用最新读数行刷新绑定快照（保留显式到件标记与工作流状态）。 */
export function reconcileCase(c: RecheckCase, rows: EntryRow[]): void {
  const byId = new Map<number, EntryRow>()
  for (const row of rows) byId.set(Number(row.id), row)

  const refresh = (binding: FaceBinding | null): FaceBinding | null => {
    if (!binding) return null
    const row = byId.get(binding.rowId) ?? rows.find((r) => String(r['登记编号'] ?? '') === binding.regNo && binding.regNo !== '')
    if (!row) return binding
    const fresh = buildBinding(row, binding.role)
    return { ...fresh, arrivedExplicit: binding.arrivedExplicit }
  }
  c.west = refresh(c.west)
  c.east = refresh(c.east)
  c.foreign = c.foreign.map((binding) => {
    const row = byId.get(binding.rowId)
    if (!row) return binding
    const fresh = buildBinding(row, 'foreign')
    return { ...fresh, arrivedExplicit: binding.arrivedExplicit }
  })
  c.primaryRegNo = c.west?.code ?? c.primaryRegNo
  c.prepTask.taskNo = `${PREP_NO_PREFIX}${c.primaryRegNo}`
  c.status = deriveStatus(c)
}

export function westActuallyReady(c: RecheckCase): boolean {
  return !!c.west && (c.west.confirmed || c.west.arrivedExplicit)
}

export function eastActuallyArrived(c: RecheckCase): boolean {
  // 关键约束：只有角色确为 east 的 RD-E18 才算东面到齐；
  // foreign（RD-A18 异组补件）永远不能顶替。
  return !!c.east && c.east.role === 'east' && (c.east.confirmed || c.east.arrivedExplicit)
}

export function bothFacesArrived(c: RecheckCase): boolean {
  return westActuallyReady(c) && eastActuallyArrived(c)
}

export function deriveStatus(c: RecheckCase): CaseStatus {
  if (c.formal.issued) return 'formal-done'
  if (bothFacesArrived(c)) return 'east-ready'
  if (c.westIndoor.done) return 'west-indoor-done'
  if (c.waitEast.decided) return 'waiting-east'
  if (westActuallyReady(c)) return 'active'
  return 'draft'
}

function addEvent(c: RecheckCase, key: string, type: RecheckEvent['type'], at: string, text: string): boolean {
  if (c.events.some((event) => event.key === key)) return false
  c.events.push({ key, at, type, text })
  return true
}

function touch(c: RecheckCase, at: string): void {
  c.updatedAt = at
  c.status = deriveStatus(c)
}

/** 读数表上的「确认记录」动作落库后调用：把该行并入对应复测轮次。 */
export function applyReadingConfirmation(c: RecheckCase, row: EntryRow, at: string): ActionResult {
  const binding = findBindingByRow(c, Number(row.id))
  if (!binding) {
    return { ok: false, message: `该记录不属于 ${c.caseNo} 西台棱镜复测轮次` }
  }
  // 以最新行刷新快照（行状态已是已确认）。
  const fresh = buildBinding(row, binding.role)
  Object.assign(binding, fresh, { arrivedExplicit: binding.arrivedExplicit })

  if (binding.role === 'west') {
    addEvent(
      c,
      `confirm:${binding.code}`,
      'confirm',
      at,
      `原检查人确认西面原读数 ${binding.code}：水平角 ${binding.angleText}°、斜距 ${binding.slopeDistanceText} m，绑定本条真实读数`,
    )
  } else if (binding.role === 'east') {
    binding.arrivedExplicit = true
    addEvent(
      c,
      `confirm:${binding.code}`,
      'arrive',
      at,
      `东面原件 ${binding.code}（水平角 ${binding.angleText}°、斜距 ${binding.slopeDistanceText} m）确认到齐，东、西测面配对成立`,
    )
  } else {
    addEvent(
      c,
      `confirm:${binding.code}`,
      'foreign',
      at,
      `另一组补件 ${binding.code}（水平角 ${binding.angleText}°、斜距 ${binding.slopeDistanceText} m）已登记，属异组补件，不能顶替东面 ${c.east?.code ?? 'RD-E18'}`,
    )
  }
  touch(c, at)
  return { ok: true, message: `${binding.code} 已并入 ${c.caseNo}` }
}

function findBindingByRow(c: RecheckCase, rowId: number): FaceBinding | null {
  if (c.west?.rowId === rowId) return c.west
  if (c.east?.rowId === rowId) return c.east
  return c.foreign.find((item) => item.rowId === rowId) ?? null
}

/** 办理已合格的单面室内核对（仅核西面棱镜位置）。幂等：已办则保留并提示。 */
export function performWestIndoor(c: RecheckCase, at: string, by = '原单复核员'): ActionResult {
  if (!c.west) return { ok: false, message: '还没有西面 RD-W18 记录，无法办理单面室内核对' }
  if (!westActuallyReady(c)) {
    return { ok: false, message: '西面 RD-W18 尚未确认，先在筛选结果中确认该条原读数' }
  }
  if (c.westIndoor.done) {
    return { ok: true, duplicated: true, message: '西面单面室内核对已实办，结果继续保留，不重复办理' }
  }
  c.westIndoor = { done: true, at, by, scope: WEST_INDOOR_SCOPE }
  addEvent(
    c,
    'west-indoor:done',
    'indoor',
    at,
    `实办单面室内核对：${WEST_INDOOR_SCOPE}（依据 ${c.west.code}，水平角 ${c.west.angleText}°、斜距 ${c.west.slopeDistanceText} m）`,
  )
  touch(c, at)
  return { ok: true, message: '单面室内核对已实办，观测组可凭原单领取西面棱镜位置准备工作' }
}

/** 决定先等东面原件：观测组暂不领取准备工作。 */
export function decideWaitEast(c: RecheckCase, at: string, note = '等待东面 RD-E18 原件到齐后再共同复核'): ActionResult {
  if (c.waitEast.decided) {
    return { ok: true, duplicated: true, message: '已记录“等待东面”的决定，观测组暂不领取准备工作' }
  }
  c.waitEast = { decided: true, at, note }
  addEvent(c, 'wait-east:decision', 'wait', at, `原检查人决定当次等东面：${note}；观测组暂不领取西面准备工作`)
  touch(c, at)
  return { ok: true, message: '已决定等待东面，观测组暂不领取该项准备工作' }
}

/** 观测组凭原单领取仅核西面棱镜位置的准备工作。 */
export function claimPrepTask(c: RecheckCase, at: string): ActionResult & { taskNo?: string } {
  if (!c.westIndoor.done) {
    return { ok: false, message: '单面室内核对尚未实办，观测组不能领取这项准备工作' }
  }
  if (c.prepTask.claimed) {
    return { ok: true, duplicated: true, message: `准备工作 ${c.prepTask.taskNo} 已领取，台账保持同一笔`, taskNo: c.prepTask.taskNo }
  }
  c.prepTask = { ...c.prepTask, claimed: true, at, scope: WEST_INDOOR_SCOPE }
  addEvent(
    c,
    'prep-claim:done',
    'claim',
    at,
    `观测组凭 ${c.caseNo} 原单领取准备工作 ${c.prepTask.taskNo}：${WEST_INDOOR_SCOPE}（不含东面测面）`,
  )
  touch(c, at)
  return { ok: true, message: `观测组已领取 ${c.prepTask.taskNo}：${WEST_INDOOR_SCOPE}`, taskNo: c.prepTask.taskNo }
}

/** 显式登记东面原件到齐（例如迟到原件送达）。 */
export function markEastArrived(c: RecheckCase, at: string): ActionResult {
  if (!c.east) {
    return { ok: false, message: '当前轮次未识别到东面 RD-E18 记录，不能登记东面到齐' }
  }
  if (eastActuallyArrived(c)) {
    return { ok: true, duplicated: true, message: `东面 ${c.east.code} 已实际到齐` }
  }
  c.east.arrivedExplicit = true
  addEvent(c, 'east-arrive:explicit', 'arrive', at, `东面原件 ${c.east.code}（水平角 ${c.east.angleText}°、斜距 ${c.east.slopeDistanceText} m）登记到齐`)
  touch(c, at)
  return { ok: true, message: `东面 ${c.east.code} 已到齐` }
}

/** 登记异组补件（RD-A18 类），只留痕，不参与东面配对。 */
export function registerForeignSupplement(c: RecheckCase, row: EntryRow | undefined, at: string): ActionResult {
  let binding = c.foreign.find((item) => row && item.rowId === Number(row.id))
  if (!binding && row) {
    binding = buildBinding(row, 'foreign')
    c.foreign.push(binding)
  }
  if (!binding) return { ok: false, message: '没有可登记的异组补件记录' }
  const key = `foreign-register:${binding.code}`
  const added = addEvent(
    c,
    key,
    'foreign',
    at,
    `登记异组补件 ${binding.code}（水平角 ${binding.angleText}°、斜距 ${binding.slopeDistanceText} m，来源：${binding.sourceGroup || '另一组'}）；仅作补件留痕，不顶替东面 ${c.east?.code ?? 'RD-E18'}`,
  )
  binding.arrivedExplicit = true
  touch(c, at)
  return { ok: true, duplicated: !added, message: added ? `异组补件 ${binding.code} 已登记（不计入东面）` : `异组补件 ${binding.code} 已登记过` }
}

/** 提交正式复测结论：两面实际到齐才允许；重复提交只记一次。 */
export function submitFormalConclusion(c: RecheckCase, at: string): ActionResult {
  if (c.formal.issued) {
    c.formal.submitCount += 1
    return { ok: true, duplicated: true, message: `同一次复测 ${c.caseNo} 的正式结论已记录，重复提交只记一次；已办西面核对保留` }
  }
  if (!bothFacesArrived(c)) {
    const missing: string[] = []
    if (!westActuallyReady(c)) missing.push(`西面 ${c.west?.code ?? 'RD-W18'} 未确认`)
    if (!eastActuallyArrived(c)) missing.push(`东面 ${c.east?.code ?? 'RD-E18'} 未实际到齐（异组补件 ${c.foreign.map((f) => f.code).join('、') || 'RD-A18'} 不能顶替）`)
    return { ok: false, message: `两面尚未全部实际到齐，不能出正式复测结论：${missing.join('；')}` }
  }
  const west = c.west!
  const east = c.east!
  const indoorText = c.westIndoor.done ? `已先行实办${WEST_INDOOR_SCOPE}并保留结果；` : ''
  const conclusion =
    `${c.prism}跨零度扇区同轮复测合格：西面 ${west.code} 水平角 ${west.angleText}°、斜距 ${west.slopeDistanceText} m；` +
    `东面 ${east.code} 水平角 ${east.angleText}°、斜距 ${east.slopeDistanceText} m；` +
    `${indoorText}东、西两测面均实际到齐，角值跨 0° 闭合，正式复测结论：合格。`
  c.formal = { issued: true, at, conclusion, ledgerId: c.formal.ledgerId, submitCount: 1 }
  addEvent(c, 'formal:submit', 'formal', at, `出具正式复测结论（第 1 次提交）：${conclusion}`)
  touch(c, at)
  return { ok: true, message: `正式复测结论已出具并写入质量检查台账（${c.caseNo}）` }
}

/** 当前实际采用的观测办法（台账文案随实际办理进度变化）。 */
export function actualMethodLabel(c: RecheckCase): string {
  if (c.formal.issued) {
    return c.westIndoor.done ? '东、西两测面扇区复核（含已实办的西面单面室内核对）' : '东、西两测面共同扇区复核'
  }
  if (c.westIndoor.done) return '单面室内核对（仅核西面棱镜位置，已合格先行）'
  if (c.waitEast.decided) return '跨零度扇区复核（西面已确认，决定等待东面原件）'
  return '跨零度扇区复核（西面已确认，东面原件待齐）'
}

/** 质量检查台账「检查项」。 */
export function qaItemText(c: RecheckCase): string {
  return `${c.prism}复测单 ${c.caseNo}（用号 ${c.primaryRegNo}）· ${actualMethodLabel(c)}`
}

/** 质量检查台账「检查结论」。 */
export function qaConclusionText(c: RecheckCase): string {
  if (c.formal.issued) return c.formal.conclusion
  const parts: string[] = []
  parts.push(`当前办理状态：${statusLabel(c.status)}；实际采用观测办法：${actualMethodLabel(c)}。`)
  if (c.west) parts.push(`西面 ${c.west.code}：水平角 ${c.west.angleText}°、斜距 ${c.west.slopeDistanceText} m（${c.west.confirmed || c.west.arrivedExplicit ? '已确认' : '待确认'}）。`)
  if (c.east) parts.push(`东面 ${c.east.code}：水平角 ${c.east.angleText}°、斜距 ${c.east.slopeDistanceText} m（${eastActuallyArrived(c) ? '已实际到齐' : '原件迟到，未到齐'}）。`)
  c.foreign.forEach((f) => parts.push(`异组补件 ${f.code}：水平角 ${f.angleText}°，仅登记，不顶替东面。`))
  if (c.westIndoor.done) parts.push(`西面单面室内核对已实办（${c.westIndoor.at ?? ''}），范围：${c.westIndoor.scope}，结果保留。`)
  if (c.prepTask.claimed) parts.push(`观测组已领准备工作 ${c.prepTask.taskNo}：${c.prepTask.scope}。`)
  if (c.waitEast.decided) parts.push('原检查人决定等待东面，观测组暂不领取准备工作。')
  if (!bothFacesArrived(c)) parts.push('待东、西两面实际到齐后方可出具正式复测结论。')
  return parts.join('')
}

/** 质量检查台账「附注」：机器可核对的用号与关联关系。 */
export function qaNoteText(c: RecheckCase): string {
  const lines = [
    `复测单:${c.caseNo}`,
    `轮次:${c.roundToken}`,
    `台账用号:${c.primaryRegNo}（与全站仪读数工作台登记编号一致）`,
    `测面配对:${c.west?.code ?? '无西面'}=${c.west?.angleText ?? '-'}° / ${c.east?.code ?? '无东面'}=${c.east?.angleText ?? '-'}°`,
    `斜距:西=${c.west?.slopeDistanceText ?? '-'}m;东=${c.east?.slopeDistanceText ?? '-'}m`,
    `异组补件:${c.foreign.map((f) => `${f.code}@${f.angleText}°`).join('|') || '无'}（不得顶替东面）`,
    `西面室内核对:${c.westIndoor.done ? `已办@${c.westIndoor.at ?? ''}` : '未办'}`,
    `准备工作:${c.prepTask.claimed ? `${c.prepTask.taskNo}已领` : '未领'}`,
    `正式结论:${c.formal.issued ? `已出@${c.formal.at ?? ''}` : '未出'}`,
  ]
  return lines.join('；')
}

export function statusLabel(status: CaseStatus): string {
  switch (status) {
    case 'draft':
      return '待西面确认'
    case 'active':
      return '西面已确认·东面待齐'
    case 'waiting-east':
      return '已决定等东面'
    case 'west-indoor-done':
      return '西面单面核对已办'
    case 'east-ready':
      return '两面到齐·待出结论'
    case 'formal-done':
      return '正式复测已结论'
  }
}
