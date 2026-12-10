import type { EntryRow } from '@/data/types'
import { matchAngleQuery } from './angle-sector'

export const MODULE = 'tsreading'
export const ENTITY = '全站仪读数'
export const NAME = '全站仪读数'
export const OPERATION_TERM = "确认记录"
export const FIELDS = ["水平角", "垂直角", "斜距", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["水平角", "垂直角", "斜距"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认记录": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

/** 水平角字段名：扇区/单角查询都作用在这一列。 */
export const ANGLE_FIELD = '水平角'

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 全站仪读数专用筛选：
 * - 「水平角」列支持跨零度扇区表达式（359.8–0.2）与原单角检索（359.8）；
 * - 其余字段保持通用子串包含。
 */
export function filterRows(rows: EntryRow[], filters: Record<string, string>): EntryRow[] {
  const pairs = Object.entries(filters).filter(([, value]) => String(value ?? '').trim() !== '')
  if (pairs.length === 0) {
    return rows
  }
  return rows.filter((row) =>
    pairs.every(([field, value]) => {
      const query = String(value ?? '').trim()
      if (field === ANGLE_FIELD) {
        return matchAngleQuery(row[ANGLE_FIELD], query)
      }
      return String(row[field] ?? '').includes(query)
    }),
  )
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
