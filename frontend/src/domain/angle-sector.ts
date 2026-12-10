/**
 * 水平角解析与跨零度扇区匹配（全站仪读数专用）。
 *
 * 业务约定：
 * - 角度以十进制度存储为主（如 "359.8"、"0.2"、359.8），兼容带 °/度 后缀与
 *   度分秒写法（359°48′、359度48分）。
 * - 扇区表达式 `359.8–0.2` 表示沿角度增大方向跨过 0° 的扇区：
 *   start > end 时命中 `angle >= start` 或 `angle <= end`；
 *   start <= end 时命中闭区间 [start, end]。
 * - 普通单角查询（如 `359.8`）保持原有子串检索习惯，同时做数值归一，
 *   使 `359.8` 能命中 `359.80`、`359.8°` 等等价写法。
 */

export const FULL_CIRCLE = 360
const ANGLE_EPS = 1e-9

/** 把任意角度归一化到 [0, 360)。 */
export function normalizeAngle(value: number): number {
  if (!Number.isFinite(value)) return Number.NaN
  const wrapped = value % FULL_CIRCLE
  return wrapped < 0 ? wrapped + FULL_CIRCLE : wrapped
}

/**
 * 解析角度文本/数值为十进制度（[0,360) 归一）。无法解析返回 null。
 */
export function parseAngle(input: unknown): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? normalizeAngle(input) : null
  }
  const raw = String(input ?? '').trim()
  if (!raw) return null

  // 度分秒 / 度分写法：359°48′12″、359度48分、0°12′
  const dms = raw.match(
    /(-?\d+(?:\.\d+)?)\s*[°度]\s*(?:(\d+(?:\.\d+)?)\s*[′'分]\s*)?(?:(\d+(?:\.\d+)?)\s*[″"秒]\s*)?/,
  )
  if (dms) {
    const degrees = Number(dms[1])
    const minutes = dms[2] ? Number(dms[2]) / 60 : 0
    const seconds = dms[3] ? Number(dms[3]) / 3600 : 0
    const sign = degrees < 0 ? -1 : 1
    return normalizeAngle(degrees + sign * (minutes + seconds))
  }

  // 纯十进制（允许带 °、度、空白等装饰）
  const cleaned = raw.replace(/[°度′'″"分秒\s]/g, '')
  if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return normalizeAngle(Number(cleaned))
  }
  return null
}

export interface AngleSector {
  /** 扇区起点角（度，归一化） */
  start: number
  /** 扇区终点角（度，归一化） */
  end: number
  /** 是否跨过 0°（start > end） */
  wrap: boolean
  /** 原始查询文本 */
  raw: string
}

// 支持的区间分隔符：各种破折号、波浪号、中文“至/到”、箭头、逗号、顿号。
const SECTOR_SPLIT_RE = /\s*(?:–|—|−|~|～|至|到|→|=>|,|，|、|-)\s*/

/**
 * 解析扇区查询表达式。不是扇区表达式（不含合法的两端角度）时返回 null。
 * 例如 "359.8–0.2" -> { start: 359.8, end: 0.2, wrap: true }
 */
export function parseSectorQuery(query: string): AngleSector | null {
  const raw = String(query ?? '').trim()
  if (!raw) return null
  if (!/[–—−~～至到→,，、-]/.test(raw)) return null
  const parts = raw.split(SECTOR_SPLIT_RE).map((part) => part.trim()).filter(Boolean)
  if (parts.length !== 2) return null
  const start = parseAngle(parts[0])
  const end = parseAngle(parts[1])
  if (start === null || end === null) return null
  return { start, end, wrap: start > end, raw }
}

/** 判断角度是否落在扇区内（端点闭区间，浮点容差）。 */
export function angleInSector(angle: number, sector: AngleSector): boolean {
  const a = normalizeAngle(angle)
  if (!Number.isFinite(a)) return false
  if (sector.wrap) {
    return a >= sector.start - ANGLE_EPS || a <= sector.end + ANGLE_EPS
  }
  return a >= sector.start - ANGLE_EPS && a <= sector.end + ANGLE_EPS
}

/**
 * 水平角字段与查询词的匹配：
 * 1. 查询词是扇区表达式 -> 按扇区数值判定（跨零度自动 wrap）；
 * 2. 查询词是单角数值 -> 数值归一相等，或保留原有的字符串包含行为；
 * 3. 其他文本 -> 原有子串包含。
 */
export function matchAngleQuery(angleValue: unknown, query: string): boolean {
  const q = String(query ?? '').trim()
  if (!q) return true

  const sector = parseSectorQuery(q)
  if (sector) {
    const angle = parseAngle(angleValue)
    if (angle === null) {
      // 角度字段不是可解析数值时，退回字面包含，避免漏掉脏数据。
      return String(angleValue ?? '').includes(q)
    }
    return angleInSector(angle, sector)
  }

  // 普通单角查询：先走与旧版一致的子串快路径（3800 行下仍是亚毫秒级），
  // 命中即可返回；未命中再做数值归一，兼容 359.80 / 359.8° 等等价写法。
  const text = String(angleValue ?? '')
  if (text.includes(q)) return true
  const angle = parseAngle(angleValue)
  const queryAngle = parseAngle(q)
  if (angle !== null && queryAngle !== null && Math.abs(angle - queryAngle) <= ANGLE_EPS) {
    return true
  }
  return false
}

/** 生成扇区的人类可读描述，如 “359.8° → 0.2°（跨零度）”。 */
export function describeSector(sector: AngleSector): string {
  const wrapText = sector.wrap ? '（跨零度）' : ''
  return `${formatAngle(sector.start)}° → ${formatAngle(sector.end)}°${wrapText}`
}

export function formatAngle(value: number): string {
  // 去掉多余的尾零，但保留一位以上的有效小数。
  return String(Number(value.toFixed(6)))
}
