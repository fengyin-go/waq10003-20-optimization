<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <!-- 全站仪读数：跨零度扇区筛选（359.8–0.2 一次命中 RD-W18 与 RD-E18） -->
    <form v-if="isTsReading" class="sector-bar" data-testid="sector-bar" @submit.prevent="applySector">
      <span class="sector-title">跨零度扇区筛选</span>
      <label class="sector-field">
        <span>起始水平角（°）</span>
        <input
          v-model="sectorStart"
          class="sector-input"
          data-testid="sector-start"
          inputmode="decimal"
          placeholder="如 359.8"
          aria-label="扇区起始水平角"
        />
      </label>
      <span class="sector-dash" aria-hidden="true">–</span>
      <label class="sector-field">
        <span>终止水平角（°）</span>
        <input
          v-model="sectorEnd"
          class="sector-input"
          data-testid="sector-end"
          inputmode="decimal"
          placeholder="如 0.2"
          aria-label="扇区终止水平角"
        />
      </label>
      <button class="btn primary" type="submit" data-testid="sector-query">扇区查询</button>
      <button class="btn" type="button" data-testid="sector-preset-crosszero" @click="applyCrossZeroPreset">
        快捷扇区 359.8–0.2
      </button>
      <button class="btn ghost" type="button" data-testid="sector-clear" @click="clearSector">清除扇区</button>
      <span class="sector-hint">起始角大于终止角时按跨零度处理（≥起始 或 ≤终止）；下方「水平角」原单角查询保持可用，也可直接在该框输入 359.8–0.2。</span>
      <p v-if="sectorSummary" class="sector-summary" data-testid="sector-summary">{{ sectorSummary }}</p>
    </form>

    <form class="filter-bar" @submit.prevent="onQuerySubmit">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input
          v-model="filters[field]"
          :data-testid="`filter-${field}`"
          :placeholder="isTsReading && field === ANGLE_FIELD ? '单角如 359.8；扇区如 359.8–0.2' : `按${field}检索`"
        />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <!-- 全站仪读数：西台棱镜同轮复测工作区（确认 RD-W18 后同步质量检查台账） -->
    <RecheckWorkspace v-if="isTsReading" />

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in pagedRows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <template v-if="isTsReading">
              <button
                class="link verify-link"
                type="button"
                :data-testid="`verify-${row.id}`"
                @click="openVerify(row)"
              >
                原读数核对
              </button>
              <button
                class="link recheck-link"
                type="button"
                :data-testid="`recheck-open-${row.id}`"
                @click="openRecheck(row)"
              >
                复测单
              </button>
            </template>
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="pageCount > 1" class="pager" data-testid="pager">
      <button class="btn" type="button" data-testid="pager-prev" :disabled="page <= 1" @click="page = Math.max(1, page - 1)">
        上一页
      </button>
      <span class="pager-info" data-testid="pager-info">第 {{ page }} / {{ pageCount }} 页 · 每页 {{ pageSize }} 条（共 {{ total }} 条）</span>
      <button class="btn" type="button" data-testid="pager-next" :disabled="page >= pageCount" @click="page = Math.min(pageCount, page + 1)">
        下一页
      </button>
    </div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <ReadingVerifyModal
      v-if="verifyRow"
      :row="verifyRow"
      @close="closeVerify"
      @confirm="confirmVerify"
    />

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录<template v-if="pageCount > 1">，当前显示第 {{ page }} 页 {{ pagedRows.length }} 条</template></span>
      <span v-if="errorMessage" class="error-text" data-testid="page-error">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { handleReadingConfirmed, caseNoForRow } from '@/api/recheck-service'
import type { EntryRow } from '@/data/types'
import { ANGLE_FIELD } from '@/domain/tsreading'
import { describeSector, parseSectorQuery } from '@/domain/angle-sector'
import ReadingVerifyModal from '@/components/ReadingVerifyModal.vue'
import RecheckWorkspace from '@/views/tsreading/RecheckWorkspace.vue'
import { focusRecheckForRow, pushRecheckMessage, selectRecheckCase } from '@/views/tsreading/recheck-ui'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const isTsReading = meta.key === 'tsreading'
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

// 大档（3800 条）下表格分页渲染，保证首屏与查询后的响应轻量；数据层仍返回全部命中。
const pageSize = 50
const page = ref(1)
const pagedRows = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const pageCount = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
watch(pageCount, (count) => {
  if (page.value > count) page.value = count
})

// 扇区筛选状态（与「水平角」筛选框双向同义：框内可直接写 359.8–0.2）。
const sectorStart = ref('')
const sectorEnd = ref('')
const sectorSummary = ref('')
const activeSector = ref<ReturnType<typeof parseSectorQuery> | null>(null)

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

const sectorMatchText = computed(() => {
  if (!isTsReading || !activeSector.value) return ''
  const codes = rows.value.map((row) => String(row['登记编号'] ?? '')).filter(Boolean)
  const shown = codes.slice(0, 12).join('、')
  return `扇区 ${describeSector(activeSector.value)} 命中 ${rows.value.length} 条${codes.length ? `：${shown}${codes.length > 12 ? ' 等' : ''}` : ''}`
})
watch(sectorMatchText, (text) => {
  sectorSummary.value = text
})

function syncSectorFromFilters(): void {
  const value = filters.value[ANGLE_FIELD] ?? ''
  const sector = parseSectorQuery(value)
  activeSector.value = sector
  if (sector) {
    sectorStart.value = String(sector.start)
    sectorEnd.value = String(sector.end)
    sectorSummary.value = sectorMatchText.value
  } else if (!sectorStart.value && !sectorEnd.value) {
    sectorSummary.value = ''
  }
}

function applySector(): void {
  const start = sectorStart.value.trim()
  const end = sectorEnd.value.trim()
  if (!start || !end) {
    errorMessage.value = '请填写扇区起始角与终止角（例如 359.8 与 0.2）'
    return
  }
  filters.value[ANGLE_FIELD] = `${start}–${end}`
  page.value = 1
  void reload(true)
}

function applyCrossZeroPreset(): void {
  sectorStart.value = '359.8'
  sectorEnd.value = '0.2'
  applySector()
}

function clearSector(): void {
  sectorStart.value = ''
  sectorEnd.value = ''
  activeSector.value = null
  sectorSummary.value = ''
  delete filters.value[ANGLE_FIELD]
  page.value = 1
  void reload(true)
}

function onQuerySubmit(): void {
  page.value = 1
  void reload(true)
}

function resetFilters() {
  filters.value = {}
  sectorStart.value = ''
  sectorEnd.value = ''
  activeSector.value = null
  sectorSummary.value = ''
  page.value = 1
  void reload(true)
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

// 原读数核对弹窗：严格绑定被点击的那一条行对象，携带其真实水平角与斜距。
const verifyRow = ref<EntryRow | null>(null)
function openVerify(row: EntryRow): void {
  verifyRow.value = row
}
function closeVerify(): void {
  verifyRow.value = null
}
async function confirmVerify(row: EntryRow): Promise<void> {
  verifyRow.value = null
  await runAction('确认记录', row)
}

function openRecheck(row: EntryRow): void {
  const caseNo = caseNoForRow(row)
  focusRecheckForRow(Number(row.id), caseNo)
}

/**
 * 查询结果里若包含已识别复测轮次的场景记录，就把工作区选中轮次同步过去，
 * 保证“查 359.8 确认 RD-W18”时面板展示的正是 FC-XT-18，而不是同档其他轮次。
 */
function syncRecheckSelectionFromRows(): void {
  for (const row of rows.value) {
    const caseNo = caseNoForRow(row)
    if (caseNo) {
      selectRecheckCase(caseNo)
      break
    }
  }
}

async function runAction(action: string, row: EntryRow): Promise<boolean> {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    if (isTsReading && action === '确认记录') {
      // 业务挂钩：把该条真实读数并入西台棱镜同轮复测单，并投影质量检查台账。
      // 服务内部幂等，五次重复点击不会重复建单/建台账行。
      const hookResult = handleReadingConfirmed(row)
      pushRecheckMessage({ ok: hookResult.ok, message: hookResult.message })
    }
    await reload()
    return true
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
    return false
  }
}

let requestNumber = 0
async function reload(resetPage = false): Promise<void> {
  if (resetPage) page.value = 1
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
    if (isTsReading) {
      syncSectorFromFilters()
      syncRecheckSelectionFromRows()
      maybeOpenVerifyFromQuery()
    }
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

function maybeOpenVerifyFromQuery(): void {
  if (verifyRow.value) return
  const raw = route.query.verify
  const target = Array.isArray(raw) ? raw[0] : raw
  if (typeof target !== 'string' || !target) return
  const byId = rows.value.find((row) => String(row.id) === target)
  const byRegNo = rows.value.find((row) => String(row['登记编号'] ?? '') === target)
  const found = byId ?? byRegNo
  if (found) verifyRow.value = found
}

onMounted(() => {
  // 支持 /tsreading?verify=RD-W18 深链进入原读数核对。
  const rawSector = route.query.sector
  if (isTsReading && typeof rawSector === 'string' && parseSectorQuery(rawSector)) {
    filters.value[ANGLE_FIELD] = rawSector
    const sector = parseSectorQuery(rawSector)
    if (sector) {
      sectorStart.value = String(sector.start)
      sectorEnd.value = String(sector.end)
    }
  }
  void reload(true)
})
</script>
