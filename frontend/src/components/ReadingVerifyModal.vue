<template>
  <div
    class="modal-backdrop verify-backdrop"
    data-testid="reading-verify-modal"
    @click.self="emit('close')"
  >
    <div class="modal verify-modal" role="dialog" aria-modal="true" aria-label="原读数核对">
      <header class="verify-head">
        <div>
          <h3>原读数核对 · {{ row['登记编号'] || `记录 #${row.id}` }}</h3>
          <p class="verify-sub">
            本核对单绑定当前选中的这一条原始读数，水平角与斜距均取自该条真实记录，不串用另一测面。
          </p>
        </div>
        <button class="link verify-x" type="button" data-testid="verify-close-x" aria-label="关闭核对" @click="emit('close')">
          ✕
        </button>
      </header>

      <dl class="verify-grid">
        <template v-for="field in fields" :key="field">
          <dt>{{ field }}</dt>
          <dd :data-testid="`verify-field-${field}`">{{ row[field] ?? '—' }}</dd>
        </template>
        <dt>当前状态</dt>
        <dd data-testid="verify-status">{{ row.status }}</dd>
      </dl>

      <div class="verify-key-values" data-testid="verify-key-values">
        <span class="verify-key-item">
          <span class="verify-key-label">真实水平角</span>
          <strong data-testid="verify-angle">{{ row['水平角'] ?? '—' }}</strong>
        </span>
        <span class="verify-key-item">
          <span class="verify-key-label">真实斜距</span>
          <strong data-testid="verify-distance">{{ row['斜距'] ?? '—' }}</strong>
        </span>
        <span class="verify-key-item">
          <span class="verify-key-label">实际用号</span>
          <strong data-testid="verify-regno">{{ row['登记编号'] ?? '—' }}</strong>
        </span>
      </div>

      <p v-if="faceHint" class="verify-face-hint" data-testid="verify-face-hint">{{ faceHint }}</p>

      <div class="page-actions verify-actions">
        <button class="btn" type="button" data-testid="verify-close" @click="emit('close')">关闭</button>
        <button class="btn primary" type="button" data-testid="verify-confirm" @click="emit('confirm', row)">
          确认该条记录
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { EntryRow } from '@/data/types'
import { FIELDS } from '@/domain/tsreading'
import { extractCode } from '@/domain/recheck'

const props = defineProps<{ row: EntryRow }>()
const emit = defineEmits<{
  close: []
  confirm: [row: EntryRow]
}>()

const fields = FIELDS

const ROLE_LABEL: Record<string, string> = {
  west: '西测面（西面）',
  east: '东测面（东面）',
  foreign: '异组补件',
  unknown: '未标注测面',
}

const faceHint = computed(() => {
  const hit = extractCode(props.row)
  if (!hit) return ''
  return `该条用号 ${hit.code} 识别为${ROLE_LABEL[hit.role]}记录；核对值与本行一一对应，不会代入另一测面（如 RD-E18 / RD-A18）。`
})
</script>
