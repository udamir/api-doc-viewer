import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import LiveViewer from './LiveViewer.vue'
import ViewerDemo from './ViewerDemo.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('LiveViewer', LiveViewer)
    app.component('ViewerDemo', ViewerDemo)
  },
} satisfies Theme
