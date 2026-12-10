import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows, resetRows } from '@/data/local-store'
import { resetRecheckCases, listRecheckCases } from '@/data/recheck-store'
import { runAction, listEntries } from '@/api/local-service'
import {
  syncScenarioCases,
  handleReadingConfirmed,
  doWestIndoor,
  doWaitEast,
  claimPrepWork,
  arriveEast,
  registerForeign,
  submitFormal,
} from '@/api/recheck-service'
import { bothFacesArrived, eastActuallyArrived } from '@/domain/recheck'
import type { EntryRow } from '@/data/types'

function reading(
  id: number,
  code: string,
  angle: string,
  distance: string,
  status: EntryRow['status'] = '待确认',
  extra: Record<string, string> = {},
): EntryRow {
  return {
    id,
    status,
    pending: status !== '已确认',
    abnormal: false,
    水平角: angle,
    垂直角: '89.9',
    斜距: distance,
    登记编号: code,
    负责人: '西台观测员',
    生效版本: 'v1',
    附注: '',
    ...extra,
  }
}

function seedArchive(): EntryRow[] {
  const rows = [
    reading(1801, 'RD-W18', '359.8', '128.456'),
    reading(1802, 'RD-E18', '0.2', '128.512'),
    reading(1803, 'RD-A18', '135.8', '96.770', '待确认', { 负责人: '另一组补件组', 附注: '异组补件' }),
    reading(2001, 'RD-W20', '358.1', '77.100'),
    reading(2002, 'RD-E20', '1.9', '77.080'),
  ]
  saveRows('tsreading', rows)
  resetRows('qacheck')
  resetRows('observset')
  resetRecheckCases()
  return rows
}

function qaRows(): EntryRow[] {
  return listEntries('qacheck').items
}
function observRows(): EntryRow[] {
  return listEntries('observset').items
}

describe('西台棱镜同轮复测工作流', () => {
  beforeEach(() => {
    seedArchive()
  })

  it('扇区轮次自动识别 W/E/A，异组补件不充当东面', () => {
    const cases = syncScenarioCases()
    const c18 = cases.find((c) => c.caseNo === 'FC-XT-18')!
    expect(c18).toBeTruthy()
    expect(c18.west?.code).toBe('RD-W18')
    expect(c18.east?.code).toBe('RD-E18')
    expect(c18.foreign.map((f) => f.code)).toEqual(['RD-A18'])
    expect(eastActuallyArrived(c18)).toBe(false)
    expect(bothFacesArrived(c18)).toBe(false)
  })

  it('确认 RD-W18 后建立唯一质量检查台账复测单，用号与工作台一致；重复确认幂等', () => {
    const rows = listEntries('tsreading').items
    const w18 = rows.find((r) => r['登记编号'] === 'RD-W18')!
    syncScenarioCases()

    const first = runAction('tsreading', Number(w18.id), '确认记录')
    expect(first.ok).toBe(true)
    const hook1 = handleReadingConfirmed(w18)
    expect(hook1.ok).toBe(true)

    let qa = qaRows().filter((r) => String(r['检查项']).includes('FC-XT-18'))
    expect(qa).toHaveLength(1)
    expect(qa[0]['登记编号']).toBe('RD-W18')
    expect(String(qa[0]['附注'])).toContain('复测单:FC-XT-18')
    expect(String(qa[0]['检查结论'])).toContain('359.8')
    expect(String(qa[0]['检查结论'])).toContain('128.456')
    expect(String(qa[0]['附注'])).toContain('RD-E18')
    expect(String(qa[0]['附注'])).toContain('RD-A18')

    // 模拟性能五次测量中的重复点击：再确认四次
    for (let i = 0; i < 4; i += 1) {
      runAction('tsreading', Number(w18.id), '确认记录')
      handleReadingConfirmed(w18)
    }
    qa = qaRows().filter((r) => String(r['检查项']).includes('FC-XT-18'))
    expect(qa).toHaveLength(1)
    const c18 = listRecheckCases().find((c) => c.caseNo === 'FC-XT-18')!
    expect(c18.events.filter((e) => e.key === 'confirm:RD-W18')).toHaveLength(1)
    expect(c18.qaLedgerId).toBe(qa[0].id)
  })

  it('单面室内核对实办后才能领取仅核西面棱镜位置的准备工作，且台账投影唯一', () => {
    const w18 = listEntries('tsreading').items.find((r) => r['登记编号'] === 'RD-W18')!
    syncScenarioCases()
    runAction('tsreading', Number(w18.id), '确认记录')
    handleReadingConfirmed(w18)
    const caseNo = 'FC-XT-18'

    // 未实办室内核对时不能领任务
    const earlyClaim = claimPrepWork(caseNo)
    expect(earlyClaim.ok).toBe(false)

    const indoor = doWestIndoor(caseNo)
    expect(indoor.ok).toBe(true)
    const claim1 = claimPrepWork(caseNo)
    expect(claim1.ok).toBe(true)
    expect(claim1.duplicated).toBeFalsy()
    const claim2 = claimPrepWork(caseNo)
    expect(claim2.duplicated).toBe(true)

    const prep = observRows().filter((r) => String(r['登记编号']).startsWith('ZB-'))
    expect(prep).toHaveLength(1)
    expect(prep[0]['登记编号']).toBe('ZB-RD-W18')
    expect(String(prep[0]['附注'])).toContain('仅核西面棱镜位置')
    expect(String(prep[0]['组名'])).toContain('西台棱镜')

    const c18 = listRecheckCases().find((c) => c.caseNo === caseNo)!
    expect(c18.westIndoor.done).toBe(true)
    expect(c18.prepTask.claimed).toBe(true)
  })

  it('决定等东面时观测组暂不领准备工作', () => {
    const w20 = listEntries('tsreading').items.find((r) => r['登记编号'] === 'RD-W20')!
    syncScenarioCases()
    runAction('tsreading', Number(w20.id), '确认记录')
    handleReadingConfirmed(w20)

    const wait = doWaitEast('FC-XT-20')
    expect(wait.ok).toBe(true)
    const claim = claimPrepWork('FC-XT-20')
    expect(claim.ok).toBe(false)
    expect(observRows().some((r) => String(r['登记编号']).includes('RD-W20'))).toBe(false)

    const c20 = listRecheckCases().find((c) => c.caseNo === 'FC-XT-20')!
    expect(c20.waitEast.decided).toBe(true)
  })

  it('只有两面实际到齐才能出正式结论；RD-A18 不能顶替；重复提交只记一次且西面核对保留', () => {
    const rows = listEntries('tsreading').items
    const w18 = rows.find((r) => r['登记编号'] === 'RD-W18')!
    const e18 = rows.find((r) => r['登记编号'] === 'RD-E18')!
    const a18 = rows.find((r) => r['登记编号'] === 'RD-A18')!
    syncScenarioCases()

    runAction('tsreading', Number(w18.id), '确认记录')
    handleReadingConfirmed(w18)
    doWestIndoor('FC-XT-18')
    claimPrepWork('FC-XT-18')

    // 仅有西面 + 异组补件 A：不能出结论
    const blocked = submitFormal('FC-XT-18')
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('RD-E18')
    expect(blocked.message).toContain('RD-A18')

    // 登记异组补件留痕，仍不改变东面状态
    const foreign = registerForeign('FC-XT-18', Number(a18.id))
    expect(foreign.ok).toBe(true)
    const cBefore = listRecheckCases().find((c) => c.caseNo === 'FC-XT-18')!
    expect(eastActuallyArrived(cBefore)).toBe(false)

    // 东面迟到原件到齐（走表上确认 E18 的真实链路）
    runAction('tsreading', Number(e18.id), '确认记录')
    handleReadingConfirmed(e18)
    const cEast = listRecheckCases().find((c) => c.caseNo === 'FC-XT-18')!
    expect(eastActuallyArrived(cEast)).toBe(true)
    expect(bothFacesArrived(cEast)).toBe(true)
    // 已实办的西面核对保留
    expect(cEast.westIndoor.done).toBe(true)
    expect(cEast.prepTask.claimed).toBe(true)

    const submit1 = submitFormal('FC-XT-18')
    expect(submit1.ok).toBe(true)
    const submit2 = submitFormal('FC-XT-18')
    expect(submit2.duplicated).toBe(true)

    const cDone = listRecheckCases().find((c) => c.caseNo === 'FC-XT-18')!
    expect(cDone.formal.issued).toBe(true)
    expect(cDone.formal.submitCount).toBe(2)
    expect(cDone.westIndoor.done).toBe(true)

    // 质量检查台账只有一笔 FC-XT-18，且状态已确认、结论含两面真实角值与斜距
    const qa = qaRows().filter((r) => String(r['检查项']).includes('FC-XT-18'))
    expect(qa).toHaveLength(1)
    expect(qa[0].status).toBe('已确认')
    const conclusion = String(qa[0]['检查结论'])
    expect(conclusion).toContain('RD-W18')
    expect(conclusion).toContain('359.8')
    expect(conclusion).toContain('128.456')
    expect(conclusion).toContain('RD-E18')
    expect(conclusion).toContain('0.2')
    expect(conclusion).toContain('128.512')
    expect(conclusion).toContain('仅核西面棱镜位置')
    // 异组补件不得被写成东面
    expect(conclusion).not.toContain('RD-A18 水平角 135.8；东面')
  })

  it('显式登记东面到齐也能解锁正式结论', () => {
    const w18 = listEntries('tsreading').items.find((r) => r['登记编号'] === 'RD-W18')!
    syncScenarioCases()
    runAction('tsreading', Number(w18.id), '确认记录')
    handleReadingConfirmed(w18)

    const arrive = arriveEast('FC-XT-18')
    expect(arrive.ok).toBe(true)
    const result = submitFormal('FC-XT-18')
    expect(result.ok).toBe(true)
  })
})
