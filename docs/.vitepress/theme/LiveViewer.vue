<script setup lang="ts">
// A live component in a page, as a host would use it: the main viewer (`createViewer`), the embed of one pointer
// (`createEmbed`, with `pointer`), the navigation sidebar on its own (`createSidebar`, with `component="sidebar"`) or a
// custom shell (`component="custom-shell"`: a controller and the sidebar, changes bar, entry view and examples in a grid),
// on a session of an example of the demo (by id) or of a document written in the page (`source`, `before` / `after` as
// YAML or JSON text). Only the options the page passes are set. No demo bars: the
// full demo is the /demo page. The component follows the portal's light / dark theme.
import { useData } from 'vitepress'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ApiFile } from '../../../src/core/files'
import type { ApiInput } from '../../../src/core/types'
import type { Controller, Embed, Sidebar, Viewer, ViewerOptions } from '../../../src'
import { example } from './examples'

const props = withDefaults(
  defineProps<{
    /** an example of the demo (`openapi`, `asyncapi`, `graphql`, `proto`, `jsonschema`, `cyclic`, `big-6000`, …) */
    example?: string
    /** 'docs': the new version's documentation; 'changes': the comparison (examples with two versions) */
    mode?: 'docs' | 'changes'
    /** a document written in the page (YAML or JSON), or the two versions of one */
    source?: string
    before?: string
    after?: string
    /** which component: the main viewer (default), the sidebar on its own, a custom shell on a controller */
    component?: 'viewer' | 'sidebar' | 'custom-shell'
    /** the custom shell, the main viewer: the entry open at the start */
    entry?: string
    /** options of the main viewer (only the ones given are set) */
    pane?: 'single' | 'stacked'
    hideSidebar?: boolean
    examples?: 'style' | 'inline' | 'block' | 'tab' | 'sidebar' | 'panel'
    layout?: 'side-by-side' | 'inline'
    expand?: 'none' | 'all' | 'first'
    showSchemas?: boolean
    /** a comparison's changed descriptions whole, not by words (the viewer and the embed) */
    disableWordDiff?: boolean
    /** the sidebar's grouping */
    grouping?: string
    /** the embedded shell: a JSON pointer ('' or '#' the whole document) */
    pointer?: string
    /** the main shell's height; the embed's largest height (it is as tall as its lines up to it) */
    height?: string
  }>(),
  { mode: 'docs', component: 'viewer', height: '640px', hideSidebar: undefined, showSchemas: undefined, disableWordDiff: undefined },
)

const host = ref<HTMLElement>()
const error = ref('')
const { isDark } = useData()
let viewer: Viewer | undefined
let embed: Embed | undefined
let side: Sidebar | undefined
let ctl: Controller | undefined
let parts: { destroy(): void }[] = []
let owned: { destroy(): void } | undefined

/** the options the page sets (the defaults are left out, as a host would) */
const given = computed(() => {
  const o: Record<string, unknown> = {}
  const put = (k: string, v: unknown) => {
    if (v !== undefined) o[k] = v
  }
  if (props.pointer !== undefined) {
    put('pointer', props.pointer)
    put('layout', props.layout)
    put('expand', props.expand)
    put('examples', props.examples)
    put('disableWordDiff', props.disableWordDiff)
  } else if (props.component === 'sidebar') put('grouping', props.grouping)
  else if (props.component === 'custom-shell') put('entry', props.entry)
  else {
    put('pane', props.pane)
    put('hideSidebar', props.hideSidebar)
    put('examples', props.examples)
    put('layout', props.layout)
    put('expand', props.expand)
    put('showSchemas', props.showSchemas)
    put('disableWordDiff', props.disableWordDiff)
    if (props.entry) o.initial = { entry: props.entry }
  }
  return o
})

const text = (t: string): ApiInput => ({ text: t, name: 'document.yaml' })

onMounted(async () => {
  const { createChangesBar, createController, createEmbed, createEntryView, createExamples, createSession, createSidebar, createViewer } =
    await import('../../../src')
  if (!host.value) return
  const session = createSession()
  session.on('error', (e) => (error.value = `${e.kind}: ${e.message}`))
  const theme = isDark.value ? 'dark' : 'light'
  const o = given.value
  if (props.pointer !== undefined) {
    embed = createEmbed(host.value, { session, theme, maxHeight: props.height, ...(o as object), pointer: props.pointer })
    embed.on('link', (l) => void embed?.setPointer(l.pointer))
  } else if (props.component === 'sidebar') side = createSidebar(host.value, { session, theme, ...(o as object) })
  else if (props.component === 'custom-shell') {
    const el = host.value
    el.classList.add('live-cshell')
    el.innerHTML = '<aside class="cs-nav"></aside><header class="cs-bar"></header><main class="cs-lines"></main><aside class="cs-ex"></aside>'
    const $ = (sel: string) => el.querySelector<HTMLElement>(sel)!
    const controller = (ctl = createController(session, { theme, ...(props.entry ? { entry: props.entry } : {}) }))
    parts = [
      createSidebar($('.cs-nav'), { controller }),
      createChangesBar($('.cs-bar'), { controller }),
      createEntryView($('.cs-lines'), { controller, examples: 'external' }),
      createExamples($('.cs-ex'), { controller }),
    ]
  } else viewer = createViewer(host.value, { session, routing: 'none', theme, ...(o as ViewerOptions) })
  owned = session
  const load = (i: Parameters<typeof session.load>[0]) => session.load(i).catch(() => undefined)
  // an example of several files: a workspace
  const one = (x: ApiInput | ApiFile[]) => (Array.isArray(x) ? { files: x } : x)
  if (props.source) return void load(text(props.source))
  if (props.before && props.after) return void load({ before: text(props.before), after: text(props.after) })
  const ex = props.example ? await example(props.example) : undefined
  if (!ex) return void (error.value = `No example "${props.example}"`)
  if (props.mode === 'changes' && ex.before) {
    const [b, a] = await Promise.all([ex.before(), ex.after()])
    if (Array.isArray(b) || Array.isArray(a))
      await load({
        before: Array.isArray(b) ? b : [{ source: b }],
        after: Array.isArray(a) ? a : [{ source: a }],
        labels: ex.labels,
        ...(ex.pairs ? { pairs: ex.pairs } : {}),
      })
    else await load({ before: b, after: a, labels: ex.labels })
  } else await load(one(await ex.after()))
})

watch(isDark, (dark) => {
  viewer?.setTheme(dark ? 'dark' : 'light')
  embed?.setTheme(dark ? 'dark' : 'light')
  side?.setTheme(dark ? 'dark' : 'light')
  ctl?.setTheme(dark ? 'dark' : 'light')
})
onBeforeUnmount(() => {
  viewer?.destroy()
  embed?.destroy()
  side?.destroy()
  for (const p of parts.reverse()) p.destroy()
  ctl?.destroy()
  owned?.destroy()
})
</script>
<template>
  <figure class="live">
    <div class="live-viewer" :class="{ 'live-auto': pointer !== undefined, 'live-side': component === 'sidebar' }" :style="{ height: pointer === undefined ? height : 'auto' }">
      <div ref="host" class="live-viewer-host"></div>
      <p v-if="error" class="live-viewer-error">{{ error }}</p>
    </div>
  </figure>
</template>
