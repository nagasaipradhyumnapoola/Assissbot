import type { AssissbotApi } from './index'

declare global {
  interface Window { assissbot: AssissbotApi }
}
export {}
