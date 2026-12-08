import { appendManuscript, manuscriptMentions, textDigest, editorText, editorOffset, manuscriptSelection, isSameTarget } from './manuscript.js'
import {mountPassageInterface, schedulePassageLayout, revealPassage, clearReviewHighlight} from './passage-interface.js'
import { archiveChapter, archiveMaterial, archiveStage, restoreArchived } from './library-archive.js'
import {
  modules, scopes, characterGroups, plotKinds, eventScopes, worldRules, categories,needsPattern,
  newRecord, reconcilePlotLinks, characterInScope, worldMatch, worldMatchReason,
} from './model.js'
import {
  makeBook, makeChapter, activeChapter, selectChapter, captureScene, syncChapterLinks,
  emptyLibrary, installBookImport, chapterGroups, timeline, dynamicModules,
  recordStages, putStage, effectiveRecord, previewWritingChapter, cleanupReferences,
} from './books.js'
import { browserDocument, checkBookVersionCapacity } from './cloud-document.js'
import {createShelfCache} from './shelf-cache.js'
import { exportPortableShelf, previewShelfImport, restoreShelfFiles, checkShelfCapacity } from './portable-backup.js'
import { connectLibrary } from './sync.js'
import { worldbookPanel, mountWorldbook, writingSources, worldSourcePage } from './worldbook-ui.js'
import { openWorldPassage, focusWorldCitation,openPinnedWorldEntry } from './world-reference-ui.js'
import { narrativePanel, mountNarrative, openNarrativeNode,openNarrativeDirectory,openPassageTrace,openNarrativeSelection } from './narrative-studio.js'
import { narrativeTools } from './narrative-tool-contract.js'
import {canvasDirectoryPage,directoryKinds,renderCanvasDirectory} from './canvas-directory.js'
import { readerPanel, mountBookReaders } from './book-readers.js'
import { authorProfilePanel, mountAuthorProfile } from './author-preferences.js'
import { worldProjectsPanel, mountWorldProjects, worldProjectsCanLeave } from './world-project-ui.js'
import { worldProjectTools } from './world-project-contract.js'
import { browserWorldDesignTools } from './world-design.js'
import { canvasPanel, mountCanvas, enterCanvasCard, focusCanvasItem, getCanvasSelection } from './canvas-ui.js'
import {storyBacklinks} from './narrative-sources.js'
import {canvasSourceLinks,equalSource} from './book-canvas-links.js'
import {locateCanvasFragment} from './canvas-text.js'
import { applyCanvas } from './canvas-model.js'
import { canvasDesk, attachCanvasDesk, openDesk, openVolumeArc, worldSourceText } from './canvas-desk.js'
import { worldRelationsPanel, mountWorldRelations, selectWorldProposal } from './world-relations-ui.js'
import { authoringGuideTool, getAuthoringGuide } from './ai-guide.js'
import {connectionPage,connectionHelp,mountConnectionStatus} from './preview-ui.js'
import {browserModeTools,previewChoice,runPreviewTask,setPreviewPreference} from './preview-client.js'
import { taskTypes, sceneForm, sceneFormFields, rememberSceneField, workflowArguments, sourceManifest, conflictFields, resolvedNotices, openManuscriptReview } from './workflow-ui.js'
import { browserReviewTools } from './review-contract.js'
import { browserOutlineTool } from './outline-contract.js'

const icons = {
  overview: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/>',
  feather: '<path d="M20 4C15 3 10 5 8 9c-1 2-1 4-1 7 3 0 5 0 7-1 4-2 6-7 6-11ZM4 20l9-9m-3 3h5"/>',
  people: '<path d="M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m16 0v-2a4 4 0 0 0-3-3.9M15 4.2a4 4 0 0 1 0 7.6"/><circle cx="10" cy="8" r="4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9S14.5 18.4 12 21c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z"/>',
  book: '<path d="M12 6C9.5 4.4 6.8 4 3 4.5V19c3.8-.5 6.5 0 9 1.5 2.5-1.5 5.2-2 9-1.5V4.5C17.2 4 14.5 4.4 12 6Zm0 0v14.5"/>',
  box: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M4 10h16M10 14h4M7 3.5h10"/>',
  caret: '<path d="m6 9 6 6 6-6"/>',
  pin: '<path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  edit: '<path d="m4 16 11.2-11.2a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8 20H4v-4Zm9.5-9.5 4 4"/>',
  spark: '<path d="M11 3c.8 5 3.2 7.5 8 8-4.8.8-7.2 3.2-8 8-.8-4.8-3.2-7.2-8-8 4.8-.5 7.2-3 8-8Zm8 13v5m-2.5-2.5h5M19 4v3m-1.5-1.5h3"/>',
  document: '<path d="M7 3h7l4 4v14H6V4a1 1 0 0 1 1-1Zm7 0v5h4M9 12h6m-6 4h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4m-12 5v4h16v-4"/>',
  upload: '<path d="M12 15V3M8 7l4-4 4 4M4 16v4h16v-4"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12 2.6 2.6 5.3-5.3"/>',
  settings: '<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',
  open: '<path d="M5 4h14v16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 0v16m3-11h6m-6 4h4"/>',
  undo: '<path d="M4 11h11a5 5 0 0 1 0 10m-6-15-5 5 5 5"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
}

const icon = name => `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ''}</svg>`
const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const chip = (label, tone = '') => `<span class="chip ${tone}">${html(label)}</span>`
const app = document.querySelector('#app')
const dialog = document.querySelector('#dialog')
const importFile = document.querySelector('#import-file')
let workspace
let librarySync
let storageStatus = '保存在此浏览器'
const shelfCache=createShelfCache()
let saveSequence=0,cacheUnreadable=false
let cloudStatus = '正在连接云端书库…'
let page = 'home'
let filters = {}
let search = ''
let mobileOpen = false
let notifyTimer
let submitDialog
let centerScope = ''
let centerModule = 'plots'
let centerSearch = ''
let centerKind = '', centerPage = 0
let undoEdit
let writeSession
let displayedContext = ''
let pendingRoute = true
let canvasAddress = {book:'', card:''}
let recordAddress, pendingRecordAddress
let pendingImpactAddress
let worldProjectId = ''
let passageAddress = null
let focusedCitationEditor = null
let pendingCanvasEntry
let receivedLibrary = false
const defaultPanel = () => matchMedia('(max-width: 1040px)').matches ? '' : 'context'
let writingPanel = defaultPanel()
let annotatedChapter

try {
  workspace = await shelfCache.read() || emptyLibrary()
} catch {
  workspace = emptyLibrary()
  cacheUnreadable=true
  storageStatus = '本机书架读取失败，请刷新后重试'
}
let state
function readAddress() {
  const params = new URLSearchParams(location.hash.slice(1))
  const view = params.get('view')
  pendingImpactAddress=['writing','canvas'].includes(view)&&params.get('inspect')?{view,book:params.get('book'),id:params.get('inspect')}:null
  recordAddress = Object.hasOwn(modules,view) && params.get('book') && params.get('record')
    ? {book:params.get('book'),type:view,id:params.get('record'),chapterId:params.get('stage')||''} : null
  pendingRecordAddress = recordAddress
  passageAddress = view==='writing' && params.get('chapter') ? {book:params.get('book'),chapter:params.get('chapter'),project:params.get('wrProject'),entry:params.get('wrEntry')} : null
  canvasAddress = view === 'canvas' ? {book:params.get('book') || '', card:params.get('card') || ''} : {book:'', card:''}
  pendingCanvasEntry = view === 'canvas' ? canvasAddress : undefined
  worldProjectId = view === 'worlds' ? params.get('world') || '' : ''
  const libraryPage = ['home','books','center','connect','worlds'].includes(view)
  state = libraryPage ? undefined : workspace.books.find(book=>book.id===params.get('book'))
  page = libraryPage ? view : state ? (view==='canvas' || Object.hasOwn(modules,view) ? view : 'writing') : 'home'
  if (passageAddress && state?.chapters.some(c=>c.id===passageAddress.chapter)) selectChapter(state,passageAddress.chapter)
  workspace.activeBook = state?.id || ''
  pendingRoute = Boolean(!state && !libraryPage && params.get('book'))
}
readAddress()

function rememberNavigation(){
  const editor=document.querySelector('#manuscript')
  const view={page,scrollY:window.scrollY,search,filters:{...filters}}
  if(page==='center')Object.assign(view,{centerModule,centerScope,centerKind,centerPage,centerSearch})
  if(page==='writing' && editor)Object.assign(view,{panel:writingPanel,chapter:activeChapter(state)?.id,
    start:editor.selectionStart,end:editor.selectionEnd,editorScroll:editor.scrollTop})
  if(page==='canvas'&&state)view.selected=getCanvasSelection(state.id).slice(0,1)
  history.replaceState({bailong:view},'')
}
let navigationTimer
function rememberCurrentView(){
  const href=location.href
  clearTimeout(navigationTimer)
  navigationTimer=setTimeout(()=>{if(location.href===href)rememberNavigation()},650)
}

const sharedSelections=new Map()
function shareSelection(book,ids) {
  let pending=sharedSelections.get(book)
  if(!pending){pending={};sharedSelections.set(book,pending)}
  pending.ids=ids
  clearTimeout(pending.timer)
  async function publish() {
    if(pending.busy || !pending.ids) return
    const current=pending.ids
    pending.busy=true
    try {
      const response=await fetch('/api/canvas-selection?'+new URLSearchParams({book}),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:current}),signal:AbortSignal.timeout(12000)})
      if(!response.ok) throw Error('选区尚未同步')
      if(pending.ids===current) pending.ids=null
    } catch { if(!pending.warned) showToast('网页选区等待同步。');pending.warned=true }
    finally {
      pending.busy=false
      if(pending.ids) {clearTimeout(pending.timer);pending.timer=setTimeout(publish,pending.ids===current?3500:0)}
      else sharedSelections.delete(book)
    }
  }
  pending.timer=setTimeout(publish,180)
}

function showToast(text) {
  const node = document.querySelector('#toast')
  node.textContent = text
  clearTimeout(notifyTimer)
  notifyTimer = setTimeout(() => { node.textContent = '' }, 3700)
}

function persist(message, sync = true) {
  if(cacheUnreadable){showToast(storageStatus);return}
  if (state) captureScene(state)
  const sequence=++saveSequence
  const report=(label,notice)=>{
    if(sequence!==saveSequence)return
    storageStatus=label
    const status=app.querySelector('#storage-status')
    if(status)status.textContent=label
    refreshSaveIndicator()
    if(notice)showToast(notice)
  }
  const saved=()=>report('已保存在此浏览器',message)
  const failed=()=>report('本地保存失败','浏览器无法保存，请导出备份。')
  try {
    const pending=shelfCache.write(workspace)
    if(pending){
      report('正在保存到本机…')
      pending.then(saved,failed)
    }else saved()
  }catch{failed()}
  if (sync) librarySync?.changed()
}

function save(message) {
  persist(message)
  render()
}

function showCloudStatus(message) {
  cloudStatus = message
  const status = app.querySelector('#cloud-status')
  if (status) status.textContent = message
  refreshSaveIndicator()
}

function saveIndicator(){
  if(cacheUnreadable||storageStatus==='本地保存失败'||storageStatus==='正在保存到本机…')return storageStatus+' · '+cloudStatus
  if(cloudStatus==='本机更改等待同步')return '已存本机 · 等待同步'
  if(storageStatus==='已保存在此浏览器'&&!['书库已同步','云端书库已就绪','正在同步书库…'].includes(cloudStatus))return '已存本机 · '+cloudStatus
  return cloudStatus
}
function refreshSaveIndicator(){
  const label=app.querySelector('[data-editor-save]')
  if(label&&label.textContent!==saveIndicator())label.textContent=saveIndicator()
}

function acceptCloudDocument(content, conflicts) {
  receivedLibrary = true
  const editor = document.activeElement?.id === 'manuscript' ? document.activeElement : null
  const previousBook = state
  const previousChapter = activeChapter(previousBook)
  workspace = browserDocument(content, workspace)
  if (previousBook) state = workspace.books.find(book => book.id === previousBook.id)
  else if (pendingRoute) readAddress()
  if(page==='writing' && passageAddress?.book===state?.id && state?.chapters.some(c=>c.id===passageAddress.chapter)) selectChapter(state,passageAddress.chapter)
  if (!workspace.books.some(book => book.id === centerScope)) centerScope = ''
  if (previousBook || state || pendingRoute) {
    const chapter = activeChapter(state)
    if (!state) {
      page = 'books'
      pendingRoute = false
      pendingCanvasEntry = undefined
    }
    if (!chapter || previousChapter?.id !== chapter.id) {
      writingPanel = defaultPanel()
      writeSession = undefined
    } else if (writeSession) {
      writeSession = { ...writeSession, book: state, chapter }
    }
    if (undoEdit && chapter && undoEdit.chapter === previousChapter && chapter.id === previousChapter?.id && undoEdit.next === chapter.manuscript) undoEdit.chapter = chapter
    else undoEdit = undefined
    updateRoute()
  }
  persist(undefined, false)
  render()
  if(editor && previousChapter?.id===activeChapter(state)?.id)document.querySelector('#manuscript')?.focus({preventScroll:true})
  if (conflicts) showToast(`检测到同时修改，已将 ${conflicts} 本书的本机改动保留为副本。`)
}

function tile(module) {
  return `<div class="tile ${module.tone}">${icon(module.icon)}</div>`
}

function toggle(action, key, value, label, id = '') {
  return `<button class="switch" type="button" role="switch" aria-checked="${value}" aria-label="${html(label)}" data-action="${action}" data-key="${key}" data-id="${html(id)}"></button>`
}

function render() {
  const existingReaders=app.querySelector('[data-reader-panel]')
  const existingProfile=app.querySelector('.shell[data-view="connect"] [data-author-profile]')
  // Book sync and mobile navigation can refresh the shell while a world entry is being edited.
  const mountedWorld = app.querySelector('[data-world-projects]')
  if (page === 'worlds' && mountedWorld?.dataset.routeId === worldProjectId) {
    for (const element of app.querySelectorAll('.sidebar, .scrim')) element.classList.toggle('open',mobileOpen)
    const workspacePanel=app.querySelector('.workspace')
    if(workspacePanel)workspacePanel.inert=mobileOpen
    app.querySelector('.mobile-menu')?.setAttribute('aria-expanded',String(mobileOpen))
    const count = app.querySelector('[data-key="books"] small')
    if (count) count.textContent = workspace.books.length
    return
  }
  const active = document.activeElement
  const focusData = active instanceof HTMLButtonElement && active.dataset.action ? { ...active.dataset } : null
  const chapter = activeChapter(state)
  const previousEditor=app.querySelector('#manuscript')
  const keepRange=page==='writing' && previousEditor && previousEditor.dataset.chapter===chapter?.id &&
    previousEditor.dataset.book===state?.id && previousEditor.value===editorText(chapter.manuscript)
  const range=keepRange && [previousEditor.selectionStart,previousEditor.selectionEnd,previousEditor.scrollTop]
  const composeField=keepRange && active?.matches('#writing-panel textarea[name]') ? active : null
  const label = { home: '首页', writing: '章节写作', books: '书架', worlds:'世界书创作', center: '模块库', connect: 'AI 接入', canvas: '叙事画布' }[page] || modules[page]?.title
  const nav = (action, key, title, glyph, current = false, extra = '') => `<button type="button" class="nav-item" title="${html(title)}" data-action="${action}" data-key="${html(key)}"${current ? ' aria-current="page"' : ''}>${icon(glyph)}<span class="nav-text">${html(title)}</span>${extra}</button>`
  const navItem = (key, title, glyph, extra) => nav('navigate', key, title, glyph, page === key, extra)
  const selectedModule = modules[page]
  const result = state && previewWritingChapter(state)
  app.innerHTML = `
    <div class="shell" data-view="${page}">
      <aside id="sidebar" class="sidebar ${mobileOpen ? 'open' : ''}">
        <button type="button" class="drawer-close btn plain small" data-action="mobile" aria-label="收起导航">收起导航</button>
        <button type="button" class="brand" data-action="navigate" data-key="home"><span class="brand-mark" aria-hidden="true">白</span><strong>白龙书屋</strong></button>
        <nav aria-label="创作导航" class="nav">
          <div class="nav-group">
            ${navItem('home', '首页', 'home')}
            ${navItem('books', '书架', 'book', `<small>${workspace.books.length}</small>`)}
            ${navItem('worlds', '世界书创作', 'globe')}
            ${navItem('center', '模块库', 'overview')}
            ${navItem('connect', 'AI 接入', 'spark')}
          </div>
          ${state ? `<div class="nav-group">
            <div class="nav-label"><span>当前书籍</span>${state.example ? '<small>示例</small>' : ''}</div>
            <label class="book-picker"><span class="sr-only">切换书籍</span><select id="book-picker">${options({ '': '退出当前书籍', ...Object.fromEntries(workspace.books.map(book => [book.id, book.project.title])) }, state.id)}</select></label>
            ${navItem('canvas', '叙事画布', 'layers')}
            ${nav('open-story-directory','','叙事目录','document')}
            ${page === 'canvas' ? `${nav('volume-arc','','分卷人物','people')}<details class="rail-desk"><summary class="nav-item">${icon('settings')}<span class="nav-text">创作工具</span>${icon('caret')}</summary>${canvasDesk()}</details>` : ''}
            <div class="nav-label folder-label">目录</div>
            ${chapterNavigation(state, nav)}
            ${nav('new-chapter', '', '新增章节', 'plus')}
          </div>
          <div class="nav-group">
            <div class="nav-label">本书资料</div>
            ${Object.entries(modules).map(([key, module]) => navItem(key, module.title, module.icon, `<small>${state.records[key].length}</small>`)).join('')}
          </div>` : ''}
          <div class="nav-group">
            ${selectedModule ? `<div class="nav-toggle"><span>加载此模块</span>${toggle('toggle-module', page, state.modules[page], `启用 ${selectedModule.title} 模块`)}</div>${nav('add', page, `新增${selectedModule.singular === 'Skill' ? ' Skill' : selectedModule.singular}`, 'plus')}` : ''}
            ${state && !chapter ? nav('scene', '', '编辑书籍信息', 'settings') : ''}
            ${page === 'worlds' ? '' : nav('new-book', '', '新建书籍', 'plus')}
          </div>
        </nav>
        <div class="sidebar-foot">
          <details class="menu"><summary class="nav-item">${icon('box')}<span class="nav-text">备份与导入</span>${icon('caret')}</summary><div class="menu-list">
            <button type="button" data-action="sync-library">${icon('check')}立即同步书库</button>
            <button type="button" data-action="show-archive">${icon('book')}作品归档</button>
            <button type="button" data-action="export">${icon('download')}导出书架备份</button>
            <button type="button" data-action="import">${icon('upload')}导入为新书籍</button>
          </div></details>
          <div class="save-state">${icon('check')}<span id="storage-status">${storageStatus}</span></div>
          <div class="save-state cloud-state" role="status">${icon('globe')}<span id="cloud-status">${html(cloudStatus)}</span></div>
        </div>
      </aside>
      <button class="scrim ${mobileOpen ? 'open' : ''}" type="button" data-action="mobile" aria-label="关闭导航"></button>
      <div class="workspace" ${mobileOpen?'inert':''}>
        <header class="topbar">
          <div class="crumb"><button class="btn plain icon-only mobile-menu" type="button" data-action="mobile" aria-expanded="${mobileOpen}" aria-controls="sidebar" aria-label="导航菜单">${icon('menu')}</button><span class="crumb-root">${html(state?.project.title || '白龙书屋')}</span><span class="crumb-sep" aria-hidden="true">/</span><strong>${label}</strong></div>
          ${page==='writing'&&chapter?`<span class="top-status editor-save" data-editor-save role="status">${html(saveIndicator())}</span>`:`<span class="top-status">${state&&selectedModule&&chapter?'本章候选 '+result.selected[page].length+' 条':''}</span>`}
        </header>
        <main id="main" class="content ${page === 'writing' ? 'writing-content' : ''}" tabindex="-1">${page === 'home' ? home() : page === 'writing' ? writing(chapter, result) : page === 'books' ? shelf() : page === 'worlds' ? worldProjectsPanel() : page === 'center' ? center() : page === 'connect' ? connectionPage() : page === 'canvas' ? canvasPanel() : library(page)}${state && (page==='canvas' || page==='writing') ? narrativePanel() : ''}</main>
      </div>
    </div>`
  if (page === 'worlds') {
    const host = app.querySelector('[data-world-projects]')
    host.dataset.routeId = worldProjectId
    void mountWorldProjects(host, {projectId:worldProjectId, navigate:id=>navigate('worlds',id)})
  }
  if(page==='connect'){
    const main=app.querySelector('#main')
    void mountConnectionStatus(main.querySelector('[data-client-mcp-state]'))
    if(existingProfile)main.append(existingProfile)
    else {main.insertAdjacentHTML('beforeend',authorProfilePanel());mountAuthorProfile(main.querySelector('[data-author-profile]'))}
  }
  if (focusData) [...app.querySelectorAll('button[data-action]')].find(node => Object.entries(focusData).every(([key, value]) => node.dataset[key] === value))?.focus({ preventScroll: true })
  if (page === 'canvas' && state) {
    const desk = deskBindings(state)
    const book = state
    const entry = pendingCanvasEntry?.book === book.id ? pendingCanvasEntry : undefined
    // A second browser can open a link before its local copy has the new card.
    const missingCard = Boolean(entry?.card && !book.canvas?.nodes.some(node => node.id === entry.card))
    const waitForCard = missingCard && !receivedLibrary
    if (!waitForCard) pendingCanvasEntry = undefined
    mountCanvas(app.querySelector('[data-narrative-canvas]'), state, { persist, shareSelection, notify:showToast, writeWithSelection, openPassage:desk.openPassage,openStoryNode:openNarrativeNode,
      initialCard:waitForCard ? undefined : missingCard ? '' : entry?.card,
      onScopeChange:card => {
        if (book !== state || page !== 'canvas' || (waitForCard && !card)) return
        if (canvasAddress.book === book.id && canvasAddress.card === card) return
        rememberNavigation()
        pendingCanvasEntry = undefined
        canvasAddress = {book:book.id, card}
        updateRoute(true)
      },
      searchArchive:async(query,offset)=>{
        const response=await fetch('/api/worldbook?'+new URLSearchParams({book:book.id,q:query,offset}))
        if(!response.ok)throw Error('原件暂时无法读取。')
        return response.json()
      },
      exportSelection:ids=>openDesk(state,desk,'to-entry',{ids}), openSource:ref=>openCanvasSource(ref,book), openVolumeArc:initial=>openVolumeArc(state,desk,initial),
      openRelationProposal:(taskId,proposalId)=>{if(selectWorldProposal(book,taskId,proposalId))switchBook(book.id,'world')} })
    attachCanvasDesk(app.querySelector('[data-canvas-desk]'), state, desk)
  }
  mountCenterSources()
  if(page==='writing'){
    const profile=app.querySelector('#writing-panel [data-author-profile]')
    if(profile)mountAuthorProfile(profile,text=>{
      const input=app.querySelector('#writing-panel [name="instruction"]')
      if(!input)throw Error('请重新打开本章的 AI 协作。')
      const merged=[input.value.trimEnd(),text].filter(Boolean).join('\n\n')
      if(merged.length>12000)throw Error('选入的内容过长，请减少勾选项。')
      input.value=merged;input.dispatchEvent(new Event('input',{bubbles:true}))
    })
  }
  if(page==='books'){
    const area=app.querySelector('#main')
    const bookList=JSON.stringify(workspace.books.map(b=>[b.id,b.project.title]))
    if(existingReaders?.dataset.books===bookList)area.append(existingReaders)
    else {
      area.insertAdjacentHTML('beforeend',readerPanel())
      const readers=area.querySelector('[data-reader-panel]')
      readers.dataset.books=bookList
      mountBookReaders(readers,workspace.books,()=>librarySync.flush())
    }
  }
  const narrative=app.querySelector('[data-narrative-studio]')
  if(narrative && state){
    const desk=deskBindings(state)
    mountNarrative(narrative,state,{chapter,selection:currentSelection,save:force=>{persist();if(force||page==='canvas')render()},openPassage:desk.openPassage,openCanvas:desk.focus,openSource:openCanvasSource})
  }
  const editor=app.querySelector('#manuscript')
  mountPassageInterface(editor,app.querySelector('[data-passage-tools]'))
  const reviewPanel=app.querySelector('#writing-panel .collaboration')
  if(reviewPanel)arrangeReview(reviewPanel,chapter)
  if(editor){
    if(range){editor.setSelectionRange(range[0],range[1]);editor.scrollTop=range[2]}
    updatePassageTools()
    if(composeField){
      const next=app.querySelector(`#writing-panel textarea[name="${CSS.escape(composeField.name)}"]`)
      if(next?.value===composeField.value){
        next.focus({preventScroll:true})
        next.setSelectionRange(composeField.selectionStart,composeField.selectionEnd)
        next.scrollTop=composeField.scrollTop
      }
    }
  }
  if(editor && passageAddress?.project && passageAddress.entry && chapter?.id===passageAddress.chapter && focusedCitationEditor!==editor){
    focusedCitationEditor=editor
    void Promise.resolve(focusWorldCitation(state,chapter,editor,showToast)).catch(e=>{if(editor.isConnected)showToast(e.message)})
  }
  mountWorldbook(app.querySelector('[data-worldbook]:not([data-center-sources])'), item => locateSource(state,'world_sources',item.id,item.title),
    item => openDesk(state,deskBindings(state),'from-entry',{type:'world_sources',id:item.id,title:item.title}),
    {editOriginal:(item,digest)=>editOriginal(state,item,digest),before:()=>librarySync.flush(),afterReference:()=>librarySync.force(),after:(id,version)=>{const book=workspace.books.find(row=>row.id===id);if(book){book.worldbookVersion=version;persist('世界书原件已导入。',false);librarySync.force()}}})
  const relationPanel=app.querySelector('[data-world-relations]')
  if(receivedLibrary&&pendingImpactAddress&&pendingImpactAddress.book===state?.id&&pendingImpactAddress.view===page){
    const target=pendingImpactAddress;pendingImpactAddress=null
    if(target.view==='canvas')focusCanvasItem(state.id,target.id)
    else if(state.canvas?.nodes.some(n=>n.story&&n.id===target.id))openNarrativeNode(state.id,target.id)
    else showToast('这项叙事记录已移除。')
  }
  if (relationPanel && state) mountWorldRelations(relationPanel,state,{flush:()=>librarySync.flush(),changed:()=>librarySync.force(),notify:showToast,openSource:openCanvasSource,openEdge:id=>deskBindings(state).focus(id)})
  if(receivedLibrary && pendingRecordAddress?.book===state?.id && pendingRecordAddress?.type===page){
    const ref=pendingRecordAddress
    pendingRecordAddress=null
    void openCanvasSource(ref,state)
  }
  const sourcePreview = app.querySelector('#worldbook-context-preview')
  if (sourcePreview && state.modules.world) {
    const previewBook=state
    const synced=hasChapterOutline(previewBook,chapter) ? librarySync.flush() : Promise.resolve()
    synced.then(()=>writingSources(previewBook, chapter,chapter.instruction,undefined,undefined,workflowArguments(sceneForm(previewBook,chapter)))).then(result => {
      const entries = result.worldReview?.items.filter(item => item.sourceType === 'archive') ?? []
      if (!sourcePreview.isConnected || !entries.length) return
      sourcePreview.innerHTML = `<section class="context-group"><h3>命中的导入世界书<span>${entries.length}</span></h3>${entries.map(item => `<div class="context-item"><details><summary><strong>${html(item.title)}</strong><small>${html(item.reason)} · ${scopeLabel(item)}</small></summary><p>${item.previewTruncated ? '列表预览已截断\n' : ''}${html(item.sample)}</p></details></div>`).join('')}</section>`
    }).catch(error => { if (sourcePreview.isConnected) sourcePreview.textContent = error.message })
  }
}

const countWords = value => Array.from(value.replace(/\s/g, '')).length.toLocaleString('zh-CN')

function deskBindings(book) {
  function enter(view) { if (state !== book || page !== view) switchBook(book.id,view) }
  return {
    showDialog,dialog,field,closeButton,save,persist,notify:showToast,
    checkBookVersion:next=>checkBookVersionCapacity(workspace,next),
    pendingVersion:id=>Boolean(librarySync?.pendingVersion(book.id,id)),
    selection:()=>getCanvasSelection(book.id),
    openSource:ref=>{ if(state!==book) enter('canvas'); return openCanvasSource(ref) },
    focus:id=>{ enter('canvas'); focusCanvasItem(book.id,id) },
    writeChapter:id=>{
      enter('writing')
      writingPanel='ai'
      openChapter(id)
      void syncTask()
    },
    openPassage:(id,start,end)=>{
      annotatedChapter=null
      enter('writing')
      openChapter(id)
      const editor=document.querySelector('#manuscript')
      if(editor && start!=null) {
        const body=activeChapter(book).manuscript
        revealPassage(editor,editorOffset(body,start),editorOffset(body,end??start))
      }
    },
  }
}

function chapterNavigation(book, nav) {
  return chapterGroups(book).map(({ title, chapters }) => {
    if (!chapters.length) return ''
    return `<div class="chapter-group">${title ? `<div class="volume-label">${html(title)}</div>` : ''}${chapters.map(chapter => nav('select-chapter', chapter.id, chapter.title, 'document', page === 'writing' && chapter.id === book.activeChapter)).join('')}</div>`
  }).join('')
}

function home() {
  return `<section class="home-cover" aria-labelledby="home-title">
    <div class="home-art" aria-hidden="true"></div>
    <div class="home-copy">
      <h1 id="home-title">白龙书屋</h1>
      <nav class="home-doors" aria-label="选择创作工作区">
        <button type="button" data-action="navigate" data-key="books">${icon('book')}<span><strong>小说创作</strong><small>书架与章节</small></span></button>
        <button type="button" data-action="navigate" data-key="worlds">${icon('globe')}<span><strong>世界书创作</strong><small>世界与设定</small></span></button>
      </nav>
    </div>
  </section>`
}

function hasReview(chapter) {
  return Boolean(chapter.suggestion.trim() || chapter.detachedReview)
}
const reviewTabLabel=chapter=>hasReview(chapter)?'AI 协作 · 待审':'AI 协作'

function writing(chapter, context) {
  if (!chapter) return `<section class="welcome"><div class="eyebrow">${icon('book')} ${html(state.project.title)}</div><h1>从第一章开始</h1><p>创建一章后，就可以写正文和加载资料。</p><div class="left-actions"><button class="btn primary" type="button" data-action="new-chapter">${icon('plus')}新增章节</button></div></section>`
  const volume = state.records.plots.find(item => item.id === chapter.scene.volume)
  const hasUndo = undoEdit?.chapter === chapter
  const panelButton = (key, label, glyph) => `<button type="button" class="btn panel-button" data-action="writing-panel" data-key="${key}" aria-expanded="${writingPanel === key}" aria-controls="writing-panel">${icon(glyph)}${label}</button>`
  return `<header class="writing-head chapter-toolbar">
      <div class="writing-identity">${volume||chapter.scene.region?`<div class="writing-location">${[volume?.title,chapter.scene.region].filter(Boolean).map(html).join(' · ')}</div>`:''}
        <div class="chapter-title-picker"><h1 id="chapter-title">${html(chapter.title)}</h1>${icon('caret')}<select id="chapter-picker" aria-label="切换章节">${options(Object.fromEntries(timeline(state).map(item => [item.id, item.title])), chapter.id)}</select></div>
      </div>
      <div class="chapter-tools">${panelButton('context', context.total ? '本章资料 · '+context.total : '本章资料', 'layers')}${panelButton('ai', reviewTabLabel(chapter), 'spark')}
        <details class="chapter-more"><summary class="btn plain small">${icon('settings')}章节工具</summary><div class="chapter-more-menu">
          <button type="button" class="btn plain small" data-action="world-passage">${icon('globe')}选段提议设定</button>
          <button type="button" class="btn plain small" data-action="locate-source" data-key="chapters" data-id="${html(chapter.id)}">${icon('layers')}本章画布</button>
          <button type="button" class="btn plain small" data-action="chapter-settings">${icon('settings')}章节设置</button>
        </div></details>
      </div>
    </header>
    <div class="writing-layout ${writingPanel ? 'with-panel' : ''}">
    <section class="editor-card" aria-labelledby="chapter-title">
      <div class="editor-surface">${annotatedChapter===chapter.id?annotatedManuscript(chapter):`<textarea id="manuscript" data-book="${html(state.id)}" data-chapter="${html(chapter.id)}" aria-label="章节正文" spellcheck="false" placeholder="从这里开始写。" autocapitalize="off">\n${html(chapter.manuscript)}</textarea>`}</div>
      <div class="story-actions passage-tools" data-passage-tools hidden><button type="button" class="btn outline small" data-action="revise-selection">改写选段</button><button type="button" class="btn plain small" data-action="trace-selection">查选段来源</button><button type="button" class="btn plain small" data-action="link-selection">关联叙事线索</button></div>
      <div class="editor-foot"><button type="button" class="btn plain small" data-action="annotate-manuscript" aria-pressed="${annotatedChapter===chapter.id}">${annotatedChapter===chapter.id?'返回编辑':'资料标注'}</button>
        ${hasUndo ? '<button class="btn plain small" type="button" data-action="undo-draft">撤销上次应用</button>' : ''}<span id="word-count">${countWords(chapter.manuscript)} 字</span></div>
    </section>
    <aside id="writing-panel" class="writing-panel" aria-label="${writingPanel === 'ai' ? 'AI 协作' : '本章资料'}"${writingPanel ? '' : ' hidden'}>${writingPanel ? `<div class="mobile-sheet-bar"><span data-sheet-selection>本章正文</span><button class="btn plain small" type="button" data-action="writing-panel" data-key="${writingPanel}">收起面板</button></div>` : ''}${writingPanel === 'ai' ? collaborationPanel(chapter) : writingPanel === 'context' ? contextPanel(context) : ''}</aside>
    </div>`
}

function shelf() {
  return `<section class="view-head shelf-head"><h1>书架</h1><p>${workspace.books.length ? `共 ${workspace.books.length} 部作品` : '书架还是空的。你可以新建作品，或导入已有的书架备份。'}</p><div class="left-actions"><button class="btn primary" type="button" data-action="new-book">${icon('plus')}新建书籍</button>${!workspace.books.length ? `<button class="btn outline" type="button" data-action="import">${icon('upload')}导入书籍</button>` : ''}</div></section>
    <div class="shelf-grid">${workspace.books.map(book => {
      const chapter = activeChapter(book)
      return `<button type="button" class="book-card" data-action="open-book" data-key="${html(book.id)}">
        <span class="book-cover-art" aria-hidden="true"><i></i><span class="book-cover-title">${html(book.project.title)}</span></span>
        <span class="book-details"><small>${html(book.project.genre || '小说')}</small><strong>${html(book.project.title)}</strong><span class="book-meta">${icon('document')}${book.chapters.length} 章</span>
        ${chapter ? `<span class="book-current">${icon('open')}<span>${html(chapter.title)}</span></span>` : ''}</span></button>`
    }).join('')}</div>`
}

function center() {
  const catalog={...modules,story:{title:'线索与画布',tone:'',icon:'overview'}}
  return `<section class="view-head"><h1>模块库</h1><p>按书籍查找和编辑写作资料。</p></section>
    <div class="module-tabs" role="group" aria-label="选择模块">${Object.entries(catalog).map(([key, module]) => `<button type="button" class="filter module-tab" data-action="center-module" data-key="${key}" aria-pressed="${centerModule === key}">${tile(module)}<span>${module.title}</span></button>`).join('')}</div>
    <div class="center-filter"><label>书籍 <select id="center-scope">${options(bookOptions('全部书籍'), centerScope)}</select></label><label class="search">${icon('search')}<input id="center-search" type="search" value="${html(centerSearch)}" aria-label="搜索模块库" placeholder="搜索条目"></label></div>
    ${centerModule==='story'?`<label class="directory-filter">记录类型 <select id="center-kind">${options(directoryKinds,centerKind)}</select></label>`:''}
    <div class="center-list" id="center-results">${centerResults()}</div>`
}

function bookOptions(empty) {
  return { '': empty, ...Object.fromEntries(workspace.books.map(book => [book.id, book.project.title])) }
}

function centerResults() {
  const key = centerModule
  const module = modules[key]
  const term = centerSearch.trim().toLocaleLowerCase('zh-CN')
  const books = workspace.books.filter(book => !centerScope || book.id === centerScope)
  if(key==='story')return renderCanvasDirectory(canvasDirectoryPage(books,term,centerKind,centerPage),html)
  return books.map(book => {
    const records = book.records[key].filter(item => matchesTerm(item, term) || (dynamicModules.includes(key) && recordStages(book, key, item.id).some(stage => matchesTerm(stage, term))))
    if (term && !records.length && key !== 'world') return ''
    const chapter = activeChapter(book)
    const context = chapter && previewWritingChapter(book)
    const loaded = new Set(context?.selected[key].map(item => item.id))
    return `<section class="center-book" aria-label="${html(book.project.title)}"><div class="center-book-head"><div><h2>${icon('book')}${html(book.project.title)}</h2><small>${book.records[key].length} 条 · ${book.modules[key] ? (chapter ? `${html(chapter.title)}加载 ${loaded.size} 条` : '已启用') : '模块已关闭'}</small></div><div class="left-actions"><button type="button" class="btn plain small" data-action="open-module" data-key="${key}" data-id="${html(book.id)}">打开本书模块</button><button type="button" class="btn outline small" data-action="add" data-key="${key}" data-book="${html(book.id)}">${icon('plus')}新增${module.singular === 'Skill' ? ' Skill' : module.singular}</button></div></div>
    <div class="records center-records">${records.map(item => recordRow(book, key, item, item.enabled ? '已启用' : '已关闭')).join('') || (term ? '' : '<p class="empty">这本书还没有添加此类资料。</p>')}</div>${key === 'world' ? worldbookPanel(book,term) : ''}</section>`
  }).join('') || `<div class="empty">${term ? '没有找到匹配的条目。' : '书架还没有书籍。'}</div>`
}

let centerSearchTimer
function mountCenterSources() {
  for (const panel of app.querySelectorAll('[data-center-sources]')) {
    const book=workspace.books.find(row=>row.id===panel.dataset.worldbook)
    mountWorldbook(panel,item=>locateSource(book,'world_sources',item.id,item.title),null,{editOriginal:(item,digest)=>editOriginal(book,item,digest)})
  }
}

const matchesTerm = (item, term) => !term || Object.entries(item).some(([key, value]) => !['id', 'recordId', 'chapterId'].includes(key) && typeof value === 'string' && value.toLocaleLowerCase('zh-CN').includes(term))

function contextReason(key, item) {
  if (key === 'skills') return '写作规则已启用'
  if (key === 'characters') {
    if (state.settings.characterScope === 'all') return `从总角色库加载 · ${characterGroups[item.scope]}`
    if (state.settings.characterScope === 'recent' && item.scope === 'current') return '当前角色包含在近期范围'
    return `归入${characterGroups[item.scope]}`
  }
  if (key === 'world') return worldMatchReason(item, state.project)
  if (item.kind !== 'event') return item.kind === 'story' ? '全书大纲已启用' : '对应本章分卷'
  return eventScopes[state.settings.eventScope]
}

function contextPanel(context) {
  const sections = Object.entries(modules).map(([key, module]) => {
    const group = [...context.selected[key], ...context.paused[key]]
    const active = new Set(context.selected[key].map(item => item.id))
    if (!group.length) return ''
    return `<section class="context-group"><h3>${icon(module.icon)}${module.title}<span>${active.size}</span></h3>${group.map(item => {
      const included = active.has(item.id)
      return `<div class="context-item ${included ? '' : 'muted'}"><details><summary><strong>${html(item.title)}</strong><small>${included ? html(contextReason(key, item)) : '本章已暂停'}${item.stageChapter ? ` · 状态自 ${html(item.stageChapter)}` : ''}</small></summary><p>${html(item.body)}</p>${item.relationships ? `<p>关系　${html(item.relationships)}</p>` : ''}${item.voice ? `<p>语言　${html(item.voice)}</p>` : ''}</details><button type="button" class="btn plain small context-toggle" data-action="mute-context" data-key="${key}" data-id="${html(item.id)}" aria-label="${included ? '暂停加载' : '恢复加载'} ${html(item.title)}">${included ? '暂停' : '恢复'}</button></div>`
    }).join('')}</section>`
  }).join('')
  return `<header class="panel-head"><div><h2>本章资料</h2><p>${context.total} 项书内候选</p></div><button class="btn plain small" type="button" data-action="preview">预览本场取材</button></header><div class="context-body">${sections || '<p class="empty">当前没有匹配的书内资料。</p>'}<div id="worldbook-context-preview"></div></div>`
}

function previewText(text) {
  return `<div class="preview-text">${text.split('\n\n').map(block => `<div>${block.split('\n').map(line => {
    const head = /^(#{1,3}) (.*)$/.exec(line)
    return head ? `<strong class="text-h${head[1].length}">${html(head[2])}</strong>` : `<p>${html(line)}</p>`
  }).join('')}</div>`).join('')}</div>`
}

function options(entries, selected) {
  return Object.entries(entries).map(([key, title]) => `<option value="${html(key)}"${key === selected ? ' selected' : ''}>${html(title)}</option>`).join('')
}

const libraryFilters = {
  skills: { all: '全部 Skill', enabled: '已启用', disabled: '已关闭' },
  characters: { all: scopes.all, recent: scopes.recent, current: scopes.current },
  plots: { all: '全部剧情', ...plotKinds },
  world: { all: '全部条目', ...worldRules },
}

function library(key) {
  const module = modules[key]
  const filter = filters[key] || 'all'
  let settings = ''
  if (key === 'characters') settings = `
    <div class="options-panel"><strong>上下文加载范围</strong><label><select data-setting="characterScope" aria-label="角色加载范围">${options(scopes, state.settings.characterScope)}</select></label><p>近期情节角色包含当前角色。可逐张启停角色卡。</p></div>`
  if (key === 'plots') settings = `
    <div class="options-panel"><strong>加载层级</strong>
      ${Object.entries(plotKinds).map(([kind, title]) => `<label><input type="checkbox" data-layer="${kind}" ${state.settings.plotLayers[kind] ? 'checked' : ''}>${title}</label>`).join('')}
      <label>事件范围<select data-setting="eventScope">${options(eventScopes, state.settings.eventScope)}</select></label>
      <p>分卷大纲跟随本章所属分卷。可在章节设置中选择分卷和事件。</p>
    </div>`
  if (key === 'world') settings = `
    <div class="options-panel"><strong>当前地点 · ${html(state.project.region || '未设置')}</strong><strong>当前关键词 · ${html(state.project.keywords || '未设置')}</strong><button class="btn plain small" type="button" data-action="scene">${icon('edit')}修改场景</button><p>常驻条目直接加载。地点按名称匹配，关键词从场景名、地点、关键词与创作要求中匹配。优先级高的条目排在前面。</p></div>`
  if (key === 'skills') settings = '<div class="options-panel"><strong>Skill 可同时加载</strong><p>打开任意数量的 Skill。已启用的规则按列表顺序加入上下文。</p></div>'
  return `
    <div class="library-heading view-head">
      <div class="library-title">${tile(module)}<div><h1>${module.title}</h1><p>${module.description}</p></div></div><button class="btn outline" type="button" data-action="add" data-key="${key}">${icon('plus')}新增${module.singular === 'Skill' ? ' Skill' : module.singular}</button>
    </div>
    ${dynamicModules.includes(key) ? '<p class="stage-note">用「阶段状态」记录变化。状态从指定章节开始生效，直到下一次变更。</p>' : ''}
    ${settings}
    ${key === 'world' ? worldbookPanel(state) + worldRelationsPanel(state) : ''}
    <div class="list-toolbar">
      <div class="filters" role="group" aria-label="筛选条目">${Object.entries(libraryFilters[key]).map(([value, title]) => `<button type="button" class="filter" data-action="filter" data-key="${value}" aria-pressed="${filter === value}">${title}</button>`).join('')}</div>
      <label class="search">${icon('search')}<input id="search" type="search" value="${html(search)}" aria-label="搜索条目" placeholder="搜索条目"></label>
    </div>
    <div id="records" class="records">${recordList(key)}</div>`
}

function recordList(key) {
  const filter = filters[key] || 'all'
  const term = search.trim().toLocaleLowerCase('zh-CN')
  const chapter = activeChapter(state)
  const order = timeline(state)
  const all = state.records[key].map(item => effectiveRecord(state, key, item, chapter, order))
  const project = state.project
  const context = previewWritingChapter(state)
  const loaded = new Set(context.selected[key].map(item => item.id))
  const paused = new Set(context.paused[key].map(item => item.id))
  const filtered = all.filter(item => {
    if (!matchesTerm(item, term) && !(dynamicModules.includes(key) && recordStages(state,key,item.id).some(stage=>matchesTerm(stage,term)))) return false
    if (filter === 'all') return true
    if (key === 'skills') return item.enabled === (filter === 'enabled')
    if (key === 'characters') return characterInScope(item, filter)
    return (key === 'plots' ? item.kind : item.rule) === filter
  })
  if (!filtered.length) return `<div class="empty"><p>${all.length ? '没有符合当前筛选的条目。' : '还没有条目。'}</p>${all.length ? '<button type="button" class="btn outline small" data-action="clear-filter">清除筛选</button>' : ''}</div>`
  return filtered.map(item => {
    let status = item.enabled ? '未加载' : '已关闭'
    if (!chapter && item.enabled) status = '已启用'
    else if (paused.has(item.id)) status = '本章暂停'
    else if (loaded.has(item.id)) status = '本章候选'
    else if (key === 'world' && item.enabled && state.modules.world && !worldMatch(item, project)) status = '条件未匹配'
    return recordRow(state, key, item, status, loaded.has(item.id), true)
  }).join('')
}

function recordRow(book, key, item, status, loaded = false, local = false) {
  const tags = {
    skills: [item.category], characters: [item.role, characterGroups[item.scope]],
    plots: [plotKinds[item.kind], item.kind === 'event' ? book.records.plots.find(record => record.id === item.parent)?.title : ''],
    world: [item.category, worldRules[item.rule], item.rule !== 'always' ? item.pattern : ''],
  }[key]
  const attributes = `data-key="${key}" data-id="${html(item.id)}" data-book="${html(book.id)}"`
  const stages = dynamicModules.includes(key) ? recordStages(book, key, item.id) : null
  const term=(local?search:centerSearch).trim().toLocaleLowerCase('zh-CN')
  const stageMatches=term?(stages||[]).filter(stage=>matchesTerm(stage,term)):[]
  const development = key === 'characters' ? '人物发展画布' : key === 'plots' ? '剧情分画布' : ''
  const linked = book.canvas?.nodes.some(node=>node.source?.type===key && node.source.id===item.id)
  const primaryAction = development ? 'open-development' : 'edit'
  const primaryLabel = development ? (linked ? '打开' : '建立')+item.title+'的'+development : '编辑'+item.title
  const rowTools = [
    item.sourceId && '<button type="button" class="btn plain small" data-action="open-source-revision" '+attributes+'>查看修订所据原件</button>',
    item.sourceId && local && activeChapter(book) && '<button type="button" class="btn plain small" data-action="mute-context" '+attributes+'>'+ (activeChapter(book).muted.world.includes(item.id)?'本章恢复':'本章暂停')+'</button>',
    `<button type="button" class="btn plain small" data-action="locate-source" ${attributes}>查看画布关联</button>`,
    key==='world' && `<button type="button" class="btn plain small" data-action="source-to-canvas" ${attributes}>从原文生成画布</button>`,
    key==='world' && local && `<button type="button" class="btn plain small" data-relation-request="world" data-source-id="${html(item.id)}">从原文提议关系</button>`,
    (key==='characters' || key==='plots' && item.kind==='volume') && `<button type="button" class="btn plain small" data-action="volume-arc" ${attributes}>查看分卷人物经历</button>`,
  ].filter(Boolean).join('')
  if (item.stageChapter) tags.push(`自 ${item.stageChapter}`)
  return `<article class="record">
    ${local ? `<div class="record-ops">${toggle('toggle-item', key, item.enabled, `启用${item.title}`, item.id)}</div>` : ''}
    <div class="record-main"><div class="record-title"><h3><button class="record-edit" type="button" aria-label="${html(primaryLabel)}" title="${html(primaryLabel)}" data-action="${primaryAction}" ${attributes}>${html(item.title)}</button></h3>${primaryAction === 'open-development' ? `<button class="btn plain small" type="button" aria-label="编辑${html(item.title)}" data-action="edit" ${attributes}>${icon('edit')}编辑资料</button>` : ''}${tags.filter(Boolean).map(label => chip(label)).join('')}${chip(status, loaded ? 'match' : 'aside')}</div><p class="record-body">${html(item.body)}</p><details class="record-tools"><summary>画布与创作</summary><div>${rowTools}</div></details></div>
    ${stageMatches.map(s=>`<button type="button" class="btn plain small" data-action="edit-stage" ${attributes} data-stage="${html(s.chapterId)}">匹配阶段 · ${html(book.chapters.find(c=>c.id===s.chapterId)?.title)}</button>`).join('')}
    ${stages ? `<button class="btn plain small stage-button" type="button" data-action="stages" ${attributes} aria-label="${html(item.title)}的阶段状态">${icon('clock')}阶段状态${stages.length ? ` ${stages.length}` : ''}</button>` : ''}
  </article>`
}

function showDialog(title, body, footer, onSubmit) {
  submitDialog = onSubmit
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${html(title)}</h2><button type="button" class="btn plain icon-only small" data-action="close" aria-label="关闭窗口">${icon('close')}</button></div><form id="dialog-form"><div class="dialog-body">${body}</div><div class="dialog-foot">${footer}</div></form>`
  if (!dialog.open) dialog.showModal()
  const firstField = dialog.querySelector('[autofocus], input:not([type="hidden"]), textarea, select') || dialog.querySelector('button')
  firstField?.focus()
}

const closeButton = '<button class="btn outline" type="button" data-action="close">取消</button>'
const saveButton = '<button class="btn primary" type="submit">保存</button>'

function field(label, name, value, params = {}) {
  const { type = 'text', wide, hint, placeholder, required, choices, min, max, rows = 3, hidden } = params
  const joined = `name="${name}"${required ? ' required' : ''}${placeholder ? ` placeholder="${html(placeholder)}"` : ''}${params.suggestions?' list="field-suggestions-'+name+'"':''}`
  let control = `<input type="${type}" ${joined} value="${html(value)}"${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}>`
  if (type === 'textarea') control = `<textarea rows="${rows}" ${joined}>${html(value)}</textarea>`
  if (type === 'select') control = `<select ${joined}>${options(choices, value)}</select>`
  if(params.suggestions) control+=`<datalist id="field-suggestions-${name}">${params.suggestions.map(value=>`<option value="${html(value)}"></option>`).join('')}</datalist>`
  return `<label class="field ${wide ? 'span' : ''}" data-field="${name}"${hidden ? ' hidden' : ''}>${html(label)}${control}${hint ? `<small>${html(hint)}</small>` : ''}</label>`
}

function plotChoices(kind, empty, predicate = () => true, book = state) {
  return { '': empty, ...Object.fromEntries(book.records.plots.filter(item => item.kind === kind && predicate(item)).map(item => [item.id, item.title])) }
}

function editScene(settings = false) {
  const project = state.project
  const chapter = activeChapter(state)
  const events = volume => plotChoices('event', '未指定事件', item => !item.parent || item.parent === volume)
  const fields = [
    field('小说名称', 'title', project.title, { required: true }),
    field('题材或类型', 'genre', project.genre, { placeholder: '填写作品类型' }),
    ...(chapter ? [field('章节名称', 'chapterName', chapter.title, { wide: true, required: true }),
    field('当前分卷', 'volume', project.volume, { type: 'select', choices: plotChoices('volume', '未指定分卷') }),
    field('当前事件', 'event', project.event, { type: 'select', choices: events(project.volume) }),
    field('场景名称', 'scene', project.scene, { placeholder: '输入章节或场景名称' }),
    field('当前地点', 'region', project.region, { placeholder: '填写本场景对应的地点名称', hint: '按世界书地点名称匹配，多个地点用逗号分隔。' }),
    field('场景关键词', 'keywords', project.keywords, { wide: true, placeholder: '输入用于匹配资料的关键词' }),
    field('本次创作要求', 'brief', project.brief, { type: 'textarea', wide: true, placeholder: '填写本次写作的目标、视角和范围' })] : []),
  ]
  const remove = settings && chapter ? '<button class="btn plain remove" type="button" data-action="delete-chapter">归档章节</button>' : ''
  showDialog(chapter ? '章节与场景设置' : '书籍设置', `<div class="form-grid">${fields.join('')}</div>`, remove + closeButton + saveButton, data => {
    const next = Object.fromEntries([...data.entries()].map(([key, value]) => [key, value.trim()]))
    if (!next.title) return showFormError('请输入小说名称。')
    if (chapter && !next.chapterName) return showFormError('请输入章节名称。')
    if (chapter) chapter.title = next.chapterName
    delete next.chapterName
    state.project = { ...state.project, ...next }
    reconcilePlotLinks(state)
    dialog.close()
    save('创作场景已保存。')
  })
  dialog.querySelector('[name="volume"]')?.addEventListener('change', event => {
    const control = dialog.querySelector('[name="event"]')
    control.innerHTML = options(events(event.target.value), control.value)
  })
}

function showFormError(message) {
  let node = dialog.querySelector('.form-error')
  if (!node) {
    node = document.createElement('p')
    node.className = 'form-error'
    node.setAttribute('role', 'alert')
    dialog.querySelector('.dialog-body').append(node)
  }
  node.textContent = message
  node.scrollIntoView({ block: 'nearest' })
}

async function editOriginal(book,item,digest) {
  if(!book) return
  const linked=book.records.world.find(row=>row.sourceId===item.id)
  if(linked) return editRecord('world',linked.id,book)
  let body=item.body,offset=item.nextOffset
  while(offset!=null) {
    const page=await worldSourcePage(book.id,item.id,offset)
    if(page.sourceDigest!==digest) throw Error('读取期间原件已更新，请重新打开。')
    body+=page.body
    offset=page.nextOffset
  }
  editRecord('world',null,book,{...newRecord('world'),title:item.title,body,rule:'source',sourceId:item.id,sourceDigest:digest,sourceBookId:item.sourceBookId || book.id,sourceBodyDigest:await textDigest(body)})
}
function editRecord(key, id, book = state, initial) {
  const existing = book.records[key].find(item => item.id === id)
  const record = existing || initial || newRecord(key)
  const filter = book === state && page !== 'center' ? filters[key] : ''
  if (!existing && !initial) {
    if (key === 'characters' && Object.hasOwn(characterGroups, filter)) record.scope = filter
    if (key === 'plots' && Object.hasOwn(plotKinds, filter)) record.kind = filter
    if (key === 'world' && filter!=='source' && Object.hasOwn(worldRules, filter)) record.rule = filter
  }
  const isEvent = record.kind === 'event'
  const hasRule = needsPattern(record.rule)
  const typeFields = {
    skills: [field('分类', 'category', record.category, { placeholder: '填写写作方法的分类' }),
      field('适用阶段','workflowStage',record.workflowStage || '',{type:'select',choices:{'':'根据名称和分类自动识别',audit:'资料审核',draft:'正文写作',review:'成稿复检',outline:'剧情构思'}})],
    characters: [
      field('身份或定位', 'role', record.role, { placeholder: '填写人物身份或职责' }),
      field('角色分组', 'scope', record.scope, { type: 'select', choices: characterGroups, hint: '所有分组都保存在总角色库。' }),
      field('人物关系', 'relationships', record.relationships, { placeholder: '填写与其他人物的关系' }),
      field('语言特点', 'voice', record.voice, { type: 'textarea', wide: true, rows: 2 }),
    ],
    plots: [
      field('剧情层级', 'kind', record.kind, { type: 'select', choices: plotKinds }),
      field('所属分卷', 'parent', record.parent || (!existing ? book.project.volume : ''), { type: 'select', choices: plotChoices('volume', '不归入分卷', item => item.id !== record.id, book), hidden: !isEvent, wide: true }),
    ],
    world: [
      field('世界书分类', 'category', record.category, {suggestions:[...new Set([...categories,...book.records.world.map(row=>row.category)])],placeholder:'选择或输入分类'}),
      field('别名','aliases',record.aliases || '',{placeholder:'用顿号分隔'}),
      field('标签','tags',record.tags || '',{placeholder:'填写条目的检索标签'}),
      field('加载规则', 'rule', record.rule, { type: 'select', choices: record.sourceId?worldRules:Object.fromEntries(Object.entries(worldRules).filter(([key])=>key!=='source')) }),
      field('优先级', 'priority', record.priority, { type: 'number', min: 0, max: 999, required: true }),
      field('匹配词', 'pattern', record.pattern, { placeholder: '填写匹配词或别名', wide: true, hidden: !hasRule, hint: '用逗号、顿号或换行分隔，任一项匹配即可加载。' }),
    ],
  }
  const bodyLabels = { skills: '写作指令', characters: '角色卡内容', plots: '剧情内容', world: '世界设定' }
  const titleLabels = { skills: 'Skill 名称', characters: '角色姓名', plots: '剧情标题', world: '条目名称' }
  const placeholders = { skills: '写下希望 AI 遵循的规则', characters: '记录身份背景、性格、动机和当前状态', plots: '记录主线、章节走向或事件转折', world: '记录地区风俗、文化、战力边界等规则' }
  const fields = [field(titleLabels[key], 'title', record.title, { required: true }), ...typeFields[key], field(bodyLabels[key], 'body', record.body, { type: 'textarea', rows: 5, wide: true, required: true, placeholder: placeholders[key] })]
  const remove = existing ? `<button class="btn plain remove" type="button" data-action="delete" data-key="${key}" data-book="${html(book.id)}" data-id="${html(id)}">归档</button>` : ''
  showDialog(`${existing ? '编辑' : '新增'}${modules[key].singular}`, `<p class="dialog-book">${html(book.project.title)}${existing && dynamicModules.includes(key) ? ' · 基础资料' : ''}</p><div class="form-grid">${fields.join('')}</div>`, remove + closeButton + saveButton, data => {
    const next = { ...record, ...Object.fromEntries([...data.entries()].map(([fieldName, value]) => [fieldName, value.trim()])) }
    if (key === 'skills' && !next.workflowStage) delete next.workflowStage
    if(record.sourceId && data.get('body')?.replace(/\r\n/g,'\n')===record.body.replace(/\r\n/g,'\n')) next.body=record.body
    if (!next.title || !next.body) return showFormError('请填写名称和内容。')
    if (key === 'world') {
      next.category=next.category || '其他'
      for(const key of ['aliases','tags']) if(!next[key]) delete next[key]
      next.priority = Number(next.priority)
      if (needsPattern(next.rule) && !next.pattern.split(/[,，、;；\n]+/).some(item => item.trim())) return showFormError('请填写至少一个匹配词。')
    }
    if (existing) book.records[key] = book.records[key].map(item => item.id === id ? next : item)
    else book.records[key].push(next)
    if (key === 'plots') { reconcilePlotLinks(book); syncChapterLinks(book) }
    dialog.close()
    if (!existing) { filters[key] = 'all'; search = '' }
    save('条目已保存。')
  })
  const watch = (controller, target, matches) => {
    dialog.querySelector(`[name="${controller}"]`)?.addEventListener('change', event => {
      const row = dialog.querySelector(`[data-field="${target}"]`)
      row.hidden = !matches(event.target.value)
      row.style.display = row.hidden ? 'none' : ''
    })
  }
  if (key === 'plots') watch('kind', 'parent', value => value === 'event')
  if (key === 'world') watch('rule', 'pattern', needsPattern)
  if(existing)attachNarrativeBacklinks(book,key,id)
}

function attachNarrativeBacklinks(book,type,id,chapterId){
  const ref={type,id,chapterId},nodes=storyBacklinks(book,ref),canvas=canvasSourceLinks(book,ref)
  const body=dialog.querySelector('.dialog-body')
  const pinned=!chapterId && type==='world' && book.records.world.find(r=>r.id===id)?.worldReference
  if(pinned){
    const open=document.createElement('button')
    open.type='button';open.className='btn plain small';open.textContent='查看所引世界版本'
    open.onclick=()=>void openPinnedWorldEntry(book.id,id)
    body.append(open)
  }
  if(!nodes.length&&!canvas.length)return
  const section=document.createElement('details')
  let changed=false
  section.innerHTML='<summary>关联的叙事记录与画布 · '+(nodes.length+canvas.length)+'</summary>'
  body.append(section)
  dialog.querySelector('form').addEventListener('input',()=>{changed=true})
  const add=(label,go)=>{
    const link=document.createElement('button')
    link.type='button';link.className='btn plain small';link.textContent=label
    link.addEventListener('click',()=>{
      if(changed&&!confirm('放弃本次未保存的编辑并跳转？'))return
      dialog.close()
      go()
    })
    section.append(link)
  }
  for(const n of nodes)add(n.title,()=>{
    if(book!==state||!['writing','canvas'].includes(page))switchBook(book.id,'writing')
    openNarrativeNode(book.id,n.id)
  })
  for(const item of canvas)add(item.label+' · '+item.role,()=>deskBindings(book).focus(item.id))
}

function showStages(book, key, id) {
  const record = book.records[key].find(item => item.id === id)
  if (!record) return
  const order = timeline(book)
  const stages = recordStages(book, key, id)
  const attrs = `data-book="${html(book.id)}" data-key="${key}" data-id="${html(id)}"`
  const list = stages.map(stage => {
    const chapter = order.find(item => item.id === stage.chapterId)
    return `<div class="stage-entry"><div><strong>${html(chapter.title)}</strong><p>${html(stage.body)}</p></div><button class="btn plain small" type="button" data-action="edit-stage" ${attrs} data-stage="${html(stage.chapterId)}">编辑</button><button class="btn plain small" type="button" data-action="locate-source" ${attrs} data-stage="${html(stage.chapterId)}">阶段画布关联</button></div>`
  }).join('')
  const add = order.length > stages.length ? `<button class="btn primary" type="button" data-action="edit-stage" ${attrs}>${icon('plus')}新增阶段状态</button>` : ''
  const message = order.length ? '未设置阶段时使用基础资料。每个阶段会延续到下一次变更。' : '先为这本书创建章节，再为资料指定生效章节。'
  showDialog(`${record.title} · 阶段状态`, `<p class="dialog-book">${html(book.project.title)}</p><p class="stage-help">${message}</p><div class="stage-list">${list}</div>`, add + '<button class="btn outline" type="button" data-action="close">完成</button>')
}

function editStage(book, key, id, existingChapterId) {
  const record = book.records[key].find(item => item.id === id)
  if (!record) return
  const order = timeline(book)
  const occupied = new Set(recordStages(book, key, id).map(stage => stage.chapterId))
  const candidates = order.filter(chapter => existingChapterId ? chapter.id === existingChapterId : !occupied.has(chapter.id))
  const first = candidates.find(chapter => chapter.id === book.activeChapter) || candidates[0]
  if (!first) return
  const attrs = `data-book="${html(book.id)}" data-key="${key}" data-id="${html(id)}"`
  const remove = existingChapterId ? `<button class="btn plain remove" type="button" data-action="delete-stage" ${attrs} data-stage="${html(existingChapterId)}">归档此阶段</button>` : ''
  const back = `<button class="btn outline" type="button" data-action="stages" ${attrs}>返回阶段列表</button>`
  showDialog(`${existingChapterId ? '编辑' : '新增'}阶段状态`, `<p class="dialog-book">${html(book.project.title)} · ${html(record.title)}</p>${field('从该章节开始生效', 'chapterId', first.id, { type: 'select', choices: Object.fromEntries(candidates.map(chapter => [chapter.id, chapter.title])) })}<div id="stage-fields" class="form-grid stage-fields"></div>`, back + saveButton + remove, data => {
    const values = Object.fromEntries([...data.entries()].map(([key, value]) => [key, value.trim()]))
    if (!values.body) return showFormError('请填写这个阶段的资料正文。')
    if (key === 'world' && needsPattern(values.rule) && !values.pattern.split(/[,，、;；\n]+/).some(item => item.trim())) return showFormError('请填写至少一个匹配词。')
    if (!putStage(book, key, record, values.chapterId, values)) return showFormError('请选择一个有效章节。')
    save('阶段状态已保存。')
    showStages(book, key, id)
  })
  const selector = dialog.querySelector('[name="chapterId"]')
  const fields = dialog.querySelector('#stage-fields')
  function populate() {
    const source = effectiveRecord(book, key, record, order.find(chapter => chapter.id === selector.value), order)
    fields.innerHTML = (key === 'characters' ? [
      field('阶段身份', 'role', source.role), field('角色分组', 'scope', source.scope, { type: 'select', choices: characterGroups }),
      field('人物关系', 'relationships', source.relationships, { wide: true }), field('语言特点', 'voice', source.voice, { wide: true }),
    ] : [field('加载规则', 'rule', source.rule, { type: 'select', choices: record.sourceId?worldRules:Object.fromEntries(Object.entries(worldRules).filter(([key])=>key!=='source')) }), field('匹配词', 'pattern', source.pattern, { hidden: !needsPattern(source.rule) })])
      .concat(field(key === 'characters' ? '这一阶段的角色卡' : '这一阶段的世界设定', 'body', source.body, { type: 'textarea', rows: 5, wide: true, required: true })).join('')
    fields.querySelector('[name="rule"]')?.addEventListener('change', event => { fields.querySelector('[data-field="pattern"]').hidden = !needsPattern(event.target.value) })
  }
  populate()
  selector.addEventListener('change', populate)
  if(existingChapterId)attachNarrativeBacklinks(book,key,id,existingChapterId)
}

function confirmAction(title, message, label, action) {
  showDialog(title, `<p>${html(message)}</p>`, `${closeButton}<button type="submit" class="btn danger">${html(label)}</button>`, () => {
    dialog.close()
    action()
  })
  dialog.querySelector('[data-action="close"].outline')?.focus()
}

function download(content, extension, mediaType, name = state?.project.title || '白龙书屋') {
  const filename = name.replace(/[\\/?%*:|"<>]/g, '-')
  const link = document.createElement('a')
  link.download = `${filename}.${extension}`
  const url = URL.createObjectURL(new Blob([content], { type: mediaType }))
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function hasChapterOutline(book,chapter) {
  return book.canvasTextLinks?.exports?.some(link=>link.type==='chapters' && link.recordId===chapter?.id)
}

async function previewContext(book,chapter,approval,workflow,previousSelection) {
  try {
    if (!chapter) { showToast('请先选择写作章节。'); return }
    const previousDialog=dialog.open ? dialog.querySelector('#dialog-form') : null
    if(!previousDialog && !approval) await librarySync.flush()
    workflow ??= workflowArguments(sceneForm(book,chapter))
    const result=await writingSources(book,chapter,chapter.instruction,approval,undefined,workflow)
    if(book !== state || chapter !== activeChapter(state) || (previousDialog && (!previousDialog.isConnected || !dialog.open)))return
    if(result.phase==='review')return openWorldReview({book,chapter,workflow,previousSelection,packet:result.scenePacket},result.worldReview,confirmed=>previewContext(book,chapter,confirmed,workflow),'编译并预览',(sourceRequests,selected)=>previewContext(book,chapter,undefined,{...workflow,sourceRequests},selected))
    if(result.phase==='conflict')return openSceneConflicts(result.scenePacket,workflow,next=>previewContext(book,chapter,approval,next))
    if(result.phase!=='ready')throw Error('取材尚未就绪，请重新检查。')
    displayedContext=result.context
    showDialog('AI 创作上下文', `${sourceManifest(result.scenePacket)}${resolvedNotices(result.scenePacket)}${result.outlineNotice?`<p class="review-chronology">${html(result.outlineNotice)}</p>`:''}<div class="dialog-preview">${previewText(displayedContext)}</div>`, `<button type="button" class="btn outline" data-action="download-context">${icon('download')}下载 Markdown</button><button type="button" class="btn primary" data-action="copy">${icon('copy')}复制上下文</button>`)
  } catch (error) {showToast(error.message)}
}

async function copyText(button) {
  const text = displayedContext
  try {
    if (!navigator.clipboard) throw new Error('Clipboard unavailable')
    await navigator.clipboard.writeText(text)
  } catch {
    const field = document.createElement('textarea')
    field.value = text
    field.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    const container = dialog.open ? dialog : document.body
    container.append(field)
    field.select()
    let copied = false
    try { copied = document.execCommand('copy') } catch { /* offer selectable text */ }
    field.remove()
    button.focus({ preventScroll: true })
    if (!copied) {
      showDialog('复制 AI 创作上下文', `<label class="field">选中文本后复制<textarea rows="12" readonly>${html(text)}</textarea></label>`, closeButton)
      dialog.querySelector('textarea').select()
      return
    }
  }
  button.innerHTML = `${icon('check')}已复制`
  showToast('上下文已复制，可以粘贴到 AI 对话。')
  setTimeout(() => { if (button.isConnected) button.innerHTML = `${icon('copy')}复制上下文` }, 2300)
}

function switchBook(id, nextPage = 'writing') {
  rememberNavigation()
  pendingRecordAddress=recordAddress=null
  pendingRoute = false
  const next = workspace.books.find(book => book.id === id)
  if (!next) return
  if (state?.id !== id) filters = {}
  state = next
  workspace.activeBook = id
  page = nextPage
  writeSession = undefined
  writingPanel = defaultPanel()
  mobileOpen = false
  search = ''
  updateRoute(true)
  save()
  if (!dialog.open) document.querySelector('#main').focus()
  window.scrollTo(0, 0)
}

function createBook() {
  showDialog('新建书籍', `<div class="form-grid">${field('书籍名称', 'title', '', { required: true })}${field('题材或类型', 'genre', '')}</div>`, closeButton + '<button class="btn primary" type="submit">创建书籍</button>', data => {
    const title = data.get('title').trim()
    if (!title) return showFormError('请输入书籍名称。')
    const book = makeBook(title, data.get('genre').trim())
    workspace.books.push(book)
    dialog.close()
    switchBook(book.id)
    showToast('书籍已创建。')
  })
}

function createChapter() {
  showDialog('新增章节', `<div class="form-grid">${field('章节名称', 'title', `第 ${state.chapters.length + 1} 章`, { required: true })}${field('所属分卷', 'volume', state.project.volume, { type: 'select', choices: plotChoices('volume', '未分卷') })}</div>`, closeButton + '<button class="btn primary" type="submit">创建章节</button>', data => {
    const title = data.get('title').trim()
    if (!title) return showFormError('请输入章节名称。')
    const chapter = makeChapter(title, data.get('volume'), { scene: { scene: title } })
    state.chapters.push(chapter)
    dialog.close()
    openChapter(chapter.id)
  })
}

function openChapter(id) {
  rememberNavigation()
  passageAddress=null
  const keepPanel = page === 'writing'
  selectChapter(state, id)
  page = 'writing'
  mobileOpen = false
  if (!keepPanel) writingPanel = defaultPanel()
  writeSession = writingPanel === 'ai' ? { book: state, chapter: activeChapter(state), selection: null } : undefined
  updateRoute(true)
  save()
  window.scrollTo(0, 0)
  document.querySelector('#main').focus()
}

function currentSelection() {
  return manuscriptSelection(document.querySelector('#manuscript'),activeChapter(state)?.manuscript)
}

function writeTaskPrompt(book, chapter, instruction, mode, target, result, passage) {
  const task = {
    new:'按作者确认的取材和章纲起草本章。让人物在行动中体现目的与所知。',
    continue:'从已有情节续写，承接人物状态和叙述视角。',
    scene:'按本场目标起草场景，沿用本章的叙述视角与人物知情边界。',
    polish: '润色指定正文，保留人物、事件、叙事视角和基本走向。',
    revise:'按作者要求修改指定正文，保留选段以外的情节。',
  }
  return [
    `# 章节协作 · ${book.project.title} · ${chapter.title}`,
    `任务：${task[mode]} 只提交待审正文，不附说明。`,
    !result.scenePacket && instruction && `## 作者要求\n${instruction}`,
    result.context,
    result.canvas?.loaded?.some(item => item.nextTextOffset != null) && [
      '## 继续读取已确认的画布资料', result.canvas.continueReading,
      JSON.stringify(result.canvas.loaded.filter(item => item.nextTextOffset != null).map(({id, nextTextOffset, sourceModule}) => ({ id, nextTextOffset, sourceModule }))),
    ].join('\n'),
    result.worldbook?.loaded.some(item => !item.complete) && [
      '## 写作前自动补读',
      '请调用 read_writing_task_source，用当前 taskId、entryId 和 offset 按范围补读缺少的原文，再继续写作。每次只读指定范围，不要扩大本次选用的地区。',
      ...result.worldbook.loaded.filter(item => !item.complete).map(item => `${item.id} · ${item.remainingRanges.map(range => `offset ${range.start}，长度 ${range.end - range.start}`).join('；')}`),
    ].join('\n'),
    target && !target.wholeChapter && passage.text!==target.source ? `## 待处理选段位置\n从本章字符 ${target.start} 到 ${target.end}（末端不含）。` : '',
    passage.text ? `## ${passage.label}\n${passage.text}` : '',
  ].filter(Boolean).join('\n\n')
}

function collaborationPanel(chapter) {
  const selection = writingTarget(chapter)
  const discussion=sceneForm(state,chapter).taskType==='outline'
  const pending=hasReview(chapter)
  return `<header class="panel-head collaboration-heading"><div><h2>AI 协作</h2></div></header>
    <div class="collaboration" data-has-review="${pending}">
      ${sceneFormFields(state,chapter,selection,field)}
      ${writeSession?.canvasSelection?.length ? `<p class="selection-note">画布选区 · ${writeSession.canvasSelection.length} 项，发起时可核对。</p>` : ''}
      ${field('补充要求', 'instruction', chapter.instruction, { type: 'textarea', rows: 2, placeholder: '说明需要保留和调整的部分' })}
      ${authorProfilePanel()}
      <div class="connection-box">
        <div class="left-actions"><button class="btn primary" type="button" data-action="publish-task" ${sending || !discussion && (chapter.taskId || chapter.suggestion || chapter.detachedReview) ? 'disabled' : ''}>${icon('spark')}${discussion?'整理构思资料':'检查本场取材'}</button><button class="btn plain" type="button" data-action="cancel-task" ${chapter.taskId || chapter.suggestion || chapter.detachedReview ? '' : 'hidden'}>${chapter.reviewVersion >= 0 || chapter.suggestion || chapter.detachedReview ? '放弃建议' : '撤回'}</button></div>
        <p id="collab-status" role="status">${chapter.suggestion || chapter.detachedReview ? '建议已收到。' : chapter.taskId ? '任务已发出，等待助手处理。' : ''}${chapter.queuedReviews?.length?' 另有 '+chapter.queuedReviews.length+' 份待审稿。':''}</p>
        <p data-review-length role="status" ${chapter.lengthCheck?.message?'':'hidden'}>${html(chapter.lengthCheck?.message)}</p>
        <p>可以在本页演示回稿，也可以从已连接的 AI 对话直接送稿。来稿由你确认采纳。</p>
        <button type="button" class="btn outline small" data-action="task-execution" ${chapter.taskId?'':'hidden'}>查看任务与执行记录</button>
        <div class="left-actions"><button type="button" class="btn plain small" data-action="connection-help">${icon('open')}AI 接入说明</button>
        <button type="button" class="btn plain small" data-action="last-scene-receipt">上次取材记录</button></div>
        <details><summary>会发送哪些内容</summary><p>确认页会列出本次场景资料和原稿范围。未回传的任务 24 小时后过期，已回传的建议保存到采纳或放弃。</p></details>
      </div>
      <section class="review-workspace" data-review-workspace aria-label="改稿审阅" tabindex="-1">
      <div class="review-passage-heading"><h3>改稿审阅</h3><button type="button" class="btn outline small" data-action="review-passage" ${chapter.target?.source&&!chapter.target.wholeChapter?'':'hidden'}>定位原句</button></div>
      <button class="btn outline small" data-action="reload-task-review" type="button" ${chapter.reviewConflict ? '' : 'hidden'}>待审稿存在冲突，重新载入云端稿</button>
      <p data-review-location role="status" hidden></p>
      <details class="original-draft" ${selection?'open':''}><summary>${selection?'对照原选段':'对照原文'}</summary><p id="original-text">${html(selection?.source || chapter.manuscript || '暂无正文')}</p></details>
      ${field('待审建议', 'suggestion', chapter.suggestion, { type: 'textarea', rows: 6, placeholder: '建议会自动显示在这里，可先修改再应用。' })}
      <div class="left-actions review-actions"><button type="button" class="btn plain small" data-action="review-manuscript" data-key="manuscript" ${chapter.manuscript.trim()?'':'disabled'}>复检章节正文</button><button type="button" class="btn plain small" data-action="review-manuscript" data-key="suggestion" ${chapter.suggestion.trim()?'':'disabled'}>复检待审稿</button></div>
      <div class="left-actions"><button class="btn outline" type="button" data-action="apply-suggestion" data-key="append" ${chapter.suggestion.trim() && (!chapter.taskId || chapter.reviewVersion >= 0) ? '' : 'disabled'}>追加到章末</button><button class="btn outline" type="button" data-action="apply-suggestion" data-key="replace" ${chapter.suggestion.trim() && (!chapter.taskId || chapter.reviewVersion >= 0) && (chapter.target || !chapter.taskId && selection) ? '' : 'disabled'}>${chapter.target?.wholeChapter ? '替换本章' : '替换原选段'}</button></div>
      </section>
    </div>`
}

function writeWithSelection(ids) {
  const book = state
  const selection = [...new Set(ids || [])]
  if (selection.length > 40) return showToast('每次写作最多可以带入 40 项，请缩小选区。')
  const newChapter=()=>openDesk(book,deskBindings(book),'to-entry',{type:'chapters',ids:selection})
  if (!book.chapters.length) return newChapter()
  showDialog('带入章节写作', field('目标章节', 'chapter', book.activeChapter, { type:'select', choices:Object.fromEntries([['','从选卡新建章节'],...timeline(book).map(item => [item.id,item.title])]) }), closeButton + '<button type="submit" class="btn primary">继续</button>', form => {
    if (!form.get('chapter')) return newChapter()
    rememberNavigation()
    dialog.close()
    selectChapter(book, form.get('chapter'))
    page = 'writing'
    writingPanel = 'ai'
    writeSession = { book, chapter:activeChapter(book), selection:null, canvasSelection:selection }
    passageAddress=null
    updateRoute(true)
    save()
  })
}

function locateSource(book, type, sourceId, title, interior=false,chapterId) {
  if(!book)return
  const canvas = book.canvas
  const source={type,id:sourceId,...(chapterId?{chapterId}:{})}
  const linked=interior?(canvas?.nodes||[]).filter(n=>equalSource(n.source,source)).map(n=>({id:n.id,label:n.title,role:'资料引用'})):canvasSourceLinks(book,source)
  if(!interior)for(const n of storyBacklinks(book,source)){
    if(!linked.some(item=>item.id===n.id))linked.push({id:n.id,label:n.title,role:'叙事依据'})
  }
  function jump(id){
    if(dialog.open)dialog.close()
    switchBook(book.id,'canvas')
    if(interior)enterCanvasCard(book.id,id)
    else focusCanvasItem(book.id,id)
  }
  function create(){
    const slot=canvas?.nodes.filter(n=>!n.parentId&&!n.spaceId).length||0
    const id=applyCanvas(book,[{op:'upsert_node',source,x:32+(slot%3)*310,y:32+Math.floor(slot/3)*245,
      ...(type==='world_sources'?{title,kind:'世界书原件',lane:'world'}:{})}]).ids[0]
    jump(id)
  }
  if(linked.length===1)return jump(linked[0].id)
  if(!linked.length&&interior)return create()
  const buttons=linked.map((row,i)=>'<button class="btn outline small" type="button" data-linked-canvas="'+i+'">'+html([row.label,row.role,row.path].filter(Boolean).join(' · '))+'</button>').join('')
  showDialog('画布关联',buttons||'<p>这份资料尚未关联画布。</p>',closeButton+(linked.length?'':'<button type="submit" class="btn primary">引用到画布</button>'),create)
  dialog.querySelectorAll('[data-linked-canvas]').forEach(b=>b.onclick=()=>jump(linked[Number(b.dataset.linkedCanvas)].id))
}

async function openCanvasSource(ref,book=state) {
  if(!book)return
  let ranged = Number.isInteger(ref.start) && Number.isInteger(ref.end) && ref.start >= 0 && ref.end > ref.start
  const selectRange = async (name,target) => {
    const input=target||dialog.querySelector(`textarea[name="${name}"],input[name="${name}"]`)
    if (!input || !ranged) return
    let start=ref.start, end=ref.end
    const displayed=input.value,value=target?.id==='manuscript'?activeChapter(book).manuscript:displayed
    if(displayed!==editorText(value))return
    if(ref.fragmentHash){
      const found=await locateCanvasFragment(value,ref)
      if(!input.isConnected||input.value!==displayed)return
      if(!found)return showToast('原文片段已改写或存在重复，请在来源中核对。')
      ;({start,end}=found)
    }else if(ref.quote && (value.slice(start,end)!==ref.quote || ref.version && await textDigest(value)!==ref.version)) {
      start=value.indexOf(ref.quote)
      if(start<0 || value.indexOf(ref.quote,start+1)>=0) {
        showToast('原文已更新，当前版本无法唯一定位此引文。')
        return
      }
      end=start+ref.quote.length
    }
    if(!input.isConnected||input.value!==displayed)return
    input.focus()
    input.setSelectionRange(editorOffset(value,start),editorOffset(value,end))
  }
  if (ref.type === 'chapters') {
    if (!book.chapters.some(c=>c.id===ref.id)) return showToast('这个来源章节已归档。')
    if(state!==book)switchBook(book.id,'writing')
    openChapter(ref.id)
    if (ref.field==='manuscript'){await selectRange('',app.querySelector('#manuscript'))}
    else if (ranged||ref.field==='brief'||ref.field==='scene.brief') { editScene(true);await selectRange('brief') }
    return
  }
  if (ref.type !== 'world_sources') {
    if (!book.records[ref.type]?.some(r=>r.id===ref.id)) return showToast('这个资料条目已归档。')
    if (ref.chapterId && dynamicModules.includes(ref.type)) {
      if (!recordStages(book,ref.type,ref.id).some(stage => stage.chapterId === ref.chapterId)) return showToast('引用的阶段已归档。')
      editStage(book,ref.type,ref.id,ref.chapterId)
    } else editRecord(ref.type,ref.id,book)
    await selectRange(['role','voice','relationships'].includes(ref.field)?ref.field:'body')
    return
  }
  const previous=[]
  const originPage=page,originBook=state
  if(ref.fragmentHash){
    try{
      const full=await worldSourceText(book,ref.id)
      if(originPage!==page||originBook!==state)return
      const found=await locateCanvasFragment(full,ref)
      if(!found){ranged=false;showToast('原件片段已改写或存在重复，已打开原件供核对。')}
      else ref={...ref,...found}
    }catch(error){return showToast(error.message)}
  }
  async function read(offset) {
    const item=await worldSourcePage(book.id,ref.id,offset,ref.revisionOf)
    if(originPage!==page||originBook!==state)return
    const start=item.offset,end=ranged ? Math.min(item.readUntil,ref.end) : item.readUntil
    const body=html(item.body.slice(0,Math.max(0,end-start)))
    const next=item.nextOffset!=null && (!ranged || end<ref.end)
    if(ranged && ref.quote && item.body.slice(0,end-start)!==ref.quote.slice(start-ref.start,end-ref.start)) {
      ranged=false;showToast('原件已更新，已打开全文供核对。');return read(0)
    }
    showDialog(item.title,`<p>${html(item.source?.file||'世界书原件')} · ${ranged ? '引用范围' : '字符'} ${start+1}–${end} / ${item.length}</p><div class="dialog-preview"><p class="original-passage">${ranged ? `<mark>${body}</mark>` : body}</p></div>`,
      `${previous.length ? '<button class="btn outline" type="button" data-source-prev>上一段</button>':''}${next?'<button class="btn outline" type="button" data-source-next>下一段</button>':''}${!ref.revisionOf?'<button class="btn outline" type="button" data-edit-source>编辑本书修订</button>':''}<button class="btn primary" type="button" data-action="close">关闭</button>`)
    const edit=dialog.querySelector('[data-edit-source]')
    if(edit)edit.onclick=async()=>{edit.disabled=true;try{const original=await worldSourcePage(book.id,ref.id,0);await editOriginal(book,original,original.sourceDigest)}catch(e){showToast(e.message)}finally{edit.disabled=false}}
    const move = offset => read(offset).catch(e=>showToast(e.message))
    dialog.querySelector('[data-source-prev]')?.addEventListener('click',()=>move(previous.pop()??0))
    dialog.querySelector('[data-source-next]')?.addEventListener('click',()=>{previous.push(start);move(end)})
    attachNarrativeBacklinks(book,'world_sources',ref.id)
  }
  try {await read(ranged ? ref.start : 0)} catch (e) {showToast(e.message)}
}

function setWritingPanel(key) {
  const chapter = activeChapter(state)
  if (!chapter) return
  writingPanel = writingPanel === key ? '' : key
  writeSession = writingPanel === 'ai' ? { book: state, chapter, selection: currentSelection() } : undefined
  render()
  if(!writingPanel)app.querySelector(`[data-action="writing-panel"][data-key="${key}"]`)?.focus({preventScroll:true})
  if (writingPanel === 'ai') {
    if(hasReview(chapter)) app.querySelector('[data-review-workspace]')?.focus({preventScroll:true})
    void syncTask()
  }
}

async function locateReviewPassage() {
  const book=state, chapter=writeSession?.chapter, target=chapter?.target
  if(!target?.source || target.wholeChapter || !book) return
  const body=chapter.manuscript
  const matches=await isSameTarget(body,target,target.source)
  if(state!==book || writeSession?.chapter!==chapter || chapter.target!==target || chapter.manuscript!==body) return
  if(annotatedChapter===chapter.id){annotatedChapter=null;render()}
  const note=app.querySelector('[data-review-location]')
  if(!note) return
  note.hidden=false
  if(!matches){
    note.textContent='当前正文与任务原选段不符，请核对下方保存的原文。'
    app.querySelector('.original-draft').open=true
    return
  }
  revealPassage(app.querySelector('#manuscript'),editorOffset(body,target.start),editorOffset(body,target.end),{review:true})
  note.textContent='已在正文标出本次改写的原句。'
  updatePassageTools()
}

const collaborationPath = '/api/collaboration'
const taskPath = id => `${collaborationPath}?id=${encodeURIComponent(id)}`
let syncing = false
let sending = false

async function collaborationRequest(path, options) {
  const response = await fetch(path, options)
  let data
  try { data = await response.json() } catch { throw Error('协作服务暂时不可用，请检查连接或登录状态。') }
  if (!response.ok) throw Error(data.message || '协作服务暂时不可用。')
  return data
}

const taskTarget = async target => target ? {start:target.start,end:target.end,wholeChapter:target.wholeChapter,digest:await textDigest(target.source),...(target.boundary?{boundary:target.boundary}:{})} : null
const patchTask = (id,data) => collaborationRequest(taskPath(id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})


function registerBrowserCollaboration() {
  const registry = document.modelContext || navigator.modelContext
  if (typeof registry?.registerTool !== 'function') return
  const controller = new AbortController()
  const result = text => ({ content: [{ type: 'text', text }] })
  const definitions = [
    ...[...worldProjectTools,...narrativeTools].map(tool=>({...tool,async execute(args={}) {
      if(tool.name==='edit_story_record')await librarySync.flush()
      const reply=await collaborationRequest('/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tool.name,arguments:args}})})
      if (!reply.result) throw new Error(reply.error?.message || '创作工具暂时无法完成操作。')
      if(tool.name==='edit_story_record'&&reply.result.structuredContent?.changed)librarySync.force()
      return reply.result
    }})),
    ...browserWorldDesignTools,
    ...browserModeTools,
    browserOutlineTool,
    ...browserReviewTools(),
    { ...authoringGuideTool, async execute(args = {}) { return result(JSON.stringify(getAuthoringGuide(args, 'browser'))) } },
    {
      name: 'get_writing_task', title: '读取白龙书屋章节写作任务',
      description: '读取作者已从本页发起的任务与章节资料，完成后用 submit_writing_suggestion 送回待审正文。要核对冻结的取材清单，用 receipt=true 并传 taskId，或传 bookId 和 chapterId 查该章最近的记录。',
      inputSchema: { type: 'object', properties: {taskId:{type:'string'},receipt:{type:'boolean'},bookId:{type:'string'},chapterId:{type:'string'},offset:{type:'integer'},limit:{type:'integer'}}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(args={}) {
        let id = args.taskId
        if(args.receipt) {
          const params=new URLSearchParams(id?{receipt:'1',id}:{receipt:'1',book:args.bookId || '',chapter:args.chapterId || ''})
          return result(JSON.stringify(await collaborationRequest(collaborationPath+'?'+params)))
        }
        if (!id) {
          const {tasks} = await collaborationRequest(collaborationPath)
          const pending = tasks.filter(t=>t.status==='pending')
          if (pending.length!==1) return result(JSON.stringify({tasks:pending,instruction:'选择待处理的任务编号。'}))
          id = pending[0].taskId
        }
        const data = await collaborationRequest(taskPath(id)+'&context=1&offset='+encodeURIComponent(args.offset??0)+'&limit='+encodeURIComponent(args.limit??16000))
        return result(data.active ? JSON.stringify(data.task) : '任务已结束。')
      },
    },
    {
      name:'read_writing_task_source',title:'补读本次任务的世界书',description:'补读 pendingReads 指定的世界书字符范围。',
      inputSchema:{type:'object',properties:{taskId:{type:'string'},entryId:{type:'string'},offset:{type:'integer'},limit:{type:'integer'}},required:['taskId','entryId','offset']},
      async execute(args) {
        const query = new URLSearchParams({entry:args.entryId,offset:args.offset,limit:args.limit??12000})
        return result(JSON.stringify(await collaborationRequest(taskPath(args.taskId)+'&'+query)))
      },
    },
    {
      name: 'submit_writing_suggestion', title: '送回白龙书屋待审正文',
      description: '用任务返回的 taskId 送回可直接应用的小说正文。作者确认后才会修改原稿。只提交正文。',
      inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, writerKey:{type:'string',description:'独立直连时沿用领取任务的 writerKey。'}, suggestion: { type: 'string', minLength: 1, maxLength: 120000 } }, required: ['taskId', 'suggestion'], additionalProperties: false },
      annotations: { destructiveHint: false, idempotentHint: true },
      async execute(args) {
        const id = args?.taskId
        if (!id || typeof args.suggestion !== 'string' || !args.suggestion.trim() || args.suggestion.length > 120000) {
          return { ...result('任务已失效或建议内容不符合要求。'), isError: true }
        }
        await collaborationRequest(taskPath(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ suggestion: args.suggestion,...args.writerKey&&{writerKey:args.writerKey} }) })
        void syncTask()
        return result('建议已送回白龙书屋待审稿区。')
      },
    },
  ]
  try {
    for (const tool of definitions) void Promise.resolve(registry.registerTool(tool, { signal: controller.signal })).catch(() => controller.abort())
  } catch { controller.abort() }
}

function arrangeReview(collaboration,chapter) {
  const pending=hasReview(chapter)
  collaboration.dataset.hasReview=String(pending)
  const review=collaboration.querySelector('[data-review-workspace]')
  const next=pending?collaboration.firstElementChild:null
  if(pending ? next===review : collaboration.lastElementChild===review) return
  if(collaboration.moveBefore)collaboration.moveBefore(review,next)
  else {
    const focused=review.contains(document.activeElement)?document.activeElement:null
    collaboration.insertBefore(review,next)
    focused?.focus({preventScroll:true})
  }
}

function updateCollaboration(chapter, status, fill = false) {
  if (page==='writing' && activeChapter(state)===chapter) {
    const badge=app.querySelector('.chapter-tools [data-key="ai"]')?.lastChild
    if (badge && badge.textContent!==reviewTabLabel(chapter)) badge.textContent=reviewTabLabel(chapter)
  }
  if (writeSession?.chapter !== chapter) return
  const panel = document.querySelector('#writing-panel')
  const statusLine = panel?.querySelector('#collab-status')
  if (!statusLine) return
  statusLine.textContent = status
  const lengthNote=panel.querySelector('[data-review-length]')
  if(lengthNote){lengthNote.hidden=!chapter.lengthCheck?.message;lengthNote.textContent=chapter.lengthCheck?.message || ''}
  panel.querySelector('[data-action="task-execution"]').hidden=!chapter.taskId
  panel.querySelector('[data-action="reload-task-review"]').hidden = !chapter.reviewConflict
  const cancel = panel.querySelector('[data-action="cancel-task"]')
  cancel.hidden = !chapter.taskId && !chapter.suggestion && !chapter.detachedReview
  cancel.textContent = chapter.reviewVersion >= 0 || chapter.suggestion || chapter.detachedReview ? '放弃建议' : '撤回'
  panel.querySelector('[data-action="publish-task"]').disabled = sending || panel.querySelector('[name="taskType"]').value!=='outline' && Boolean(chapter.taskId || chapter.suggestion || chapter.detachedReview)
  const input = panel.querySelector('[name="suggestion"]')
  if (fill) input.value = chapter.suggestion
  arrangeReview(panel.querySelector('.collaboration'),chapter)
  const reviewSuggestion = panel.querySelector('[data-action="review-manuscript"][data-key="suggestion"]')
  if (reviewSuggestion) reviewSuggestion.disabled = !input.value.trim()
  refreshWritingTarget(panel,chapter)
  panel.querySelector('[data-key="append"]').disabled = Boolean(chapter.taskId && !(chapter.reviewVersion >= 0)) || !input.value.trim()
}

function writingTarget(chapter){
  if(chapter.target || chapter.taskId || chapter.detachedReview)return chapter.target
  return writeSession?.selection
}

function refreshWritingTarget(panel,chapter){
  const target=writingTarget(chapter)
  panel.querySelector('[data-action="review-passage"]').hidden=!chapter.target?.source || chapter.target.wholeChapter
  const apply = panel.querySelector('[data-key="replace"]')
  apply.disabled = Boolean(chapter.taskId && !(chapter.reviewVersion >= 0)) || !panel.querySelector('[name="suggestion"]').value.trim() || !target
  apply.textContent = target?.wholeChapter ? '替换本章' : '替换原选段'
  const original=panel.querySelector('#original-text'),body=target?.source||chapter.manuscript||'暂无正文'
  if(original.textContent!==body)original.textContent=body
  panel.querySelector('.original-draft summary').textContent=target?'对照原选段':'对照原文'
  const note=panel.querySelector('[data-writing-selection]')
  note.hidden=!target
  note.textContent=target?`已选中 ${target.source.length.toLocaleString('zh-CN')} 个字符`:''
}

function scopeLabel(item) {
  if (item.scope === 'fragment') return `引用片段 ${item.scopeLength} 字符 · 原条目 ${item.length} 字符`
  return item.scope === 'region' ? `地区小节 ${item.scopeLength} 字符 · 原条目 ${item.length} 字符` : `全文 ${item.length} 字符`
}

function openWorldReview(request, review, onApprove, submitLabel = '编译本场资料', onScope) {
  const entries = review.items
  const labels = { book: '本书设定', archive: '世界书原件', canvas: '叙事画布' }
  const available=new Set(entries.map(item=>item.id))
  const selected = new Set((review.enabled ?? request.previousSelection ?? entries.filter(item=>item.recommended===true || item.requested===true).map(item => item.id)).filter(id=>available.has(id)))
  const sources = Object.fromEntries([...new Set(entries.map(item => item.sourceType))].map(key => [key, labels[key] || '其他资料']))
  const pageSize = 16
  let pageIndex = 0
  const help = review.message || '已勾选本场建议使用的资料。可以调整条目及原件范围，再查看编入了哪些内容。'
  const warnings=review.chronologyWarnings || []
  const chronology=warnings.length?`<aside class="review-chronology"><strong>有 ${warnings.length} 处故事时间需要核对</strong><p>${html(warnings[0].message)}可在画布的「创作工具 → 创作检查」查看关联。</p></aside>`:''
  const auditSkills=request.packet?.auditSkills || []
  showDialog('审核本场候选资料', `<div class="review-intro"><p>${html(help)}</p>${chronology}${review.outlineNotice?`<p class="review-chronology">${html(review.outlineNotice)}</p>`:''}
    ${auditSkills.length?`<details class="sources-skipped"><summary>本次资料审核方法</summary>${auditSkills.map(row=>`<h4>${html(row.title)}</h4><p>${html(row.body)}</p>`).join('')}</details>`:''}</div>
    <div class="review-tools"><label class="search">${icon('search')}<input type="search" data-review-query aria-label="搜索候选资料" placeholder="搜索标题、触发理由或节选"></label>
    <select data-review-source aria-label="资料来源">${options({ '': '全部来源', ...sources }, '')}</select></div>
    <div class="review-selection"><output data-review-count aria-live="polite"></output><button type="button" class="btn plain small" data-review-all>全部选用</button><button type="button" class="btn plain small" data-review-none>全部不选</button></div>
    <div class="world-review-list" data-review-list></div><div class="review-pages"><button type="button" class="btn outline small" data-review-prev>上一页</button><span data-review-page></span><button type="button" class="btn outline small" data-review-next>下一页</button></div>`,
    `${closeButton}<button type="submit" class="btn primary">${html(submitLabel)}</button>`,
    () => onApprove({ key: review.key, enabled: entries.filter(item => selected.has(item.id)).map(item => item.id) }))
  const control = name => dialog.querySelector(`[data-review-${name}]`)
  const list = control('list')
  const query = control('query')
  const source = control('source')
  const updateCount = () => { control('count').textContent = `已选 ${selected.size} / ${entries.length} 项` }
  function draw() {
    const term = query.value.trim().toLocaleLowerCase('zh-CN')
    const rows = entries.filter(item => (!source.value || item.sourceType === source.value) && [item.title,item.reason,item.sample].some(value => String(value || '').toLocaleLowerCase('zh-CN').includes(term)))
    const pages = Math.max(1, Math.ceil(rows.length / pageSize))
    pageIndex = Math.min(pageIndex, pages - 1)
    list.innerHTML = rows.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize).map(item => `<div class="world-review-item">
      <label><input type="checkbox" name="world-entry" value="${html(item.id)}" ${selected.has(item.id) ? 'checked' : ''}><span><strong>${html(item.title)}</strong><small>${html(labels[item.sourceType] || '')} · ${html(item.reason)} · ${html(scopeLabel(item))}</small></span></label>
      ${item.sample || item.id ? `<details><summary>查看来源与范围</summary><small>编号 ${html(item.id)}</small>
        ${item.sectionLabels?.length?`<p>${item.sectionLabels.map(html).join('、')}</p>`:''}
        ${item.ranges?.length?`<p>原文范围 ${item.ranges.map(r=>`${html(r.start)}–${html(r.end)}`).join('、')}</p>`:''}
        ${item.sample?`<p>${item.previewTruncated?'节选 · ':''}${html(item.sample)}</p>`:''}
        ${item.sourceType==='archive' && onScope && (item.scope!=='full' || request.workflow?.sourceRequests?.some(s=>s.source===item.id && s.scope==='full'))?`<button type="button" class="btn plain small" data-review-scope="${item.scope==='full'?'scene':'full'}" data-review-id="${html(item.id)}">${item.scope==='full'?'改用本场片段':'改用整份原件'}</button>`:''}</details>` : ''}</div>`).join('') || '<p class="empty">没有符合条件的资料。</p>'
    control('prev').disabled = pageIndex === 0
    control('next').disabled = pageIndex + 1 >= pages
    control('page').textContent = `第 ${pageIndex + 1} / ${pages} 页 · ${rows.length} 项`
    control('page').parentElement.hidden = pages < 2
    updateCount()
  }
  list.addEventListener('change', event => {
    if (event.target.name !== 'world-entry') return
    if (event.target.checked) selected.add(event.target.value)
    else selected.delete(event.target.value)
    updateCount()
  })
  list.addEventListener('click', event => {
    const button=event.target.closest('[data-review-scope]')
    if(!button || !onScope) return
    const source=button.dataset.reviewId,scope=button.dataset.reviewScope
    const requests=(request.workflow?.sourceRequests || []).filter(item=>item.source!==source)
    if(scope==='full') requests.push({source,scope})
    button.disabled=true
    const updated=new Set(selected)
    updated.add(source)
    onScope(requests,[...updated])
  })
  for (const input of [query, source]) input.oninput = () => { pageIndex = 0; draw() }
  query.onkeydown = event => { if (event.key === 'Enter') event.preventDefault() }
  control('prev').onclick = () => { pageIndex--; draw(); list.scrollIntoView({block:'start'}) }
  control('next').onclick = () => { pageIndex++; draw(); list.scrollIntoView({block:'start'}) }
  control('none').onclick = () => { selected.clear(); draw() }
  control('all').onclick = () => { for (const item of entries) selected.add(item.id); draw() }
  draw()
}

function publishTask() {
  if (sending || !writeSession) return
  const { book, chapter } = writeSession
  const panel = document.querySelector('#writing-panel')
  const mode = panel.querySelector('[name="taskType"]').value
  if(mode!=='outline' && (chapter.taskId || chapter.suggestion || chapter.detachedReview)) return
  const instruction = panel.querySelector('[name="instruction"]').value.trim()
  const form=sceneForm(book,chapter)
  const workflow=workflowArguments({...form,taskType:mode})
  if(workflow.storyYear!==undefined && (!Number.isSafeInteger(workflow.storyYear) || workflow.storyYear<0 || workflow.storyYear>999999)) return updateCollaboration(chapter,'请填写 0 到 999999 之间的整数年份，或留空。')
  if(workflow.requiredSources?.length>60) return updateCollaboration(chapter,'一次最多点名 60 项资料，请缩小范围。')
  const selection=mode==='revise'?currentSelection():null
  if(mode==='revise' && !selection) return updateCollaboration(chapter,'请在正文中选中要修改的一段。')
  if (mode==='polish' && !chapter.manuscript.trim()) return updateCollaboration(chapter, '请先写一段正文，再发起润色。')
  const target=mode==='revise' ? selection : mode==='polish' ? {start:0,end:chapter.manuscript.length,source:chapter.manuscript,wholeChapter:true} : null
  const scope=form.draftScope || 'auto'
  if (target && scope==='none') return updateCollaboration(chapter,'修改与润色需要目标原文，请在本场取材设置中选择带入原稿。')
  const passage=manuscriptPassage(chapter.manuscript,mode,target,scope)
  return runWritingRequest({ book, chapter, instruction, mode, target, workflow, passage,originalManuscript:target?chapter.manuscript:null,canvasSelection:writeSession.canvasSelection })
}

function manuscriptPassage(text,mode,target,scope) {
  if(!text || scope==='none') return {text:'',start:0,label:'不带原稿'}
  if(scope==='full' || target?.wholeChapter) return {text,start:0,label:'本章全文'}
  if(target&&scope==='nearby'){
    let start=Math.max(0,target.start-600),end=Math.min(text.length,target.end+600)
    if(start&&/[\uDC00-\uDFFF]/u.test(text[start]))start--
    if(end<text.length&&/[\uDC00-\uDFFF]/u.test(text[end]))end++
    return {text:text.slice(start,end),start,label:'原选段及前后文（仅改选段）'}
  }
  if(target) return {text:target.source,start:target.start,label:'待处理选段'}
  if(['new','outline'].includes(mode)) return {text:'',start:0,label:'不带原稿'}
  // Keep a complete recent paragraph where possible. An author can explicitly send the whole chapter.
  let start=Math.max(0,text.length-3000)
  if(start>0){
    const paragraph=text.indexOf('\n',start)
    if(paragraph>=start && paragraph<start+800) start=paragraph+1
    if(/[\uDC00-\uDFFF]/u.test(text[start])) start++
  }
  return {text:text.slice(start),start,label:start?'章末承接段':'本章原稿'}
}

function openSceneConflicts(packet,workflow,onConfirm) {
  const unresolved=packet?.conflicts?.filter(row=>!row.resolved) || []
  if(!unresolved.length) throw Error('本轮资料存在未定位的冲突，请重新检查。')
  showDialog('裁决本场设定',`<p>以下来源对同一设定给出了不同说法。请选择本场采用的来源，书内原资料保留原文。</p>${conflictFields(unresolved)}`,closeButton+'<button class="btn primary" type="submit">按所选来源重新编译</button>',form=>{
    const keys=new Set(unresolved.map(row=>row.key))
    const retained=(workflow.resolutions || []).filter(row=>!keys.has(row.key))
    onConfirm({...workflow,resolutions:[...retained,...unresolved.map((row,i)=>({key:row.key,sourceId:String(form.get('decision-'+i))}))]})
  })
}

function confirmScenePacket(request,result,start) {
  const discussion=request.mode==='outline'
  const title=discussion?'剧情构思资料':'确认写作任务'
  const context=`<details class="sources-skipped"><summary>查看完整场景包</summary><div class="dialog-preview">${previewText(result.context)}</div></details>`
  const passage=request.passage
  const source=passage.text ? `${html(passage.label)} · ${passage.text.length.toLocaleString('zh-CN')} 字符` : '本次不带原稿'
  const chosen=request.mode==='revise'?`<details class="original-draft" open><summary>本次修改的原选段</summary><p class="original-passage">${html(request.target.source)}</p></details>`:''
  const body=`<p>${html(request.book.project.title)} · ${html(request.chapter.title)} · ${html(taskTypes[request.mode])}</p>
    ${sourceManifest(result.scenePacket)}${resolvedNotices(result.scenePacket)}${context}<p>${source}</p>${chosen}`
  if(discussion) {
    showDialog(title,body,closeButton+'<button type="submit" class="btn primary">保存构思资料</button>',async()=>{
      const form=dialog.querySelector('#dialog-form'), button=form.querySelector('[type="submit"]')
      if(button.disabled)return
      button.disabled=true
      try {
        const context=[result.context,passage.text && '## '+passage.label+'\n'+passage.text].filter(Boolean).join('\n\n')
        const data=await collaborationRequest('/api/outline-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
          book:request.book.id,chapter:request.chapter.id,context,manifest:result.scenePacket?.manifest || [],revision:result.revision,
        })})
        if(!data.sessionId)throw Error('未收到构思委托回执。')
        if(!dialog.open || !form.isConnected)return
        showDialog('构思资料已保存',`<p>本轮确认过的资料已保存，可由本地工具接口读取。</p><p>构思编号 <code>${html(data.sessionId)}</code></p>`,closeButton.replace('取消','关闭'))
      } catch(error){if(dialog.open && form.isConnected){button.disabled=false;showFormError(error.message)}}
    })
  } else {
    showDialog(title,body+'<p>本地演示会生成固定样稿，回到本章待审。</p>',closeButton+'<button class="btn primary" type="submit">发起写作任务</button>',()=>start(previewChoice))
  }
}

async function showTaskExecution(chapter){
  const id=chapter?.taskId
  if(!id)return
  const done=closeButton.replace('取消','关闭')
  if(chapter.suggestion.trim())return showDialog('章节任务','<p>候选稿已进入本章的待审区。</p>',done)
  try {
    const task=await collaborationRequest(taskPath(id))
    if (writeSession?.chapter!==chapter || chapter.taskId!==id) return
    if (task.source==='third_party_chat') return showDialog('第三方 AI 写作任务',
      '<p>请在领取任务的 AI 对话中继续。对话送出的候选会自动进入本章待审区。</p>',done)
  } catch (error) { return updateCollaboration(chapter,error.message) }
  showDialog('本地模拟写作','<p>执行器会读取本次冻结资料并返回一份固定样稿。你可在待审区检查、修改和采纳。</p>',done+'<button class="btn primary" type="submit">生成演示回稿</button>',async()=>{
    const form=dialog.querySelector('#dialog-form'),button=form.querySelector('[type="submit"]')
    if(button.disabled)return
    button.disabled=true
    try {
      await runPreviewTask(id)
      if(form.isConnected&&dialog.open)dialog.close()
      await syncTask()
    } catch(error) {
      if(form.isConnected)showFormError(error.message)
    } finally {button.disabled=false}
  })
}

async function runWritingRequest(request, approval, frozenResult) {
  const { book, chapter, instruction, mode, target } = request
  if (sending || writeSession?.chapter !== chapter || state !== book) return
  const previousDialog = dialog.open ? dialog.querySelector('#dialog-form') : null
  if (!dialog.open && !approval && !frozenResult) {
    try { await librarySync.flush() } catch (error) { return updateCollaboration(chapter, error.message) }
    if (sending || writeSession?.chapter !== chapter || state !== book) return
  }
  sending = true
  const button = document.querySelector('[data-action="publish-task"]')
  const confirm = (approval || frozenResult) && dialog.querySelector('[type="submit"]')
  if (button) button.disabled = true
  if (confirm) confirm.disabled = true
  updateCollaboration(chapter, approval ? '正在读取已选资料…' : '正在检查本次写作资料…')
  function verifyTarget(){
    if(!target)return
    const selected=mode==='revise'?currentSelection():target
    if(chapter.manuscript!==request.originalManuscript || selected?.start!==target.start || selected?.end!==target.end || selected?.source!==target.source)
      throw Error('正文或选段已变化，请返回正文重新检查本场取材。')
  }
  try {
    verifyTarget()
    if(target?.boundary && !target.boundary.version)target.boundary.version=await textDigest(request.originalManuscript)
    const result = frozenResult || await writingSources(book, chapter, instruction, approval, request.canvasSelection, request.workflow)
    if (writeSession?.chapter !== chapter || state !== book || ((previousDialog || approval || frozenResult) && !dialog.open) || (previousDialog && !previousDialog.isConnected)) return
    verifyTarget()
    if (result.phase === 'review') {
      updateCollaboration(chapter, '等待确认本次写作资料。')
      openWorldReview({...request,packet:result.scenePacket},result.worldReview,next=>runWritingRequest(request,next),'编译本场资料',(sourceRequests,previousSelection)=>runWritingRequest({...request,previousSelection,workflow:{...request.workflow,sourceRequests}}))
      return
    }
    if(result.phase==='conflict'){
      updateCollaboration(chapter,'请先裁决本场设定。')
      openSceneConflicts(result.scenePacket,request.workflow,workflow=>runWritingRequest({...request,workflow},approval))
      return
    }
    if(result.phase!=='ready') throw Error('取材尚未完成，请重新检查。')
    if(!frozenResult) {
      updateCollaboration(chapter,mode==='outline'?'已整理剧情构思资料。':'场景包已编译，等待发起任务。')
        if(writeSession?.chapter!==chapter || state!==book || previousDialog&&!previousDialog.isConnected)return
      verifyTarget()
      const taskId=crypto.randomUUID()
      confirmScenePacket(request,result,execution=>runWritingRequest({...request,taskId,execution},approval,result))
      return
    }
    const {taskId,execution}=request
    const prompt = writeTaskPrompt(book,chapter,instruction,mode,target,result,request.passage)
    const snapshot = await taskTarget(target)
    if (snapshot) snapshot.promptStart = prompt.length-request.passage.text.length+target.start-request.passage.start
    const reads = execution.director?[]:(result.worldbook?.loaded ?? []).flatMap(row => row.remainingRanges.map(({start,end})=>({entryId:row.id,start,end})))
    const packet=result.scenePacket
    const used=execution.director?.sources
    const manifest=used?packet.manifest.filter(r=>used.some(s=>s.id===r.id&&s.type===r.sourceType)):packet?.manifest
    const receipt=packet ? {approvalKey:result.worldReview?.key ?? null,enabled:used?used.filter(s=>s.type==='world_sources').map(s=>s.id):result.worldReview?.enabled || [],
      taskType:packet.taskType,originalLength:used?manifest.reduce((n,r)=>n+r.originalLength,0):packet.originalLength,compiledLength:used?manifest.reduce((n,r)=>n+r.summaryLength,0):packet.compiledLength,manifest,conflicts:packet.conflicts} : undefined
    await setPreviewPreference()
    if(writeSession?.chapter!==chapter || state!==book || previousDialog&&!previousDialog.isConnected || !dialog.open)return
    verifyTarget()
    await collaborationRequest(collaborationPath, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      taskId, bookId:book.id, chapterId:chapter.id, title:`${book.project.title} / ${chapter.title}`, target:snapshot,
      reads, worldDigest:result.worldbook?.digest, prompt,receipt,execution,
    }) })
    if (dialog.open) dialog.close()
    chapter.reviewVersion = -1
    chapter.reviewEdited = false
    chapter.taskId = taskId
    chapter.target = target
    chapter.suggestion = ''
    persist()
    updateCollaboration(chapter,'任务已创建，可以生成本地模拟回稿。',true)
    if(state===book && writeSession?.chapter===chapter && execution.accessRoute==='codex_web')void showTaskExecution(chapter)
  } catch (error) {
    if (dialog.open) showFormError(error.message)
    updateCollaboration(chapter, error.message)
  } finally {
    sending = false
    if (confirm) confirm.disabled = false
    const current = document.querySelector('[data-action="publish-task"]')
    if (current) current.disabled = mode!=='outline' && Boolean(writeSession?.chapter.taskId || writeSession?.chapter.suggestion || writeSession?.chapter.detachedReview)
  }
}

function clearReview(chapter) {
  Object.assign(chapter,{taskId:'',suggestion:'',target:null,lengthCheck:null,reviewVersion:-1,reviewEdited:false,reviewConflict:false})
  const next=chapter.queuedReviews?.shift()
  if(next) Object.assign(chapter,{instruction:'',mode:'continue'},next,{detachedReview:true})
  else delete chapter.detachedReview
  if(!chapter.queuedReviews?.length) delete chapter.queuedReviews
  if(page==='writing' && activeChapter(state)===chapter){
    clearReviewHighlight()
    const note=app.querySelector('[data-review-location]')
    if(note){note.hidden=true;note.textContent=''}
    updatePassageTools()
  }
}

const reviewSaves = new Map()
function scheduleTaskEdit(chapter) {
  const id = chapter.taskId
  if (!id || !chapter.reviewEdited || chapter.reviewConflict || reviewSaves.has(id)) return
  const job = {}
  reviewSaves.set(id,job)
  job.timer = setTimeout(()=>{
    job.running = (async()=>{
      const text = chapter.suggestion
      const version = chapter.reviewVersion
      try {
        const saved = await patchTask(id,{action:'review',reviewVersion:version,suggestion:text})
        if (chapter.taskId!==id) return
        chapter.reviewVersion = saved.reviewVersion
        chapter.reviewEdited = text !== chapter.suggestion
        persist(undefined,false)
        updateCollaboration(chapter,chapter.reviewEdited?'正在保存待审修改…':'待审修改已同步。')
      } catch (error) { updateCollaboration(chapter,error.message); return }
      finally { reviewSaves.delete(id) }
      if (chapter.reviewEdited) scheduleTaskEdit(chapter)
    })()
  },500)
}

async function settleReviewEdit(id) {
  const job=reviewSaves.get(id)
  if (!job) return
  clearTimeout(job.timer)
  if (job.running) await job.running
  else reviewSaves.delete(id)
}

async function cancelTask(button) {
  const chapter = writeSession?.chapter
  if (!chapter || sending) return
  const id = chapter.taskId
  button.disabled = true
  try {
    await settleReviewEdit(id)
    if (id) await collaborationRequest(taskPath(id)+(chapter.reviewVersion>=0 ? '&discard=1&version='+chapter.reviewVersion : ''),{method:'DELETE'})
    if (id !== chapter.taskId) return
    clearReview(chapter)
    persist(undefined,!id)
    updateCollaboration(chapter,chapter.detachedReview?'已放弃上一份建议，下一份待审稿已打开。':'已撤回。',true)
  } catch (error) { updateCollaboration(chapter,error.message) }
  finally { button.disabled=false }
}

async function syncTask() {
  const book = state
  const chapter = book && activeChapter(book)
  if (!chapter || chapter.detachedReview || syncing || sending) return
  syncing = true
  try {
    let id = chapter.taskId
    if (!id) {
      const {tasks} = await collaborationRequest(collaborationPath)
      const scoped = tasks.find(t=>t.bookId===book.id && t.chapterId===chapter.id)
      const legacyName = book.project.title+' / '+chapter.title
      const matches = workspace.books.flatMap(b=>b.chapters.filter(c=>b.project.title+' / '+c.title===legacyName))
      const legacy = matches.length===1 && tasks.find(t=>!t.bookId && t.title===legacyName)
      id = scoped?.taskId || legacy?.taskId
      if (!id || chapter.taskId || state!==book) return
    }
    const task = await collaborationRequest(taskPath(id))
    if (state!==book || chapter.taskId && chapter.taskId!==id) return
    if (!task.active) {
      if (chapter.taskId===id) {
        clearReview(chapter)
        persist(undefined,false)
        updateCollaboration(chapter,task.status==='expired'?'任务已过期。':'任务已结束。',true)
        if (task.status==='applied') librarySync.force()
      }
      return
    }
    if (!task.bookId) await patchTask(id,{action:'bind',bookId:book.id,chapterId:chapter.id,target:await taskTarget(chapter.target)})
    if (task.bookId && (task.bookId!==book.id || task.chapterId!==chapter.id)) return
    const isNew = chapter.taskId!==id
    let recoveredTarget
    if(task.target && (isNew || !chapter.target || !chapter.target.source && !chapter.target.needsReview)){
      const frozen = task.target.promptStart!=null ? await collaborationRequest(taskPath(id)+'&original=1') : null
      const current = chapter.manuscript.slice(task.target.start,task.target.end)
      const source = frozen?.source ?? (await textDigest(current)===task.target.digest ? current : '')
      if(state!==book || activeChapter(book)!==chapter || chapter.taskId && chapter.taskId!==id) return
      recoveredTarget={...task.target,source,...(!source && {needsReview:true})}
    }
    const firstReview = task.submitted && (isNew || !(chapter.reviewVersion>=0))
    if (chapter.reviewEdited && task.submitted && task.reviewVersion!==chapter.reviewVersion && chapter.suggestion!==task.suggestion) {
      chapter.reviewConflict = true
      updateCollaboration(chapter,'另一处已修改待审稿。当前修改已保留，重新打开云端稿后可继续审阅。')
      return
    }
    if (chapter.reviewEdited && chapter.suggestion===task.suggestion) { chapter.reviewEdited=false; chapter.reviewConflict=false; persist(undefined,false) }
    const nextText = chapter.reviewEdited && task.suggestion!==chapter.suggestion ? chapter.suggestion : task.suggestion
    const unchanged = !isNew && chapter.suggestion===nextText && chapter.reviewVersion===(task.submitted?task.reviewVersion:-1) && chapter.lengthCheck?.message===task.lengthCheck?.message
    chapter.lengthCheck=task.lengthCheck || null
    if (unchanged && !recoveredTarget) { if(chapter.reviewEdited) scheduleTaskEdit(chapter); return }
    chapter.taskId=id
    chapter.suggestion=nextText
    chapter.reviewVersion=task.submitted?task.reviewVersion:-1
    chapter.reviewEdited=chapter.reviewEdited && nextText!==task.suggestion
    if(recoveredTarget)chapter.target=recoveredTarget
    else if(isNew && !task.target)chapter.target=null
    persist(undefined,false)
    updateCollaboration(chapter,task.submitted?'建议已收到。':'任务已发出，等待助手处理。',true)
    if (firstReview && page==='writing' && activeChapter(state)===chapter) {
      showToast('「'+chapter.title+'」收到一条 AI 写作建议。')
    }
  } catch(error) {updateCollaboration(chapter,error.message)}
  finally {syncing=false}
}

let applyingTask = false
async function applySuggestion(kind) {
  if (!writeSession || applyingTask || sending) return
  let {book,chapter,selection}=writeSession
  const suggestion=document.querySelector('#writing-panel [name="suggestion"]').value
  if (!suggestion.trim() || chapter.taskId && !(chapter.reviewVersion>=0)) return
  const id=chapter.taskId, previous=chapter.manuscript
  let previousSources=chapter.appliedSources
  const target=chapter.target || (!chapter.taskId&&!chapter.detachedReview&&selection)
  if (kind==='replace' && (!target || !await isSameTarget(previous,target,target.source))) {
    updateCollaboration(chapter,'原文已变化，请先核对差异。待审建议保留。')
    const selected=chapter.detachedReview&&currentSelection()
    const retarget=selected?`<h3>重新选择的原文</h3><p class="original-passage">${html(selected.source)}</p>`:chapter.detachedReview?'<p>回到正文选中要替换的段落，再点「替换原选段」确认位置。</p>':''
    showDialog('原选段需要重新定位',`<h3>任务所用原句</h3><p class="original-passage">${html(target?.source||'没有选段')}</p><h3>当前位置的正文</h3><p class="original-passage">${html(target?previous.slice(target.start,target.end):'')}</p>${retarget}<h3>待审建议</h3><p class="original-passage">${html(suggestion)}</p>`,closeButton.replace('取消','返回审阅')+(selected?'<button type="submit" class="btn primary">关联到新选段</button>':''),async()=>{
      if(!selected||writeSession?.chapter!==chapter||chapter.manuscript!==previous)return
      const version=await textDigest(previous)
      if(writeSession?.chapter!==chapter||chapter.manuscript!==previous)return showFormError('正文已变化，请重新选择。')
      chapter.target={...selected,boundary:{...selected.boundary,version}}
      dialog.close();persist();updateCollaboration(chapter,'已关联新选段。确认后可替换。')
    })
    return
  }
  if(applyingTask || sending || writeSession?.chapter!==chapter || chapter.manuscript!==previous)return
  const next=kind==='replace' ? previous.slice(0,target.start)+suggestion+previous.slice(target.end) : appendManuscript(previous,suggestion)
  applyingTask=true
  const editor=document.querySelector('#manuscript')
  const priorReadOnly=editor?.readOnly
  try {
    if (editor) editor.readOnly=true
    if (id) {
      await settleReviewEdit(id)
      await librarySync.flush()
      if (state?.id!==book.id || writeSession?.chapter.id!==chapter.id) return
      chapter=writeSession.chapter
      if (chapter.manuscript!==previous || chapter.taskId!==id) throw Error('原稿或待审稿已变化，请重新核对。')
      previousSources=chapter.appliedSources
      sending=true
      const result=await patchTask(id,{action:'apply',kind,suggestion,reviewVersion:chapter.reviewVersion,manuscriptDigest:await textDigest(previous)})
      if(result.appliedSources)chapter.appliedSources=result.appliedSources
      if (result.alreadyApplied) {
        clearReview(chapter)
        persist(undefined,false)
        updateCollaboration(chapter,'该建议已在另一处应用。',true)
        return
      }
      if(result.appliedSources)await librarySync.acknowledgeChapter({baseRevision:result.baseRevision,revision:result.revision,
        bookId:book.id,chapterId:chapter.id,previous,manuscript:next,appliedSources:result.appliedSources})
    }
    undoEdit={chapter,previous,next,cloudApplied:!!id,previousSources,nextSources:chapter.appliedSources}
    chapter.manuscript=next
    clearReview(chapter)
    save(chapter.detachedReview?'建议已应用到正文，下一份待审稿已打开。':'建议已应用到正文。')
  } catch(error) {updateCollaboration(chapter,error.message)}
  finally {
    if (editor) editor.readOnly=priorReadOnly
    applyingTask=false
    sending=false
    if(id) librarySync.force()
  }
}

function navigate(key, worldId = '') {
  if (page === 'worlds' && (key !== page || worldProjectId !== worldId) && !worldProjectsCanLeave()) return
  rememberNavigation()
  pendingRecordAddress=recordAddress=null
  worldProjectId = key === 'worlds' ? worldId : ''
  passageAddress=null
  pendingRoute = false
  page = key
  if (['home', 'center', 'books', 'connect', 'worlds'].includes(key)) {
    state = undefined
    workspace.activeBook = ''
  }
  writeSession = undefined
  writingPanel = defaultPanel()
  filters = {}
  search = ''
  mobileOpen = false
  updateRoute(true)
  persist()
  render()
  document.querySelector('#main').focus()
  window.scrollTo(0, 0)
}

function updateRoute(push=false) {
  const params = new URLSearchParams()
  if (page !== 'home') params.set('view', page)
  if (page === 'worlds' && worldProjectId) params.set('world', worldProjectId)
  if (state) params.set('book', state.id)
  if(recordAddress && recordAddress.type===page && recordAddress.book===state?.id){
    params.set('record',recordAddress.id)
    if(recordAddress.chapterId)params.set('stage',recordAddress.chapterId)
  }
  if(page==='writing' && state){
    const target=passageAddress?.book===state.id?passageAddress:null
    const chapter=target?.chapter || activeChapter(state)?.id
    if(chapter)params.set('chapter',chapter)
    if(target?.project && target.entry){params.set('wrProject',target.project);params.set('wrEntry',target.entry)}
  }
  if (page === 'canvas' && state?.id === canvasAddress.book && canvasAddress.card) params.set('card',canvasAddress.card)
  const url=location.pathname+location.search+(params.size?`#${params}`:'')
  if(url===location.pathname+location.search+location.hash)return
  if(push)history.pushState(null,'',url)
  else history.replaceState(history.state,'',url)
}

window.addEventListener('hashchange',()=>{
  if (page === 'worlds' && !worldProjectsCanLeave()) {updateRoute();return}
  if (dialog.open) dialog.close()
  readAddress()
  const view=history.state?.bailong
  if(!receivedLibrary && (pendingRecordAddress||pendingImpactAddress))librarySync?.force()
  writeSession = undefined
  undoEdit = undefined
  writingPanel = defaultPanel()
  filters = view?.page===page?view.filters||{}:{}
  search = view?.page===page?view.search||'':''
  if(view?.page==='center'&&page==='center'){
    centerModule=view.centerModule||'plots';centerScope=view.centerScope||'';centerKind=view.centerKind||''
    centerPage=view.centerPage||0;centerSearch=view.centerSearch||''
  }
  if(page==='writing'&&view?.chapter===activeChapter(state)?.id && view?.panel!==undefined){
    writingPanel=view.panel
    if(writingPanel==='ai')writeSession={book:state,chapter:activeChapter(state),selection:null}
  }
  mobileOpen = false
  render()
  document.querySelector('#main')?.focus({preventScroll:true})
  const editor=document.querySelector('#manuscript')
  if(editor && view?.chapter===activeChapter(state)?.id && Number.isInteger(view?.start)){
    editor.setSelectionRange(view.start,view.end);editor.scrollTop=view.editorScroll||0
    updatePassageTools()
  }
  if(page==='canvas' && view?.page==='canvas' && view.selected?.length)focusCanvasItem(state.id,view.selected[0])
  window.scrollTo(0,view?.page===page?view.scrollY||0:0)
})

window.addEventListener('scrollend',rememberCurrentView)
window.addEventListener('pagehide',rememberNavigation)
document.addEventListener('input',event=>{if(['search','center-search','manuscript'].includes(event.target.id))rememberCurrentView()})
document.addEventListener('change',event=>{if(['center-scope','center-kind'].includes(event.target.id))rememberCurrentView()})
document.querySelector('.skip-link').addEventListener('click',e=>{
  e.preventDefault();document.querySelector('#main')?.focus()
})
dialog.addEventListener('close',()=>{
  if(!dialog.open && recordAddress && !pendingRecordAddress){
    recordAddress=null;updateRoute()
  }
})

const actionBook = button => button.dataset.book ? workspace.books.find(book => book.id === button.dataset.book) : state

function annotatedManuscript(chapter) {
  const records=['characters','world','plots'].flatMap(key=>state.records[key])
  const hits=manuscriptMentions(chapter.manuscript,records),parts=[]
  let end=0
  for(const hit of hits) {
    parts.push(html(chapter.manuscript.slice(end,hit.start)),`<button type="button" class="manuscript-mention" data-action="passage-source" data-id="${html(hit.title)}">${html(hit.title)}</button>`)
    end=hit.end
  }
  parts.push(html(chapter.manuscript.slice(end)))
  return `<div class="manuscript-reader" aria-label="正文资料标注">${parts.join('') || '本章还没有正文。'}</div>`
}

const actions = {
  'review-passage':()=>void locateReviewPassage(),
  'revise-selection':()=>{
    const book=state,chapter=activeChapter(book),selection=currentSelection()
    if(!chapter||!selection)return
    if(chapter.taskId||chapter.detachedReview){showToast('先审阅或撤回本章现有任务，新的选段会单独发起。');return}
    rememberSceneField(book,chapter,'taskType','revise')
    rememberSceneField(book,chapter,'draftScope','nearby')
    writingPanel='ai';writeSession={book,chapter,selection};render()
    app.querySelector('#writing-panel [name=instruction]')?.focus({preventScroll:true})
    updatePassageTools()
  },
  'trace-selection':()=>{const host=app.querySelector('[data-narrative-studio]');if(host)openPassageTrace(host,currentSelection())},
  'link-selection':()=>{const host=app.querySelector('[data-narrative-studio]');if(host)openNarrativeSelection(host,currentSelection())},
  'world-passage':()=>{const chapter=activeChapter(state);if(chapter)void Promise.resolve(openWorldPassage(state,chapter,app.querySelector('#manuscript'),{before:()=>librarySync.flush(),notify:showToast})).catch(e=>showToast(e.message))},
  'annotate-manuscript':()=>{
    const chapter=activeChapter(state)
    annotatedChapter=annotatedChapter===chapter.id?null:chapter.id
    render()
  },
  'passage-source':(button,key,title)=>{
    const chapter=activeChapter(state),sections=[]
    for(const [type,label] of [['characters','角色'],['world','世界书'],['plots','剧情']]) {
      for(const record of state.records[type].filter(r=>r.title.trim()===title)) {
        const current=effectiveRecord(state,type,record,chapter)
        const details=[current.role,current.body,current.relationships,current.voice].filter(Boolean)
        sections.push(`<section class="dialog-preview"><h3>${label} · ${html(current.title)}</h3><p>${html(current.stageChapter?'阶段自「'+current.stageChapter+'」生效':'基础资料')}</p>${details.map(t=>'<p class="original-passage">'+html(t)+'</p>').join('')}</section>`)
      }
    }
    showDialog(chapter.title+' · '+title,sections.join(''),closeButton)
  },
  'volume-arc': (button,key,id)=>{
    const book=actionBook(button)
    if(book) openVolumeArc(book,deskBindings(book),key==='plots'?{volumeId:id}:key==='characters'?{characterId:id}:{})
  },
  'source-to-canvas': (button,key,id)=>{
    const book=actionBook(button)
    if(book) openDesk(book,deskBindings(book),'from-entry',{type:key,id})
  },
  navigate: (button, key) => navigate(key),
  'open-book': (button, key) => switchBook(key),
  'open-module': (button, key, id) => switchBook(id, key),
  'open-story-directory':()=>{if(state){if(page!=='writing')navigate('writing');openNarrativeDirectory(state.id)}},
  'locate-source': (button,key,id) => locateSource(actionBook(button),key,id,undefined,false,button.dataset.stage),
  'open-development': (button,key,id) => locateSource(actionBook(button),key,id,undefined,true),
  'open-source-revision': (button,key,id) => {
    const book=actionBook(button),row=book.records.world.find(item=>item.id===id)
    if(row?.sourceId) openCanvasSource({type:'world_sources',id:row.sourceId,revisionOf:row.id},book)
  },
  'new-book': createBook,
  'new-chapter': createChapter,
  'select-chapter': (button, key) => openChapter(key),
  'chapter-settings': () => editScene(true),
  'last-scene-receipt': async()=>{
    if(!writeSession) return
    const {book,chapter}=writeSession
    showDialog('上次取材记录','<p role="status">正在读取这章的写作任务记录…</p>',closeButton.replace('取消','关闭'))
    const form=dialog.querySelector('#dialog-form')
    try {
      const params=new URLSearchParams({receipt:'1',book:book.id,chapter:chapter.id})
      const data=await collaborationRequest(collaborationPath+'?'+params)
      if(!form.isConnected || !dialog.open)return
      const p=data.receipt
      const body=p?`<p>${html(data.title)} · ${html(taskTypes[p.taskType] || '写作任务')}</p>${sourceManifest(p)}${resolvedNotices(p)}`+
        `<details class="sources-skipped"><summary>审核凭据 · 选用 ${p.enabled?.length || 0} 项</summary>${p.enabled?.length?'<ul>'+p.enabled.map(id=>'<li><code>'+html(id)+'</code></li>').join('')+'</ul>':''}${p.approvalKey?'<p>审核编号 <code>'+html(p.approvalKey)+'</code></p>':''}</details>`:`<p>${html(data.message || '这章暂无取材记录。')}</p>`
      showDialog('上次取材记录',body,closeButton.replace('取消','关闭'))
    } catch(error){if(form.isConnected && dialog.open)showFormError(error.message)}
  },
  'review-manuscript': (button,source)=>{
    if(!writeSession) return
    const {book,chapter}=writeSession
    const original=source==='suggestion'?chapter.suggestion:chapter.manuscript
    if (!original.trim()) return showToast('请先选择一份已有文字的稿件。')
    openManuscriptReview({book,chapter,source,authorRequest:{...sceneForm(book,chapter),instruction:chapter.instruction},showDialog,dialog,closeButton})
  },
  'delete-chapter': () => {
    const book = state
    const chapter = activeChapter(book)
    confirmAction('归档章节', `「${chapter.title}」的正文和阶段会一起进入归档，可从书架恢复。`, '归档章节', () => {
      archiveChapter(workspace,book,chapter)
      writeSession = undefined
      writingPanel = defaultPanel()
      if (book.chapters.length) selectChapter(book, book.chapters[0].id)
      else { book.activeChapter = ''; Object.assign(book.project, { scene: '', region: '', keywords: '', brief: '', volume: '', event: '' }) }
      save('章节已归档，可从书架恢复。')
    })
  },
  'writing-panel': (button, key) => setWritingPanel(key),
  'mute-context': (button, key, id) => {
    const chapter = activeChapter(state)
    if (!chapter) return
    const list = chapter.muted[key]
    chapter.muted[key] = list.includes(id) ? list.filter(item => item !== id) : [...list, id]
    save()
  },
  'publish-task': publishTask,
  'cancel-task': cancelTask,
  'reload-task-review': async () => {
    const chapter = writeSession?.chapter
    if (!chapter?.reviewConflict) return
    await settleReviewEdit(chapter.taskId)
    chapter.reviewEdited=false
    chapter.reviewConflict=false
    chapter.reviewVersion=-1
    await syncTask()
  },
  'apply-suggestion': (button, key) => applySuggestion(key),
  'undo-draft': async button => {
    const edit=undoEdit
    if (!edit || button.disabled) return
    button.disabled=true
    try {
      // Applying a task commits on the server first. Establish that revision as
      // the merge baseline before a fast undo returns the text to its old value.
      if(edit.cloudApplied) await librarySync.flush()
      const chapter=activeChapter(state)
      if(undoEdit!==edit || chapter!==edit.chapter || chapter?.manuscript!==edit.next || JSON.stringify(chapter.appliedSources)!==JSON.stringify(edit.nextSources)) return showToast('正文或取材凭据已变化，请重新核对。')
      chapter.manuscript=edit.previous
      if(edit.previousSources===undefined)delete chapter.appliedSources
      else chapter.appliedSources=edit.previousSources
      undoEdit=undefined
      save('已恢复应用前的正文。')
    } catch(error) {showToast(error.message)}
    finally {button.disabled=false}
  },
  mobile: () => {
    mobileOpen = !mobileOpen
    for(const el of app.querySelectorAll('.sidebar,.scrim'))el.classList.toggle('open',mobileOpen)
    app.querySelector('.workspace').inert=mobileOpen
    app.querySelector('.mobile-menu').setAttribute('aria-expanded',String(mobileOpen))
    if(mobileOpen)app.querySelector('.drawer-close').focus({preventScroll:true})
    else app.querySelector('.mobile-menu').focus({preventScroll:true})
  },
  scene: () => editScene(),
  close: () => dialog.close(),
  'toggle-module': (button, key) => { state.modules[key] = !state.modules[key]; save() },
  'toggle-item': (button, key, id) => {
    const item = state.records[key].find(entry => entry.id === id)
    if (item) { item.enabled = !item.enabled; save() }
  },
  filter: (button, key) => { filters[page] = key; render() },
  'center-module': (button, key) => { centerModule = key; centerPage=0; render() },
  'center-turn': (button,key,id) => {centerPage=Number(id);render();document.querySelector('#center-results')?.scrollIntoView({block:'start'})},
  'center-story': (button,key,id) => {switchBook(button.dataset.book,'writing');openNarrativeNode(button.dataset.book,id)},
  'center-canvas': (button,key,id) => {switchBook(button.dataset.book,'canvas');focusCanvasItem(button.dataset.book,id)},
  'clear-filter': () => { filters[page] = 'all'; search = ''; render(); document.querySelector('#search').focus() },
  add: (button, key) => editRecord(key, undefined, actionBook(button)),
  edit: (button, key, id) => editRecord(key, id, actionBook(button)),
  stages: (button, key, id) => showStages(actionBook(button), key, id),
  'edit-stage': (button, key, id) => editStage(actionBook(button), key, id, button.dataset.stage),
  'delete-stage': (button, key, id) => {
    const book = actionBook(button)
    const chapter = book.chapters.find(item => item.id === button.dataset.stage)
    if (!chapter) return
    confirmAction('归档阶段状态', `归档「${chapter.title}」的阶段后，该章会沿用前一阶段，可从书架恢复。`, '归档阶段', () => {
      archiveStage(workspace,book,key,book.records[key].find(row=>row.id===id),chapter)
      save('阶段状态已归档。')
      showStages(book, key, id)
    })
  },
  delete: (button, key, id) => {
    const book = actionBook(button)
    const item = book.records[key].find(entry => entry.id === id)
    confirmAction('归档条目', `「${item.title}」会进入归档，可从书架恢复。`, '归档条目', () => {
      archiveMaterial(workspace,book,key,item)
      save('条目已归档。')
    })
  },
  preview: () => previewContext(state,activeChapter(state)),
  copy: copyText,
  'download-context': () => download(displayedContext, 'md', 'text/markdown;charset=utf-8', state.project.title),
  export: async () => {
    try {
      if(!workspace.books.length && !workspace.archive?.length) return showToast('书架为空。')
      showToast('正在收集书稿、归档与世界书原件…')
      await librarySync.flush()
      const backup=await exportPortableShelf(workspace,fetch,(bookId,id)=>librarySync.pendingVersion(bookId,id))
      download(JSON.stringify(backup),'json','application/json;charset=utf-8','白龙书屋-完整书架备份')
      showToast('已导出含世界书原件的完整书架备份。')
    } catch(error) {
      showDialog('完整备份未完成',`<p>${html(error.message)}</p><p>也可先保存此浏览器的书稿与归档。此副本不含导入的世界书原件。</p>`,
        closeButton+'<button type="submit" class="btn primary">保存本地书稿副本</button>',()=>{
          download(JSON.stringify(workspace),'json','application/json;charset=utf-8','白龙书屋-本地书稿副本');dialog.close()
        })
    }
  },
  import: () => { importFile.value = ''; importFile.click() },
  'show-archive': () => {
    const rows=workspace.archive || []
    const labels={book:'书籍',chapter:'章节',material:'资料',stage:'阶段'}
    showDialog('作品归档',rows.length ? rows.slice().reverse().map(row=>`<article class="record"><div class="record-main"><strong>${html(row.title)}</strong><p>${html(row.bookTitle || row.title)} · ${labels[row.kind]}</p></div><button type="button" class="btn outline small" data-action="restore-archived" data-id="${html(row.id)}">恢复</button></article>`).join('') : '<p>暂无归档内容。</p>',closeButton)
  },
  'restore-archived': (button,key,id) => {
    try {
      const entry=workspace.archive.find(row=>row.id===id)
      if(!entry) return showToast('此项目已恢复。')
      const restored=restoreArchived(workspace,entry)
      save('已恢复「'+entry.title+'」。'+(restored.message||''))
      actions['show-archive']()
    } catch(error) {showToast(error.message)}
  },
  'connection-help': () => showDialog('AI 接入说明', connectionHelp(), closeButton),
  'task-execution':()=>void showTaskExecution(writeSession?.chapter),
  'sync-library': () => librarySync?.force(),
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]')
  const menu = app.querySelector('.menu[open]')
  if (menu && (!menu.contains(event.target) || button)) menu.open = false
  const chapterMenu = app.querySelector('.chapter-more[open]')
  if (chapterMenu && (!chapterMenu.contains(event.target) || button)) chapterMenu.open = false
  if (button) actions[button.dataset.action]?.(button, button.dataset.key, button.dataset.id)
})

function updatePassageTools(){
  const editor=app.querySelector('#manuscript'),bar=app.querySelector('[data-passage-tools]')
  if(bar)bar.hidden=!(editor&&editor.selectionStart<editor.selectionEnd) || !!document.activeElement?.closest('#writing-panel')
  schedulePassageLayout()
  const label=app.querySelector('[data-sheet-selection]'),selection=currentSelection()
  const chapter=writeSession?.chapter,panel=app.querySelector('#writing-panel')
  if(chapter && writingPanel==='ai' && panel){
    writeSession.selection=selection
    refreshWritingTarget(panel,chapter)
  }
  const frozen=chapter && (chapter.taskId || chapter.detachedReview)
  const shown=frozen?chapter.target:selection
  if(label)label.textContent=shown?`${frozen?'任务原选段':'已选'} ${shown.end-shown.start} 字符 · ${shown.source.slice(0,32)}`:frozen?'本章任务':'本章正文'
}
document.addEventListener('selectionchange',updatePassageTools)
document.addEventListener('select',updatePassageTools,true)
document.addEventListener('focusin',event=>{if(event.target.closest('#writing-panel,#manuscript'))updatePassageTools()})
document.addEventListener('input', event => {
  const input = event.target
  if (input.id === 'search') {
    search = input.value
    document.querySelector('#records').innerHTML = recordList(page)
  }
  if (input.id === 'center-search') {
    centerPage=0
    centerSearch = input.value
    clearTimeout(centerSearchTimer)
    document.querySelector('#center-results').innerHTML = centerResults()
    centerSearchTimer = setTimeout(mountCenterSources,250)
  }
  if (input.id === 'manuscript') {
    const chapter = activeChapter(state)
    chapter.manuscript = input.value
    updatePassageTools()
    const inspect=app.querySelector('[data-action="review-manuscript"][data-key="manuscript"]')
    if(inspect) inspect.disabled=!chapter.manuscript.trim()
    document.querySelector('#word-count').textContent = `${countWords(input.value)} 字`
    persist()
  }
  if(writeSession && input.closest('#writing-panel')) rememberSceneField(writeSession.book,writeSession.chapter,input.name,input.value)
  if (writeSession && input.closest('#writing-panel') && ['instruction', 'suggestion'].includes(input.name)) {
    const { chapter } = writeSession
    chapter[input.name] = input.value
    persist()
    if (input.name === 'suggestion') {
      if (chapter.taskId && chapter.reviewVersion >= 0) { chapter.reviewEdited = true; persist(undefined,false); scheduleTaskEdit(chapter) }
      updateCollaboration(chapter, chapter.reviewEdited ? '正在保存待审修改…' : app.querySelector('#collab-status').textContent)
    }
  }
})

document.addEventListener('change', event => {
  const { setting, layer } = event.target.dataset
  if (event.target.id === 'book-picker') event.target.value ? switchBook(event.target.value) : navigate('books')
  if (event.target.id === 'chapter-picker') openChapter(event.target.value)
  if (event.target.id === 'center-scope') { centerScope = event.target.value; centerPage=0; render(); document.querySelector('#center-scope').focus() }
  if (event.target.id === 'center-kind') {centerKind=event.target.value;centerPage=0;render();document.querySelector('#center-kind').focus()}
  if (writeSession && event.target.closest('#writing-panel')) {
    rememberSceneField(writeSession.book,writeSession.chapter,event.target.name,event.target.value)
    if(event.target.name==='taskType') {
      const button=app.querySelector('[data-action="publish-task"]')
      if(button) {
        const discussion=event.target.value==='outline',chapter=writeSession.chapter
        button.lastChild.textContent=discussion?'整理构思资料':'检查本场取材'
        button.disabled=sending || !discussion && Boolean(chapter.taskId || chapter.suggestion || chapter.detachedReview)
      }
    }
  }
  if (setting) { state.settings[setting] = event.target.value; save(); app.querySelector(`[data-setting="${setting}"]`).focus({ preventScroll: true }) }
  if (layer) { state.settings.plotLayers[layer] = event.target.checked; save(); app.querySelector(`[data-layer="${layer}"]`).focus({ preventScroll: true }) }
})

document.addEventListener('keydown', event => {
  if(event.key==='Tab' && mobileOpen && !dialog.open){
    const links=[...app.querySelectorAll('.sidebar button:not(:disabled),.sidebar select:not(:disabled),.sidebar input:not(:disabled),.sidebar summary,.sidebar a[href]')].filter(el=>
      el.getClientRects().length && ![...app.querySelectorAll('.sidebar details:not([open])')].some(d=>d.contains(el)&&el!==d.querySelector('summary')))
    if(links.length){
      event.preventDefault()
      const current=links.indexOf(document.activeElement)
      links[(current+(event.shiftKey?-1:1)+links.length)%links.length].focus()
    }
  }
  if (event.key !== 'Escape' || dialog.open) return
  if (mobileOpen) actions.mobile()
  const menu = app.querySelector('.menu[open]')
  if (menu) { menu.open = false; menu.querySelector('summary').focus() }
})
matchMedia('(max-width:720px)').addEventListener('change',e=>{if(!e.matches&&mobileOpen)actions.mobile()})

dialog.addEventListener('submit', event => {
  event.preventDefault()
  submitDialog?.(new FormData(event.target))
})

importFile.addEventListener('change', async () => {
  const file = importFile.files?.[0]
  if (!file) return
  try {
    const plan=previewShelfImport(JSON.parse(await file.text()))
    checkShelfCapacity(workspace,plan)
    const counts=`${plan.prepared.books.length} 本书 · ${plan.prepared.archive.length} 条归档`
    const info=plan.portable?`将恢复 ${plan.worldbookCount} 套世界书原件与索引。`:'此文件为旧版或本地书稿副本，未随附完整世界书原件。'
    let restoring=false
    showDialog('导入书架副本',`<p>${counts}</p><p>${info}</p><p>所有书籍将以新副本加入当前书架。</p>`,
      closeButton+'<button class="btn primary" type="submit">导入副本</button>',async()=>{
        if(restoring) return
        restoring=true
        const submit=dialog.querySelector('[type=submit]')
        submit.disabled=true;submit.textContent='正在恢复…'
        try {
          await restoreShelfFiles(plan)
          if(!dialog.open || !dialog.contains(submit)) return
          checkShelfCapacity(workspace,plan)
          installBookImport(workspace,plan.prepared)
          dialog.close()
          if(plan.prepared.activeBook) switchBook(plan.prepared.activeBook)
          else save()
          showToast('已导入 '+counts+'。')
        } catch(error) {showToast(error.message);restoring=false;submit.disabled=false;submit.textContent='重新导入'}
      })
  } catch(error) {
    showToast(error instanceof SyntaxError?'文件不是有效的 JSON 备份。':error.message)
  }
})

render()
librarySync = connectLibrary({
  getWorkspace: () => workspace,
  acceptDocument: acceptCloudDocument,
  needsDocument: () => pendingRoute || Boolean(!receivedLibrary && (pendingCanvasEntry?.card||pendingRecordAddress||pendingImpactAddress)),
  status: showCloudStatus,
  blocked: () => cacheUnreadable || dialog.open || !!app.querySelector('dialog[open], [data-narrative-canvas][data-nc-gesture]') || sending || syncing || !!document.activeElement?.closest('[data-narrative-canvas] textarea:focus, [data-narrative-canvas] input:focus'),
})
registerBrowserCollaboration()
void syncTask()
setInterval(syncTask, 6000)
