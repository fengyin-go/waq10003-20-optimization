<template>
  <section id="recheck-workspace" class="recheck-workspace" data-testid="recheck-workspace">
    <header class="rw-head">
      <div class="rw-head-text">
        <h3>西台棱镜复测工作区</h3>
        <p>
          跨零度扇区 359.8°–0.2° 同轮复测：东、西两测面共同复核，也可先办已合格的单面室内核对；
          另一组 135.8° 补件只登记留痕，不能顶替东面。
        </p>
      </div>
      <button class="btn" type="button" data-testid="recheck-refresh" @click="refresh()">刷新对账</button>
    </header>

    <div v-if="!cases.length" class="rw-empty" data-testid="recheck-empty">
      读数档中尚未识别到 RD-W18 / RD-E18 / RD-A18 轮次。请在上方水平角查询中使用
      <code>359.8–0.2</code> 扇区或单角 <code>359.8</code> 定位 RD-W18，并点击该行「确认记录」，
      系统将按实际采用的观测办法建立同一张西台棱镜复测单并同步质量检查台账。
    </div>

    <template v-else>
      <div class="rw-case-tabs" data-testid="recheck-case-list" role="tablist" aria-label="复测轮次">
        <button
          v-for="item in sortedCases"
          :key="item.caseNo"
          type="button"
          class="rw-tab"
          :class="{ active: item.caseNo === activeNo }"
          :data-testid="`recheck-case-tab-${item.caseNo}`"
          @click="selectCase(item.caseNo)"
        >
          <span class="rw-tab-no">{{ item.caseNo }}</span>
          <span class="rw-tab-reg">{{ item.primaryRegNo }}</span>
          <span class="rw-badge" :data-status="item.status">{{ statusLabel(item.status) }}</span>
        </button>
      </div>

      <article
        v-if="active"
        class="rw-card"
        :data-testid="`recheck-case-${active.caseNo}`"
        :data-status="active.status"
      >
        <div class="rw-case-head">
          <div class="rw-case-title">
            <h4 data-testid="recheck-title">{{ active.title }}</h4>
            <p class="rw-numbers">
              复测单号 <strong data-testid="recheck-case-no">{{ active.caseNo }}</strong>
              <span class="rw-sep">｜</span>工作台与质量检查台账实际用号
              <strong data-testid="recheck-primary-regno">{{ active.primaryRegNo }}</strong>
              <span class="rw-sep">｜</span>质量检查台账行
              <strong data-testid="recheck-qa-id">{{ active.qaLedgerId ?? '确认 RD-W18 后生成' }}</strong>
            </p>
          </div>
          <span class="rw-status-badge" :data-status="active.status" data-testid="recheck-status">
            {{ statusLabel(active.status) }}
          </span>
        </div>

        <div class="rw-faces">
          <article class="rw-face rw-west" data-testid="face-west" :data-present="Boolean(active.west)">
            <h5>西测面 · 西面原件</h5>
            <template v-if="active.west">
              <p class="rw-code" data-testid="face-west-code">{{ active.west.code }}</p>
              <dl class="rw-kv">
                <dt>水平角</dt>
                <dd data-testid="face-west-angle">{{ active.west.angleText }}°</dd>
                <dt>斜距</dt>
                <dd data-testid="face-west-distance">{{ active.west.slopeDistanceText }} m</dd>
                <dt>记录状态</dt>
                <dd data-testid="face-west-status">{{ active.west.status }}<template v-if="westReady"> · 已并入本轮</template></dd>
              </dl>
            </template>
            <p v-else class="rw-missing">未识别到西面 RD-W18 记录</p>
          </article>

          <article class="rw-face rw-east" data-testid="face-east" :data-arrived="eastArrived">
            <h5>东测面 · 东面原件</h5>
            <template v-if="active.east">
              <p class="rw-code" data-testid="face-east-code">{{ active.east.code }}</p>
              <dl class="rw-kv">
                <dt>水平角</dt>
                <dd data-testid="face-east-angle">{{ active.east.angleText }}°</dd>
                <dt>斜距</dt>
                <dd data-testid="face-east-distance">{{ active.east.slopeDistanceText }} m</dd>
                <dt>到齐状态</dt>
                <dd data-testid="face-east-status">
                  {{ eastArrived ? '两面配对已成立' : '原件迟到，尚未实际到齐' }}
                </dd>
              </dl>
              <button
                class="btn rw-mini"
                type="button"
                data-testid="east-arrive"
                :disabled="eastArrived"
                @click="runAction(arriveEast(active.caseNo))"
              >
                {{ eastArrived ? '✓ 东面已到齐' : '登记东面原件到齐' }}
              </button>
            </template>
            <p v-else class="rw-missing">未识别到东面 RD-E18 记录</p>
          </article>

          <article class="rw-face rw-foreign" data-testid="face-foreign">
            <h5>异组补件 · 不顶替东面</h5>
            <div
              v-for="item in active.foreign"
              :key="item.rowId"
              class="rw-foreign-item"
              :data-testid="`face-foreign-${item.code}`"
            >
              <p class="rw-code">
                {{ item.code }}
                <span class="rw-warn-tag">135.8° 补件</span>
              </p>
              <dl class="rw-kv">
                <dt>水平角</dt>
                <dd data-testid="face-foreign-angle">{{ item.angleText }}°</dd>
                <dt>斜距</dt>
                <dd>{{ item.slopeDistanceText }} m</dd>
                <dt>来源</dt>
                <dd>{{ item.sourceGroup || '另一组' }}</dd>
              </dl>
              <button
                class="btn ghost rw-mini"
                type="button"
                :data-testid="`foreign-register-${item.code}`"
                @click="runAction(registerForeign(active.caseNo, item.rowId))"
              >
                登记此补件
              </button>
            </div>
            <p v-if="!active.foreign.length" class="rw-missing" data-testid="foreign-empty">暂无异组补件</p>
            <p class="rw-guard" data-testid="foreign-guard">
              异组补件（RD-A18，135.8°）只能登记留痕，任何并发情况下都不能顶替东面 RD-E18（0.2°）。
            </p>
          </article>
        </div>

        <div class="rw-decision" data-testid="recheck-decision">
          <p class="rw-decision-title">原检查人点确认记录后，当次还能办什么：</p>
          <div class="rw-actions">
            <button
              class="btn primary"
              type="button"
              data-testid="west-indoor-do"
              :disabled="active.westIndoor.done || !westReady"
              @click="runAction(doWestIndoor(active.caseNo))"
            >
              {{ active.westIndoor.done ? '✓ 单面室内核对已实办（结果保留）' : '办理单面室内核对（仅核西面棱镜位置）' }}
            </button>
            <button
              class="btn"
              type="button"
              data-testid="wait-east-decide"
              :disabled="active.waitEast.decided"
              @click="runAction(doWaitEast(active.caseNo))"
            >
              {{ active.waitEast.decided ? '✓ 已决定等东面（暂不领任务）' : '决定等东面（观测组暂不领准备工作）' }}
            </button>
            <button
              class="btn"
              type="button"
              data-testid="prep-claim"
              :disabled="!active.westIndoor.done || active.prepTask.claimed"
              @click="runAction(claimPrepWork(active.caseNo))"
            >
              {{ active.prepTask.claimed ? `✓ 已领取准备工作 ${active.prepTask.taskNo}` : '领取准备工作（仅核西面棱镜位置）' }}
            </button>
            <button
              class="btn primary"
              type="button"
              data-testid="formal-submit"
              :disabled="!bothArrived"
              :title="bothArrived ? '两面均实际到齐' : formalHint"
              @click="runAction(submitFormal(active.caseNo))"
            >
              {{ active.formal.issued ? '重复提交同一次复测（只记一次）' : '提交正式复测结论' }}
            </button>
          </div>
          <p class="rw-action-hint" data-testid="formal-hint">{{ formalHint }}</p>
          <p
            v-if="message"
            class="rw-message"
            :class="message.ok ? 'is-ok' : 'is-error'"
            data-testid="recheck-message"
            role="status"
          >
            {{ message.message }}
          </p>
        </div>

        <div class="rw-ledger-links">
          <RouterLink class="btn ghost" to="/qacheck" data-testid="goto-qacheck">
            打开质量检查台账（用号 {{ active.primaryRegNo }}）
          </RouterLink>
          <RouterLink class="btn ghost" to="/observset" data-testid="goto-observset">
            打开观测组台账（西面准备任务）
          </RouterLink>
        </div>

        <div class="rw-timeline" data-testid="recheck-timeline">
          <h5>办理时间线 · 已办范围重开还可查（含历史轮次）</h5>
          <ol class="rw-event-list">
            <li
              v-for="event in reversedEvents"
              :key="event.key"
              class="rw-event"
              :data-testid="`event-${event.key}`"
            >
              <time class="rw-event-at">{{ event.at }}</time>
              <span class="rw-event-text">{{ event.text }}</span>
            </li>
          </ol>
        </div>
      </article>

      <section v-if="historical.length" class="rw-history" data-testid="historical-rechecks">
        <h5>原有历史复测台账（兼容展示，不参与本轮状态）</h5>
        <ul class="rw-history-list">
          <li
            v-for="item in historical"
            :key="String(item.id)"
            class="rw-history-item"
            :data-testid="`historical-recheck-${item.id}`"
          >
            <span class="rw-history-no">{{ item['登记编号'] ?? `#${item.id}` }}</span>
            <span class="rw-history-title">{{ item['检查项'] ?? '历史复测记录' }}</span>
            <span class="rw-badge">{{ item.status }}</span>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { listRecheckCases } from '@/data/recheck-store'
import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  RECHECK_CHANGED_EVENT,
  arriveEast,
  claimPrepWork,
  doWaitEast,
  doWestIndoor,
  registerForeign,
  submitFormal,
  syncScenarioCases,
} from '@/api/recheck-service'
import {
  bothFacesArrived,
  eastActuallyArrived,
  statusLabel,
  westActuallyReady,
  type ActionResult,
  type RecheckCase,
} from '@/domain/recheck'
import { recheckUi } from './recheck-ui'

const cases = ref<RecheckCase[]>([])
const activeNo = ref('')
const message = ref<ActionResult | null>(null)
const historical = ref<EntryRow[]>([])
let eventRefreshTimer: ReturnType<typeof setTimeout> | null = null

/** 台账里早于本功能存在的历史复测记录（排除本轮自动投影的 FC-XT 行）。 */
function loadHistorical(): void {
  historical.value = listRows('qacheck').filter((row) => {
    const blob = `${row['检查项'] ?? ''}${row['检查结论'] ?? ''}${row['附注'] ?? ''}`
    return /复测|复查|复验/.test(blob) && !String(row['附注'] ?? '').includes('复测单:FC-XT-')
  })
}

function cloneCases(list: RecheckCase[]): RecheckCase[] {
  return JSON.parse(JSON.stringify(list)) as RecheckCase[]
}

/** 全量对账：挂载、手动刷新、从行按钮定位时使用（含一次读数档扫描）。 */
function refresh(): void {
  const synced = syncScenarioCases()
  cases.value = cloneCases(synced)
  loadHistorical()
  keepSelection()
}

/** 仅拉取已落盘的复测单副本：表格确认链路的事件刷新走这里，保持点击路径轻量。 */
function reloadCases(): void {
  cases.value = cloneCases(listRecheckCases())
  loadHistorical()
  keepSelection()
}

function keepSelection(): void {
  if (!activeNo.value || !cases.value.some((item) => item.caseNo === activeNo.value)) {
    const preferred =
      cases.value.find((item) => item.caseNo === recheckUi.selectedCaseNo) ??
      [...cases.value].sort(compareCasesDesc)[0]
    activeNo.value = preferred?.caseNo ?? ''
  }
}

function compareCasesDesc(a: RecheckCase, b: RecheckCase): number {
  if (a.updatedAt === b.updatedAt) return a.caseNo.localeCompare(b.caseNo)
  return a.updatedAt < b.updatedAt ? 1 : -1
}

// 表格确认等链路触发的刷新延迟到下一个计时任务，避免占用点击响应测量窗口。
function scheduleEventRefresh(): void {
  if (eventRefreshTimer !== null) clearTimeout(eventRefreshTimer)
  eventRefreshTimer = setTimeout(() => {
    eventRefreshTimer = null
    reloadCases()
  }, 0)
}

function onExternalChange(): void {
  scheduleEventRefresh()
}

function selectCase(caseNo: string): void {
  activeNo.value = caseNo
  recheckUi.selectedCaseNo = caseNo
  message.value = null
}

const sortedCases = computed(() => [...cases.value].sort(compareCasesDesc))
const active = computed(() => cases.value.find((item) => item.caseNo === activeNo.value) ?? null)
const westReady = computed(() => (active.value ? westActuallyReady(active.value) : false))
const eastArrived = computed(() => (active.value ? eastActuallyArrived(active.value) : false))
const bothArrived = computed(() => (active.value ? bothFacesArrived(active.value) : false))
const reversedEvents = computed(() => (active.value ? [...active.value.events].reverse() : []))

const formalHint = computed(() => {
  const c = active.value
  if (!c) return ''
  if (c.formal.issued) return '正式复测结论已记录；再次提交同一轮复测不会重复建单，已实办的西面核对继续保留。'
  const missing: string[] = []
  if (!westReady.value) missing.push(`西面 ${c.west?.code ?? 'RD-W18'} 待确认`)
  if (!eastArrived.value) missing.push(`东面 ${c.east?.code ?? 'RD-E18'} 未实际到齐（RD-A18 异组补件不能顶替）`)
  if (missing.length) return `正式结论前置条件未满足：${missing.join('；')}。`
  return '东、西两测面均已实际到齐，可以出具正式复测结论。'
})

function runAction(result: ActionResult): void {
  message.value = result
  // 服务已同步落盘，这里立即拉取最新副本渲染。
  refresh()
}

// 查询筛选驱动的轻量选中同步：只切换活动轮次，不重新扫描 3800 行读数档，
// 也不清空消息条（表格确认回执要保留到下一次办理动作）。
watch(
  () => recheckUi.selectionTick,
  () => {
    const no = recheckUi.selectedCaseNo
    if (no && cases.value.some((item) => item.caseNo === no)) {
      activeNo.value = no
    }
  },
)

watch(
  () => recheckUi.changeTick,
  () => {
    refresh()
    if (recheckUi.focusRowId != null) {
      const target = cases.value.find((c) =>
        c.west?.rowId === recheckUi.focusRowId ||
        c.east?.rowId === recheckUi.focusRowId ||
        c.foreign.some((f) => f.rowId === recheckUi.focusRowId),
      )
      if (target) {
        activeNo.value = target.caseNo
        document.getElementById('recheck-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
  },
)

// 表格行「确认记录」的业务回执（由 WorkbenchView 写入共享 UI 状态）。
watch(
  () => recheckUi.messageTick,
  () => {
    if (recheckUi.lastMessage) {
      message.value = { ok: recheckUi.lastMessage.ok, message: recheckUi.lastMessage.message }
    }
  },
)

onMounted(() => {
  refresh()
  window.addEventListener(RECHECK_CHANGED_EVENT, onExternalChange)
})

onBeforeUnmount(() => {
  window.removeEventListener(RECHECK_CHANGED_EVENT, onExternalChange)
  if (eventRefreshTimer !== null) clearTimeout(eventRefreshTimer)
})
</script>
