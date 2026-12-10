import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import { listEntries, runAction, resetModule } from './api/local-service'
import {
  syncScenarioCases,
  handleReadingConfirmed,
  doWestIndoor,
  doWaitEast,
  claimPrepWork,
  arriveEast,
  registerForeign,
  submitFormal,
} from './api/recheck-service'
import { flushRows } from './data/local-store'

const app = createApp(App)
app.use(router)
app.mount('#app')

// 验收/排障钩子：外部脚本可在页面内通过 window.__surveyStation 驱动或核对本地数据。
declare global {
  interface Window {
    __surveyStation?: Record<string, unknown>
  }
}

if (typeof window !== 'undefined') {
  window.__surveyStation = {
    listEntries,
    runAction,
    resetModule,
    flushRows,
    recheck: {
      syncScenarioCases,
      handleReadingConfirmed,
      doWestIndoor,
      doWaitEast,
      claimPrepWork,
      arriveEast,
      registerForeign,
      submitFormal,
    },
  }
}
