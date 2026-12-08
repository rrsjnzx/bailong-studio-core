import { characterGroups, compose, exampleState, modules, normalizeState, reconcilePlotLinks, startEmpty, worldRules } from './model.js'
import { canvasOccurrenceScope, normalizeCanvas } from './canvas-model.js'
import { normalizeCanvasHistory } from './canvas-history.js'
import { authorWritingOutline, normalizeCanvasTextLinks } from './canvas-text.js'
import { normalizeNarrativeExceptions } from './canvas-review.js'
import { normalizeWorldRelations } from './world-relations.js'
import { chapterEvidenceContexts, isDatedAction } from './volume-arc.js'
import {validateAppliedSources} from './narrative-sources.js'

export const storageKey = 'bailong-studio-core.v2'
export const legacyKey = 'bailong-studio-core.v1'
export const modes = { continue: '续写', polish: '润色', rewrite: '改写', custom: '自定义' }

const sceneFields = ['scene', 'region', 'keywords', 'brief', 'volume', 'event']
const str = value => typeof value === 'string' ? value : ''
const id = () => globalThis.crypto.randomUUID()
const sceneFrom = source => Object.fromEntries(sceneFields.map(key => [key, str(source?.[key])]))
export const dynamicModules = ['characters', 'world']
const stageFields = { characters: ['body', 'role', 'scope', 'voice', 'relationships'], world: ['body', 'rule', 'pattern'] }
const emptyStages = () => ({ characters: [], world: [] })

export const emptyLibrary = () => ({ version: 2, activeBook: '', books: [], archive: [] })

function normalizeMuted(raw) {
  return Object.fromEntries(Object.keys(modules).map(key => [key, Array.isArray(raw?.[key]) ? [...new Set(raw[key].filter(item => typeof item === 'string'))] : []]))
}

export function makeChapter(title, volume = '', details = {}) {
  return {
    id: id(), title, manuscript: '', suggestion: '', instruction: '', mode: 'continue', taskId: '', target: null,
    muted: normalizeMuted(), ...details, scene: { ...sceneFrom(details.scene), volume },
  }
}

export function makeBook(title, genre = '', seed = startEmpty()) {
  return { ...seed, id: id(), project: { ...seed.project, title, genre }, chapters: [], activeChapter: '', stages: emptyStages() }
}

export function activeChapter(book) {
  return book?.chapters.find(chapter => chapter.id === book.activeChapter)
}

export function selectChapter(book, chapterId) {
  const chapter = book.chapters.find(item => item.id === chapterId)
  book.activeChapter = chapter?.id || ''
  if (chapter) book.project = { ...book.project, ...chapter.scene }
}

export function captureScene(book) {
  const chapter = activeChapter(book)
  if (chapter) chapter.scene = sceneFrom(book.project)
}

export function syncChapterLinks(book) {
  const volumes = new Set(book.records.plots.filter(item => item.kind === 'volume').map(item => item.id))
  const events = new Map(book.records.plots.filter(item => item.kind === 'event').map(item => [item.id, item]))
  for (const chapter of book.chapters) {
    if (!volumes.has(chapter.scene.volume)) chapter.scene.volume = ''
    const event = events.get(chapter.scene.event)
    if (!event || (event.parent && event.parent !== chapter.scene.volume)) chapter.scene.event = ''
  }
}

export function chapterGroups(book) {
  const volumes = book.records.plots.filter(item => item.kind === 'volume')
  const groups = [...volumes.map(volume => [volume.id, volume.title]), ['', volumes.length ? '未分卷' : '']]
  return groups.map(([id, title]) => ({ title, chapters: book.chapters.filter(chapter => chapter.scene.volume === id) }))
}

export function timeline(book) {
  return chapterGroups(book).flatMap(group => group.chapters)
}

// Chapter references can appear on several canvases. Use the earliest target
// and latest source when references disagree, so an uncertain date cannot
// introduce knowledge from the future. An undated book keeps directory order.
export function chapterOrderMarks(book, datedEvents) {
  const marks = new Map(), events=new Map()
  const graph=book.canvas
  if(!graph?.nodes?.length) return marks
  let contexts,occurrences
  const plotEvents=new Set(book.records.plots.filter(item=>item.kind==='event').map(item=>item.id))
  function mark(map,id,timing) {
    for (const axis of ['storyOrder', 'narrativeOrder']) {
      const value = timing[axis]
      if (!value) continue
      if (!map.has(id)) map.set(id, {})
      const item = map.get(id)
      const span = item[axis] || [value,value]
      item[axis] = [Math.min(span[0],value), Math.max(span[1],value)]
    }
  }
  for (const node of graph.nodes) {
    const {timing,source}=node
    if(!(timing?.storyOrder || timing?.narrativeOrder) || node.status==='proposed') continue
    const anchor=source?.type==='chapters'
    if(!anchor && (node.status!=='confirmed' || timing.knowledge==='reader' ||
      (source ? source.type!=='plots' || !plotEvents.has(source.id) : !isDatedAction(node)))) continue
    contexts??=chapterEvidenceContexts(book,graph)
    occurrences??=canvasOccurrenceScope(graph)
    const ctx=contexts.get(node.id),occurrence=occurrences.get(node.id)
    if(ctx.proposed || occurrence==='discarded') continue
    if(anchor) mark(marks,source.id,timing)
    else if(!ctx.ambiguousChapter && ctx.chapters.size===1 && (!occurrence || occurrence==='occurred')) {
      const chapterId=ctx.chapters.values().next().value
      mark(events,chapterId,timing)
      datedEvents?.set(node.id,{chapterId,...timing})
    }
  }
  // A chapter can specify one axis and delegate the other to its actual
  // events. A reader-only reveal never advances the clock used to admit it.
  for(const [id,event] of events) marks.set(id,{...event,...marks.get(id)})
  return marks
}

export function chapterClock(book, order = timeline(book), marks=chapterOrderMarks(book), sceneClock) {
  const positions = new Map(order.map((chapter, i) => [chapter.id, i]))
  const chronology=new Map()
  let sequence=Math.max(0,...order.map(c=>c.storySequence||0))
  for(const c of order)chronology.set(c.id,c.storySequence||++sequence)
  return function relativeTime(timing = {}, targetId) {
    if (!positions.has(targetId)) return Infinity
    const sourceId = timing.chapterId
    if (sourceId && !positions.has(sourceId)) return Infinity
    const axis = timing.knowledge === 'reader' ? 'narrativeOrder' : 'storyOrder'
    const target = (sceneClock?.chapterId===targetId ? sceneClock[axis] : undefined) ?? marks.get(targetId)?.[axis]?.[0]
    if (target !== undefined) {
      const source = timing[axis] ?? (sourceId === targetId ? target : marks.get(sourceId)?.[axis]?.[1])
      if (source !== undefined) return source - target
      if (sourceId) return Infinity
    }
    if(sourceId && sourceId!==targetId && (timing[axis]!==undefined || marks.get(sourceId)?.[axis])) return Infinity
    const fallback=axis==='storyOrder'?chronology:positions
    return sourceId ? fallback.get(sourceId) - fallback.get(targetId) : 0
  }
}

export function recordStages(book, key, recordId) {
  const order = new Map(timeline(book).map((chapter, index) => [chapter.id, index]))
  return (book.stages[key] || []).filter(item => item.recordId === recordId && order.has(item.chapterId))
    .sort((a, b) => order.get(a.chapterId) - order.get(b.chapterId))
}

function stageValues(key, source, fallback) {
  const values = Object.fromEntries(stageFields[key].map(field => [field, typeof source?.[field] === 'string' ? source[field] : fallback[field]]))
  if (key === 'characters' && !Object.hasOwn(characterGroups, values.scope)) values.scope = fallback.scope
  if (key === 'world' && !Object.hasOwn(worldRules, values.rule)) values.rule = fallback.rule
  return values
}

export function putStage(book, key, record, chapterId, values) {
  if (!dynamicModules.includes(key) || !book.chapters.some(item => item.id === chapterId)) return false
  const list = book.stages[key]
  const index = list.findIndex(item => item.recordId === record.id && item.chapterId === chapterId)
  const next = { recordId: record.id, chapterId, ...stageValues(key, values, record) }
  if (index < 0) list.push(next)
  else list[index] = next
  return true
}

export function activeRecordStage(book,key,recordId,chapter,compare){
  if(!chapter||!dynamicModules.includes(key))return null
  let nearest = -Infinity
  let best
  for (const stage of book.stages[key]) {
    if (stage.recordId !== recordId) continue
    const distance = compare(stage, chapter.id)
    if (distance <= 0 && (distance > nearest || (distance === nearest && stage.chapterId === chapter.id))) {
      best = stage; nearest = distance
    }
  }
  return best
}

export function effectiveRecord(book, key, record, chapter, order = timeline(book), compare = chapterClock(book,order)) {
  const best=activeRecordStage(book,key,record.id,chapter,compare)
  return best ? { ...record, ...stageValues(key, best, record), stageChapter: order.find(item => item.id === best.chapterId).title } : record
}

export function composeChapter(book, chapter = activeChapter(book), muted = chapter?.muted) {
  const order = timeline(book)
  const compare = chapterClock(book,order)
  const records = { ...book.records }
  for (const key of dynamicModules) records[key] = records[key].map(record => effectiveRecord(book, key, record, chapter, order, compare))
  return compose({ ...book, records, project: chapter ? { ...book.project, ...chapter.scene } : book.project }, muted)
}

export function previewWritingChapter(book, chapter=activeChapter(book)) {
  if(!chapter) return composeChapter({...book,project:{...book.project,brief:''}},null)
  return composeChapter(book,{...chapter,scene:{...chapter.scene,brief:authorWritingOutline(book,chapter).brief}})
}

export function cleanupReferences(book) {
  const chapterIds = new Set(book.chapters.map(item => item.id))
  for (const key of Object.keys(modules)) {
    const records = new Set(book.records[key].map(item => item.id))
    if (dynamicModules.includes(key)) book.stages[key] = book.stages[key].filter(stage => chapterIds.has(stage.chapterId) && records.has(stage.recordId))
    for (const chapter of book.chapters) chapter.muted[key] = chapter.muted[key].filter(id => records.has(id))
  }
}

export function reconcileBook(book) {
  reconcilePlotLinks(book)
  syncChapterLinks(book)
  cleanupReferences(book)
  selectChapter(book, activeChapter(book)?.id || timeline(book)[0]?.id)
}

export function migrateLegacy(raw) {
  const seed = normalizeState(raw)
  const book = makeBook(seed.project.title || '未命名小说', seed.project.genre, seed)
  const chapter = makeChapter(seed.project.scene || '第一章', seed.project.volume, { scene: seed.project })
  book.chapters.push(chapter)
  selectChapter(book, chapter.id)
  return { ...emptyLibrary(), activeBook: book.id, books: [book] }
}

export function exampleLibrary() {
  return migrateLegacy(exampleState())
}

export function normalizeLibrary(raw) {
  if (raw?.version === 1) return migrateLegacy(raw)
  if (raw?.version !== 2 || !Array.isArray(raw.books)) throw Error('请选择白龙书屋的 JSON 备份。')
  const seenBooks = new Set()
  const books = raw.books.map(rawBook => {
    const base = normalizeState(rawBook)
    const bookId = str(rawBook.id) || id()
    if (seenBooks.has(bookId) || !Array.isArray(rawBook.chapters)) throw Error('书籍数据有误。')
    seenBooks.add(bookId)
    const seenChapters = new Set()
    const chapters = rawBook.chapters.map(item => {
      const chapterId = str(item?.id) || id()
      if (seenChapters.has(chapterId) || !str(item?.title).trim()) throw Error('章节数据有误。')
      seenChapters.add(chapterId)
      return {
        id: chapterId, title: item.title, manuscript: str(item.manuscript), suggestion: str(item.suggestion),
        ...(Number.isSafeInteger(item.storySequence)&&item.storySequence>0?{storySequence:item.storySequence}:{}),
        ...(item.appliedSources?.length?{appliedSources:validateAppliedSources(item.appliedSources)}:{}),
        instruction: str(item.instruction), mode: Object.hasOwn(modes, item.mode) ? item.mode : 'continue',
        reviewVersion: Number.isSafeInteger(item.reviewVersion) ? item.reviewVersion : -1, reviewEdited: Boolean(item.reviewEdited),
        ...(item.detachedReview===true ? {detachedReview:true} : {}),
        ...(Array.isArray(item.queuedReviews) && item.queuedReviews.length ? {queuedReviews:item.queuedReviews.filter(row=>typeof row?.suggestion==='string').map(row=>({
          suggestion:row.suggestion,target:normalizeTarget(row.target),
          ...(typeof row.instruction==='string'?{instruction:row.instruction}:{}),...(Object.hasOwn(modes,row.mode)?{mode:row.mode}:{})
        }))} : {}),
        taskId: str(item.taskId), target: normalizeTarget(item.target), scene: sceneFrom(item.scene), muted: normalizeMuted(item.muted),
      }
    })
    const book = { ...base, id: bookId, chapters, activeChapter: '', stages: emptyStages() }
    if (rawBook.worldbookVersion) {
      const {bookId,digest}=rawBook.worldbookVersion
      if(typeof bookId!=='string'||!bookId||bookId.length>220||digest!==undefined && digest!==null && !/^[a-f0-9]{64}$/u.test(digest)) throw Error('世界书原件版本无效。')
      book.worldbookVersion={bookId,...(digest===undefined?{}:{digest})}
    }
    if (rawBook.canvas) book.canvas = normalizeCanvas(rawBook.canvas)
    if (rawBook.canvasHistory?.length) book.canvasHistory = normalizeCanvasHistory(rawBook.canvasHistory)
    if (rawBook.canvasTextLinks) book.canvasTextLinks = normalizeCanvasTextLinks(rawBook.canvasTextLinks)
    if (rawBook.canvasReviewExceptions) book.canvasReviewExceptions = normalizeNarrativeExceptions(rawBook.canvasReviewExceptions)
    if (rawBook.worldRelations) book.worldRelations = normalizeWorldRelations(rawBook.worldRelations)
    for (const key of dynamicModules) {
      if (!Array.isArray(rawBook.stages?.[key])) continue
      for (const item of rawBook.stages[key]) {
        const record = book.records[key].find(record => record.id === item?.recordId)
        if (record) putStage(book, key, record, item.chapterId, item)
      }
    }
    syncChapterLinks(book)
    cleanupReferences(book)
    selectChapter(book, chapters.find(item => item.id === rawBook.activeChapter)?.id || chapters[0]?.id)
    return book
  })
  const archive = Array.isArray(raw.archive) ? raw.archive.filter(item => item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.archivedAt === 'number' && ['book', 'chapter', 'material', 'stage'].includes(item.kind) && item.payload && typeof item.payload === 'object') : []
  return { version: 2, books, activeBook: books.find(book => book.id === raw.activeBook)?.id || '', archive }
}

function normalizeTarget(input) {
  if (!input || !Number.isSafeInteger(input.start) || !Number.isSafeInteger(input.end) || input.start < 0 || input.end <= input.start || typeof input.source !== 'string') return null
  const b=input.boundary,valid=b&&typeof b.before==='string'&&b.before.length<=48&&typeof b.after==='string'&&b.after.length<=48&&typeof b.repeated==='boolean'
  return { start: input.start, end: input.end, source: input.source, wholeChapter: input.wholeChapter === true,...(input.needsReview===true?{needsReview:true}:{}),...(valid?{boundary:{before:b.before,after:b.after,repeated:b.repeated,...(/^[a-f0-9]{64}$/u.test(b.version)?{version:b.version}:{})}}:{}) }
}

export function worldbookRevisionSources(book,archive=[]) {
  const records=[...(book.records?.world || []),...(book.canvasHistory || []).flatMap(row=>row.writing?.records?.world || [])]
  for(const row of archive) if(row.bookId===book.id && row.kind==='material' && row.module==='world' && row.payload?.item) records.push(row.payload.item)
  return records.filter(record=>record.sourceId && record.sourceDigest).map(record=>({record,storageBook:record.sourceBookId || book.id}))
}

export function prepareBookImport(raw) {
  const shelf=normalizeLibrary(raw), ids=new Map()
  function newBookId(original) {
    if (!ids.has(original)) ids.set(original,id())
    return ids.get(original)
  }
  function copyChapter(chapter) {
    const hasReview=chapter.detachedReview || chapter.suggestion || chapter.taskId && chapter.reviewVersion>=0
    return {...chapter,taskId:'',reviewEdited:false,reviewVersion:-1,...(hasReview ? {detachedReview:true} : {})}
  }
  function copyBook(book) {
    return {...book,id:newBookId(book.id),chapters:book.chapters.map(copyChapter)}
  }
  const books=shelf.books.map(copyBook)
  const archive=structuredClone(shelf.archive)
  for(const item of archive) {
    item.id=id()
    if(item.bookId) item.bookId=newBookId(item.bookId)
    if(item.kind==='book') {
      const restored=normalizeLibrary({version:2,books:[item.payload.item]}).books[0]
      item.payload.item=copyBook(restored)
    } else if(item.kind==='chapter') item.payload.item=copyChapter(item.payload.item)
  }
  if (!books.length && !archive.length) throw Error('备份中没有书籍或归档。')
  return {books,archive,ids,activeBook:ids.get(shelf.activeBook)||books[0]?.id||''}
}

export function installBookImport(workspace, prepared) {
  workspace.books.push(...prepared.books)
  workspace.archive ||= []
  workspace.archive.push(...prepared.archive)
  if(prepared.activeBook) workspace.activeBook=prepared.activeBook
  return prepared.books.length
}

export function importBooks(workspace, raw) {
  return installBookImport(workspace,prepareBookImport(raw))
}
