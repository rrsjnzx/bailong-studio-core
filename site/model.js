import {referenceMeta,referenceRuleReason,safeReferenceActivation} from './world-reference-model.js'

export const modules = {
  skills: { title: '写作 Skill', singular: 'Skill', icon: 'feather', tone: 'sage', description: '管理可复用的文风、叙事视角和写作规则。' },
  characters: { title: '角色库', singular: '角色', icon: 'people', tone: 'rose', description: '用角色卡记录身份、动机与人物关系。' },
  plots: { title: '剧情大纲', singular: '剧情条目', icon: 'layers', tone: 'amber', description: '组织全书主线、分卷大纲和场景事件。' },
  world: { title: '世界书', singular: '世界条目', icon: 'globe', tone: 'blue', description: '按场景调用世界规则、地理与地方风俗。' },
}

export const scopes = { current: '当前角色', recent: '近期情节角色', all: '总角色库' }
export const characterGroups = { current: '当前角色', recent: '近期情节角色', archive: '其他角色' }
export const plotKinds = { story: '全书大纲', volume: '分卷大纲', event: '事件情节' }
export const eventScopes = { current: '仅当前事件', volume: '当前卷全部事件', all: '全部事件' }
export const worldRules = { always: '常驻', location: '地点匹配', keyword: '关键词匹配',source:'沿用导入原件触发' }
export const needsPattern=rule=>rule==='location'||rule==='keyword'
export const categories = ['基础世界观', '地理地区', '风土民俗', '文化制度', '势力组织', '战力体系', '其他']

const baseProject = { title: '', genre: '', scene: '', region: '', keywords: '', brief: '', volume: '', event: '' }
const baseSettings = { characterScope: 'current', plotLayers: { story: true, volume: true, event: true }, eventScope: 'current' }
const shapes = {
  skills: { title: '', category: '', body: '', enabled: true },
  characters: { title: '', role: '', scope: 'current', body: '', voice: '', relationships: '', enabled: true },
  plots: { title: '', kind: 'story', parent: '', body: '', enabled: true },
  world: { title: '', category: '基础世界观', rule: 'always', pattern: '', priority: 50, body: '', enabled: true },
}

export function startEmpty() {
  return {
    version: 1, example: false, project: { ...baseProject, title: '未命名小说' },
    modules: Object.fromEntries(Object.keys(modules).map(key => [key, true])),
    settings: { ...baseSettings, plotLayers: { ...baseSettings.plotLayers } },
    records: Object.fromEntries(Object.keys(modules).map(key => [key, []])),
  }
}

export function exampleState() {
  const state = startEmpty()
  state.example = true
  state.project.title = '演示作品'
  return state
}

export function newRecord(key) {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return { ...shapes[key], id }
}

function fromShape(shape, raw) {
  return Object.fromEntries(Object.entries(shape).map(([key, fallback]) => [key,
    typeof raw?.[key] === typeof fallback && (typeof fallback !== 'number' || Number.isFinite(raw[key])) ? raw[key] : fallback,
  ]))
}

export function normalizeState(raw) {
  if (!raw || raw.version !== 1 || !raw.project || !raw.records || !Object.keys(modules).every(key => Array.isArray(raw.records[key]))) {
    throw new Error('请选择由白龙书屋导出的项目备份。')
  }
  const state = startEmpty()
  state.example = raw.example === true
  state.project = fromShape(baseProject, raw.project)
  state.modules = fromShape(state.modules, raw.modules)
  state.settings.characterScope = Object.hasOwn(scopes, raw.settings?.characterScope) ? raw.settings.characterScope : baseSettings.characterScope
  state.settings.eventScope = Object.hasOwn(eventScopes, raw.settings?.eventScope) ? raw.settings.eventScope : baseSettings.eventScope
  state.settings.plotLayers = fromShape(baseSettings.plotLayers, raw.settings?.plotLayers)
  for (const key of Object.keys(modules)) {
    const seen = new Set()
    state.records[key] = raw.records[key].filter(item => {
      if (typeof item?.id !== 'string' || !item.id || seen.has(item.id) || typeof item.title !== 'string' || !item.title.trim()) return false
      seen.add(item.id)
      return true
    }).map(item => {
      const record={id:item.id,...fromShape(shapes[key],item)}
      if(key==='world' && referenceMeta(item.worldReference)) {
        record.worldReference=referenceMeta(item.worldReference)
        if(item.referenceActivation)record.referenceActivation=safeReferenceActivation(item.referenceActivation)
      }
      if(key==='skills' && ['audit','draft','review','outline'].includes(item.workflowStage)) record.workflowStage=item.workflowStage
      if(key==='world') for(const field of ['sourceId','sourceDigest','sourceBookId','sourceBodyDigest','aliases','tags']){
        if(typeof item[field]==='string' && item[field].trim()) record[field]=item[field]
      }
      return record
    })
  }
  for (const record of state.records.characters) if (!Object.hasOwn(characterGroups, record.scope)) record.scope = 'archive'
  for (const record of state.records.plots) if (!Object.hasOwn(plotKinds, record.kind)) record.kind = 'story'
  for (const record of state.records.world) {
    if (!Object.hasOwn(worldRules, record.rule)) record.rule = 'always'
    record.category=record.category.trim() || '其他'
  }
  reconcilePlotLinks(state)
  return state
}

export function reconcilePlotLinks(state) {
  const volumes = state.records.plots.filter(record => record.kind === 'volume')
  for (const item of state.records.plots) {
    if (item.kind !== 'event' || !volumes.some(volume => volume.id === item.parent)) item.parent = ''
  }
  const project = state.project
  if (!volumes.some(item => item.id === project.volume)) project.volume = ''
  if (!state.records.plots.some(item => item.kind === 'event' && item.id === project.event && (!item.parent || item.parent === project.volume))) project.event = ''
}

const normalizeText = text => text.normalize('NFKC').trim().toLocaleLowerCase('zh-CN')
const tokens = text => text.split(/[,，、;；\n]+/).map(normalizeText).filter(Boolean)

export function worldMatchReason(item, project) {
  if (item.worldReference && item.referenceActivation && item.rule==='source') return referenceRuleReason(item,project)
  if (item.rule==='source') return project.sourceMatches?.includes(item.sourceId) ? '原件触发 · 使用本书修订' : ''
  if (item.rule === 'always') return '常驻设定'
  const patterns = tokens(item.pattern)
  if (item.rule === 'location') {
    const place = tokens(project.region).find(place => patterns.includes(place))
    return place ? `地点匹配「${place}」` : ''
  }
  const sceneText = normalizeText([project.scene, project.region, project.keywords, project.brief].join('\n'))
  const match = patterns.find(pattern => sceneText.includes(pattern))
  return match ? `关键词匹配「${match}」` : ''
}

export const worldMatch = (item, project) => Boolean(worldMatchReason(item, project))

export function characterInScope(item, scope) {
  return scope === 'all' || item.scope === scope || (scope === 'recent' && item.scope === 'current')
}

// Author annotations apply to the sentence they annotate, or to a marked block.
// The editable source stays verbatim, including annotations and blank lines.
const pendingMarker = /(?:待|尚待|尚未获|未经)作者(?:确认|采纳|批准)(?=\s*(?:$|[：:。！？；;!?，,）)\]】·]))/mu
function normalizeReviewMarkers(text) {
  return text.replace(/(^\s*(?:#+\s*)?[【\[（(]?|[（(])(?:草案|草稿|待定|待确认|待审核|待审)(?=\s*(?:$|[：:。！？；;!?，,）)\]】·]))/gmu,'$1待作者确认')
}
export function approvedMaterialText(text) {
  if (text) text=normalizeReviewMarkers(text)
  if (!text || !pendingMarker.test(text)) return text
  let pendingBlock = false
  const kept = []
  for (const line of text.split(/\r?\n/u)) {
    if (!line.trim()) { pendingBlock=false; kept.push(''); continue }
    if (/^\s*(?:#+\s*)?[【\[（(]?(?:待|尚待|尚未获|未经)作者(?:确认|采纳|批准)[】\]）)]?[：:]?\s*$/u.test(line)) { pendingBlock=true; continue }
    if (/^\s*(?:#+\s*|【|\[)|^\s*(?:已确认|正式设定)[：:]/u.test(line)) pendingBlock=false
    if (pendingBlock) continue
    if (!pendingMarker.test(line)) { kept.push(line); continue }
    // Keep a parenthetical note after a full stop attached to its preceding fact.
    const clauses = line.match(/(?:[（(][^）)\n]*[）)]|[^。！？；;!?（(]|[（(])+[。！？；;!?]*(?:\s*[（(][^）)\n]*(?:待|尚待|尚未获|未经)作者(?:确认|采纳|批准)[^）)\n]*[）)])?/gu) || []
    let candidateList = false
    const approved = clauses.filter(clause=>{
      if (/^\s*(?:#+\s*)?[【\[]?(?:待|尚待|尚未获|未经)作者(?:确认|采纳|批准)[：:】\]]/u.test(clause)) candidateList=true
      if (/^\s*(?:#+\s*)?[【\[]?(?:已确认|已采纳|正式设定)[：:】\]]/u.test(clause)) candidateList=false
      return !candidateList && !pendingMarker.test(clause)
    }).join('').trim()
    if (approved) kept.push(approved)
  }
  return kept.join('\n').trim()
}

export function writingMaterial(record) {
  if (pendingMarker.test(normalizeReviewMarkers(String(record.title || '')))) return null
  const safe = {...record}
  for (const key of ['body','voice','relationships','role','category','pattern']) {
    if (typeof safe[key] === 'string') safe[key] = approvedMaterialText(safe[key])
  }
  return safe
}

export function compose(state, muted = {}) {
  const { project, settings, records } = state
  const volume = records.plots.find(item => item.id === project.volume)
  const selected = {
    skills: records.skills.filter(item => item.enabled),
    characters: records.characters.filter(item => item.enabled && characterInScope(item, settings.characterScope)),
    plots: Object.keys(plotKinds).flatMap(kind => records.plots.filter(item => {
      if (!item.enabled || item.kind !== kind || !settings.plotLayers[kind]) return false
      if (kind === 'story') return true
      if (kind === 'volume') return item.id === project.volume
      if (settings.eventScope === 'all') return true
      if (settings.eventScope === 'volume') return Boolean(project.volume) && item.parent === project.volume
      return item.id === project.event
    })),
    world: records.world.filter(item => item.enabled && worldMatch(item, project)).sort((a, b) => b.priority - a.priority),
  }
  const paused = {}
  for (const key of Object.keys(modules)) {
    const hidden = new Set(muted[key] || [])
    const eligible = state.modules[key] ? selected[key] : []
    paused[key] = eligible.filter(item => hidden.has(item.id))
    selected[key] = eligible.filter(item => !hidden.has(item.id)).map(writingMaterial).filter(Boolean)
  }
  const meta = [
    ['题材', project.genre], ['当前分卷', selected.plots.some(item => item.id === volume?.id) ? volume.title : ''],
    ['场景', project.scene], ['地点', project.region], ['关键词', project.keywords],
  ].filter(([, value]) => value).map(([label, value]) => `${label}：${value}`)
  const parts = [`# ${project.title || '未命名小说'}｜AI 创作上下文`]
  if (meta.length) parts.push(meta.join('\n'))
  if (project.brief) parts.push(`## 本次创作要求\n${project.brief}`)
  const format = {
    skills: item => item.title + (item.category ? `（${item.category}）` : ''),
    characters: item => item.title + (item.role ? `（${item.role}）` : ''),
    plots: item => `${plotKinds[item.kind]}｜${item.title}`,
    world: item => `${item.category}｜${item.title}`,
  }
  const materialSpans = {}
  let length = parts.join('\n\n').length
  for (const [key, { title }] of Object.entries(modules)) {
    if (!selected[key].length) continue
    const entries = selected[key].map(item => [
      `### ${format[key](item)}`, item.body, item.voice && `语言特点：${item.voice}`, item.relationships && `人物关系：${item.relationships}`,
    ].filter(Boolean).join('\n'))
    const heading = `## ${title}\n\n`
    length += 2 + heading.length
    materialSpans[key] = entries.map((entry,index) => {
      if (index) length += 2
      const start = length
      length += entry.length
      return {start,end:length}
    })
    parts.push(heading+entries.join('\n\n'))
  }
  return { selected, paused, materialSpans, total: Object.values(selected).reduce((sum, list) => sum + list.length, 0), text: parts.join('\n\n') }
}
