import { normalizeCanvas } from './canvas-model.js'
import { normalizeCanvasTextLinks } from './canvas-text.js'
import { normalizeNarrativeExceptions } from './canvas-review.js'
import { normalizeWorldRelations } from './world-relations.js'

// The cloud document stores every book together with a 10 MB limit. Reject a
// book that alone exceeds it before changing its history; sync checks the shelf.
const maxBookBytes = 10_000_000
const encoder = new TextEncoder()

function name(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 240) throw new Error('请填写 1 至 240 字的画布版本名称。')
  return value.trim()
}

export function normalizeCanvasHistory(raw) {
  if (raw == null) return []
  if (!Array.isArray(raw)) throw new Error('画布版本记录无效。')
  const seen = new Set()
  return raw.map(item => {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 220 || seen.has(item.id) ||
      !Number.isSafeInteger(item.at) || item.at < 0 || !item.canvas) throw new Error('画布版本记录受损或编号重复。')
    seen.add(item.id)
    const result={ id:item.id, at:item.at, title:name(item.title), canvas:normalizeCanvas(item.canvas) }
    if(item.writing!==undefined) result.writing=checkWriting(item.writing)
    return result
  })
}

const writingFields={worldbookVersion:'导入世界书原件',records:'书内资料',stages:'人物与世界阶段',chapters:'目录、章纲与正文',canvasTextLinks:'图文对应记录',
  canvasReviewExceptions:'创作检查例外',worldRelations:'世界书关系分析与确认记录',modules:'模块开关',settings:'创作设置',project:'书名与题材'}

function checkWriting(writing) {
  if(!writing || typeof writing!=='object' || Array.isArray(writing)) throw Error('作品版本写作资料无效。')
  const result={}
  for(const key of Object.keys(writingFields)) {
    if(writing[key]===undefined) continue
    const data=writing[key]
    if(key==='chapters' ? !Array.isArray(data)||data.some(c=>!c||typeof c.id!=='string') :
      !data||typeof data!=='object'||Array.isArray(data)) throw Error('作品版本的'+writingFields[key]+'无效。')
    if(key==='records' && ['world','characters','plots','skills'].some(k=>!Array.isArray(data[k]))) throw Error('作品版本的书内资料无效。')
    if(key==='canvasTextLinks') result[key]=normalizeCanvasTextLinks(data)
    else if(key==='canvasReviewExceptions') result[key]=normalizeNarrativeExceptions(data)
    else if(key==='worldRelations') result[key]=normalizeWorldRelations(data)
    else result[key]=structuredClone(data)
  }
  return result
}

function writingState(book) {
  const result={}
  for(const key of Object.keys(writingFields)) if(book[key]!==undefined) {
    if(key==='project') result[key]={title:book.project.title||'',genre:book.project.genre||''}
    else if(key==='chapters') result[key]=book.chapters.map(chapter=>{
      const content=Object.fromEntries(['id','title','manuscript','scene','muted','storySequence','appliedSources'].filter(field=>chapter[field]!==undefined).map(field=>[field,chapter[field]]))
      if(chapter.detachedReview) {
        Object.assign(content,{detachedReview:true,suggestion:chapter.suggestion||'',target:chapter.target||null,
          instruction:chapter.instruction||'',mode:chapter.mode||'continue'})
        if(chapter.queuedReviews?.length)content.queuedReviews=chapter.queuedReviews
      }
      if(chapter.id===book.activeChapter && chapter.scene && book.project) {
        content.scene=Object.fromEntries(Object.entries(chapter.scene).map(([field,value])=>[field,book.project[field]??value]))
      }
      return content
    })
    else result[key]=book[key]
  }
  if (book.id) result.worldbookVersion ||= {bookId:book.id}
  return checkWriting(result)
}

function entry(title, book) {
  return { id:crypto.randomUUID(), at:Date.now(), title:name(title), canvas:normalizeCanvas(book.canvas), writing:writingState(book) }
}

function checkCapacity(book, canvas, history, checkShelf) {
  if(checkShelf)return checkShelf({...book,canvas,canvasHistory:history})
  const size = encoder.encode(JSON.stringify({ ...book, canvas, canvasHistory: history })).length
  if (size > maxBookBytes) throw new Error('加入画布版本后，这本书已超过云端书架 10 MB 的容量。请先导出书架备份，再移除不需要的画布版本。')
}

export function createCanvasSnapshot(book, title, checkShelf, {canvasOnly=false}={}) {
  const snapshot = canvasOnly ? {id:crypto.randomUUID(),at:Date.now(),title:name(title),canvas:normalizeCanvas(book.canvas)} : entry(title, book)
  const history = [snapshot, ...normalizeCanvasHistory(book.canvasHistory)]
  checkCapacity(book, book.canvas, history, checkShelf)
  book.canvasHistory = history
  return snapshot
}

function existingSnapshot(book, id) {
  const snapshot = book.canvasHistory?.find(item => item.id === id)
  if (!snapshot) throw new Error('找不到这个画布版本，请刷新后重试。')
  return snapshot
}

function changes(before, after) {
  const older = new Map(before.map(item => [item.id,item]))
  const newer = new Map(after.map(item => [item.id,item]))
  const added = [], removed = [], changed = []
  for (const item of after) {
    const previous = older.get(item.id)
    if (!previous) added.push(item.id)
    else {
      const fields = [...new Set([...Object.keys(previous),...Object.keys(item)])].filter(key => JSON.stringify(item[key]) !== JSON.stringify(previous[key]))
      if (fields.length) changed.push({ id:item.id, fields })
    }
  }
  for (const item of before) if (!newer.has(item.id)) removed.push(item.id)
  return { added, removed, changed }
}

function retainedLinks(links,canvas) {
  if(!links) return undefined
  const ids=new Set(canvas.nodes.map(n=>n.id))
  const imports=links.imports.filter(l=>ids.has(l.rootId)).map(l=>({...l,parts:l.parts.filter(p=>ids.has(p.nodeId))}))
  const exports=links.exports.filter(l=>l.nodeIds.every(id=>ids.has(id)))
  return imports.length || exports.length ? {...links,imports,exports} : undefined
}

// Describe the result of restoring the selected snapshot, in the same
// direction as the action the author is considering.
export function diffCanvasSnapshot(book, id) {
  const current = normalizeCanvas(book.canvas)
  const snapshot=existingSnapshot(book,id),saved = normalizeCanvas(snapshot.canvas)
  const now=writingState(book)
  const writing=snapshot.writing ? Object.keys(writingFields).filter(key=>(key!=='worldbookVersion' || snapshot.writing[key]) && JSON.stringify(now[key])!==JSON.stringify(snapshot.writing[key])).map(key=>writingFields[key]) : []
  if(!snapshot.writing && JSON.stringify(retainedLinks(book.canvasTextLinks,saved))!==JSON.stringify(book.canvasTextLinks)) writing.push('清理已移除卡片的图文对应记录')
  const nodes=changes(current.nodes,saved.nodes),edges=changes(current.edges,saved.edges)
  const details=[]
  const excerpt=value=>{
    const text=typeof value==='string'?value:JSON.stringify(value)??''
    return text.length>360?text.slice(0,360)+'…':text
  }
  function inspect(before,after,delta,label) {
    const old=new Map(before.map(item=>[item.id,item])), next=new Map(after.map(item=>[item.id,item]))
    for(const {id,fields} of delta.changed) for(const field of fields) {
      if(details.length>=80) return
      const a=old.get(id),b=next.get(id)
      details.push({id,label,title:a.title||a.label||b.title||b.label||id,field,before:excerpt(a[field]),after:excerpt(b[field])})
    }
  }
  inspect(current.nodes,saved.nodes,nodes,'卡片')
  inspect(current.edges,saved.edges,edges,'关系')
  if(snapshot.writing) {
    const drafts=(chapters=[])=>chapters.filter(c=>c.detachedReview).map(c=>[c.id,c.suggestion,c.target,c.queuedReviews||[]])
    if(JSON.stringify(drafts(now.chapters))!==JSON.stringify(drafts(snapshot.writing.chapters)))
      writing.push('章节待审稿与候选队列（恢复前另存当前版本）')
    const groups=[['章节',now.chapters,snapshot.writing.chapters],...Object.keys(now.records||snapshot.writing.records||{}).map(k=>['书内资料',now.records?.[k],snapshot.writing.records?.[k]])]
    for(const [label,a=[],b=[]] of groups) {
      if(!Array.isArray(a)||!Array.isArray(b)) continue
      const delta=changes(a,b)
      inspect(a,b,delta,label)
      for(const [list,source,restore] of [[delta.removed,a,false],[delta.added,b,true]]) {
        for(const id of list) {
          if(details.length>=80) break
          const item=source.find(row=>row.id===id),content=excerpt(item.manuscript||item.body||item.title)
          details.push({id,label,title:item.title,field:restore?'恢复条目':'移出条目',before:restore?'':content,after:restore?content:''})
        }
      }
    }
  }
  return {nodes,edges,writing,details,scope:snapshot.writing?'work':'canvas'}
}

export function restoreCanvasSnapshot(book, id, checkShelf) {
  const target = existingSnapshot(book,id)
  const canvas = normalizeCanvas(target.canvas)
  const current = normalizeCanvas(book.canvas)
  const prior = JSON.stringify(current),originalWriting=writingState(book)
  const legacyLinks=target.writing ? undefined : retainedLinks(book.canvasTextLinks,canvas)
  if (prior === JSON.stringify(canvas) && (target.writing ? JSON.stringify(originalWriting)===JSON.stringify(target.writing) :
    JSON.stringify(legacyLinks)===JSON.stringify(book.canvasTextLinks))) return { canvas:current, backupId:null, changed:false }
  const history = normalizeCanvasHistory(book.canvasHistory)
  let backup = history.find(item => JSON.stringify(item.canvas) === prior && JSON.stringify(item.writing)===JSON.stringify(originalWriting))
  if (!backup) {
    backup = entry(('恢复前 · ' + target.title).slice(0,240),book)
    history.unshift(backup)
  }
  const next={...book}
  if(target.writing) {
    const restored=checkWriting(target.writing)
    for (const key of Object.keys(writingFields)) {
      if (key==='worldbookVersion' && !restored[key]) continue
      if (restored[key]===undefined) delete next[key]
      else next[key]=restored[key]
    }
    if (Array.isArray(next.chapters)) {
      const priorChapters=new Map((book.chapters||[]).map(c=>[c.id,c]))
      next.chapters=next.chapters.map(c=>{
        const old=priorChapters.get(c.id)
        const blank={suggestion:'',instruction:'',taskId:'',target:null,mode:'continue',reviewVersion:-1,reviewEdited:false}
        if(c.detachedReview)return {...blank,...c}
        const review=old?Object.fromEntries(Object.keys(blank).map(key=>[key,old[key]??blank[key]])):blank
        if(old?.detachedReview){
          const guarded=target=>target&&old.manuscript!==c.manuscript?{...target,needsReview:true}:target
          return {...review,...c,detachedReview:true,target:guarded(old.target),...(old.queuedReviews?.length?
            {queuedReviews:old.queuedReviews.map(q=>({...q,target:guarded(q.target)}))}:{})}
        }
        return {...(old && old.manuscript===c.manuscript ? review : blank),...c}
      })
      if(book.project) {
        const active=next.chapters.find(c=>c.id===book.activeChapter)||next.chapters[0]
        next.activeChapter=active?.id||''
        next.project={...book.project,...restored.project,...active?.scene}
      }
    }
  } else if(legacyLinks) next.canvasTextLinks=legacyLinks
  else delete next.canvasTextLinks
  checkCapacity(next,canvas,history,checkShelf)
  for(const key of Object.keys(writingFields)) if(!(key in next)) delete book[key]
  Object.assign(book,next)
  book.canvasHistory = history
  book.canvas = canvas
  return { canvas, backupId:backup.id, changed:true }
}

export function removeCanvasSnapshot(book, id) {
  const snapshot = existingSnapshot(book,id)
  book.canvasHistory = book.canvasHistory.filter(item => item.id !== id)
  return snapshot
}
