import { describe, it, expect } from 'vitest'
import {
  parseAngle,
  parseSectorQuery,
  angleInSector,
  matchAngleQuery,
} from '@/domain/angle-sector'
import { filterRows as filterTsReading } from '@/domain/tsreading'
import type { EntryRow } from '@/data/types'

function row(partial: Partial<EntryRow> & { id: number; 水平角: string | number }): EntryRow {
  return {
    status: '待确认',
    pending: true,
    abnormal: false,
    垂直角: '90.0',
    斜距: '100.00',
    登记编号: `RD-${partial.id}`,
    负责人: '测试员',
    生效版本: 'v1',
    附注: '',
    ...partial,
  } as EntryRow
}

describe('水平角解析', () => {
  it('解析十进制与带单位写法', () => {
    expect(parseAngle('359.8')).toBeCloseTo(359.8)
    expect(parseAngle('0.2°')).toBeCloseTo(0.2)
    expect(parseAngle(359.8)).toBeCloseTo(359.8)
    expect(parseAngle('359°48′')).toBeCloseTo(359.8)
    expect(parseAngle('135.8度')).toBeCloseTo(135.8)
    expect(parseAngle('')).toBeNull()
    expect(parseAngle('abc')).toBeNull()
  })

  it('扇区表达式识别各种分隔符与跨零度方向', () => {
    const enDash = parseSectorQuery('359.8–0.2')
    expect(enDash).toMatchObject({ start: 359.8, end: 0.2, wrap: true })
    expect(parseSectorQuery('359.8-0.2')?.wrap).toBe(true)
    expect(parseSectorQuery('359.8~0.2')?.wrap).toBe(true)
    expect(parseSectorQuery('359.8 至 0.2')?.wrap).toBe(true)
    const normal = parseSectorQuery('10.0–20.0')
    expect(normal).toMatchObject({ start: 10, end: 20, wrap: false })
    expect(parseSectorQuery('359.8')).toBeNull()
  })

  it('跨零度扇区包含两端与零度附近，排除 135.8', () => {
    const sector = parseSectorQuery('359.8–0.2')!
    expect(angleInSector(parseAngle('359.8')!, sector)).toBe(true)
    expect(angleInSector(parseAngle('0.2')!, sector)).toBe(true)
    expect(angleInSector(parseAngle('359.95')!, sector)).toBe(true)
    expect(angleInSector(parseAngle('0.0')!, sector)).toBe(true)
    expect(angleInSector(parseAngle('0.1')!, sector)).toBe(true)
    expect(angleInSector(parseAngle('0.3')!, sector)).toBe(false)
    expect(angleInSector(parseAngle('135.8')!, sector)).toBe(false)
    expect(angleInSector(parseAngle('180')!, sector)).toBe(false)
  })

  it('普通单角查询保持旧子串行为并兼容数值等价写法', () => {
    expect(matchAngleQuery('359.8', '359.8')).toBe(true)
    expect(matchAngleQuery('359.80', '359.8')).toBe(true)
    expect(matchAngleQuery('359.8°', '359.8')).toBe(true)
    expect(matchAngleQuery('0.2', '0.2')).toBe(true)
    expect(matchAngleQuery('359.9', '359.8')).toBe(false)
  })

  it('tsreading 筛选：359.8–0.2 一次查到 RD-W18 与 RD-E18，排除 RD-A18', () => {
    const rows = [
      row({ id: 1, 水平角: '359.8', 斜距: '128.456', 登记编号: 'RD-W18' }),
      row({ id: 2, 水平角: '0.2', 斜距: '128.512', 登记编号: 'RD-E18' }),
      row({ id: 3, 水平角: '135.8', 斜距: '96.77', 登记编号: 'RD-A18' }),
      row({ id: 4, 水平角: '12.3', 登记编号: 'TSRE-0004' }),
    ]
    const sectorHits = filterTsReading(rows, { 水平角: '359.8–0.2' })
    const codes = sectorHits.map((r) => r['登记编号'])
    expect(codes).toContain('RD-W18')
    expect(codes).toContain('RD-E18')
    expect(codes).not.toContain('RD-A18')

    const singleHits = filterTsReading(rows, { 水平角: '359.8' })
    expect(singleHits.map((r) => r['登记编号'])).toEqual(['RD-W18'])
  })

  it('3800 行合成档扇区筛选正确且只返回扇区内记录', () => {
    const rows: EntryRow[] = []
    for (let i = 1; i <= 3800; i += 1) {
      const angle = ((i * 0.731) % 360).toFixed(3)
      rows.push(row({ id: i, 水平角: angle, 登记编号: `TSRE-${String(i).padStart(4, '0')}` }))
    }
    rows.push(
      row({ id: 3801, 水平角: '359.8', 斜距: '128.456', 登记编号: 'RD-W18' }),
      row({ id: 3802, 水平角: '0.2', 斜距: '128.512', 登记编号: 'RD-E18' }),
      row({ id: 3803, 水平角: '135.8', 斜距: '96.77', 登记编号: 'RD-A18' }),
    )
    const hits = filterTsReading(rows, { 水平角: '359.8–0.2' })
    const codes = hits.map((r) => String(r['登记编号']))
    expect(codes).toContain('RD-W18')
    expect(codes).toContain('RD-E18')
    expect(codes).not.toContain('RD-A18')
    for (const hit of hits) {
      const a = parseAngle(String(hit['水平角']))!
      const sector = parseSectorQuery('359.8–0.2')!
      expect(angleInSector(a, sector)).toBe(true)
    }
  })
})
