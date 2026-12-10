import { reactive } from 'vue'

export interface RecheckUiMessage {
  ok: boolean
  message: string
}

/**
 * 全站仪工作台内部的跨组件 UI 状态：
 * - selectionTick：查询筛选命中场景记录时，轻量同步工作区选中轮次（不触发扫档）；
 * - changeTick/focusRowId：表格行「复测单」按钮请求全量对账、定位并滚动；
 * - messageTick/lastMessage：表格「确认记录」的业务回执推送到工作区消息条。
 */
export const recheckUi = reactive({
  selectedCaseNo: '' as string,
  focusRowId: null as number | null,
  selectionTick: 0,
  changeTick: 0,
  lastMessage: null as RecheckUiMessage | null,
  messageTick: 0,
})

/** 查询结果同步选中轮次：只改选中号，工作区用已加载副本渲染。 */
export function selectRecheckCase(caseNo: string): void {
  recheckUi.selectedCaseNo = caseNo
  recheckUi.selectionTick += 1
}

/** 行内「复测单」按钮：请求全量对账并定位到该行所属轮次。 */
export function focusRecheckForRow(rowId: number, caseNo?: string | null): void {
  recheckUi.focusRowId = rowId
  if (caseNo) recheckUi.selectedCaseNo = caseNo
  recheckUi.changeTick += 1
}

export function pushRecheckMessage(message: RecheckUiMessage): void {
  recheckUi.lastMessage = message
  recheckUi.messageTick += 1
}
