<script setup lang="ts">
// The demo page: the demo (./demo/demo.ts) mounted in the page, its theme following the portal's appearance.
import { useData } from 'vitepress'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Demo } from './demo/demo'

const root = ref<HTMLElement>()
const { isDark } = useData()
let demo: Demo | undefined
let gone = false

onMounted(async () => {
  const { mountDemo } = await import('./demo/demo')
  if (gone || !root.value) return
  const d = await mountDemo(root.value, { theme: isDark.value ? 'dark' : 'light' })
  if (gone) d.destroy()
  else demo = d
})
watch(isDark, (dark) => demo?.setTheme(dark ? 'dark' : 'light'))
onBeforeUnmount(() => {
  gone = true
  demo?.destroy()
})
</script>

<template>
  <div ref="root" class="viewer-demo"></div>
</template>
