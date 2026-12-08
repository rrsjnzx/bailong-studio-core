import { dynamicModules, putStage, reconcileBook, recordStages } from './books.js'

function fail(message) { throw Error(message) }

export function archive(workspace, kind, title, payload, info = {}) {
  const entry = { id: crypto.randomUUID(), kind, title, archivedAt: Date.now(), ...info, payload }
  workspace.archive.push(entry)
  return { id: entry.id, kind, title, archived: true }
}

export function archiveChapter(workspace, book, chapter) {
  const index = book.chapters.indexOf(chapter)
  const stages = Object.fromEntries(dynamicModules.map(key => [key, book.stages[key].filter(stage => stage.chapterId === chapter.id)]))
  book.chapters.splice(index, 1)
  reconcileBook(book)
  return archive(workspace, 'chapter', chapter.title, { item: chapter, index, stages }, { bookId: book.id, bookTitle: book.project.title })
}

export function archiveMaterial(workspace, book, key, record) {
  const list=book.records[key]
  const archiveInfo={bookId:book.id, bookTitle:book.project.title, module:key}
  const index = list.indexOf(record)
  const stages = book.stages[key]?.filter(stage => stage.recordId === record.id) || []
  const mutedAt = book.chapters.filter(chapter => chapter.muted[key].includes(record.id)).map(chapter => chapter.id)
  const linkedChapters = key === 'plots' ? book.chapters.filter(chapter => chapter.scene.volume === record.id || chapter.scene.event === record.id).map(chapter => ({ id: chapter.id, volume: chapter.scene.volume, event: chapter.scene.event })) : []
  const linkedEvents = key === 'plots' ? list.filter(item => item.kind === 'event' && item.parent === record.id).map(item => item.id) : []
  list.splice(index, 1)
  reconcileBook(book)
  return archive(workspace, 'material', record.title, { item: record, index, stages, mutedAt, linkedChapters, linkedEvents }, archiveInfo)
}

export function archiveStage(workspace, book, key, record, chapter) {
  const archiveInfo={bookId:book.id, bookTitle:book.project.title, module:key}
  const stage = book.stages[key].find(item => item.recordId === record.id && item.chapterId === chapter.id)
  if (!stage) fail('该章没有设置此资料的阶段。')
  book.stages[key] = book.stages[key].filter(item => item !== stage)
  return archive(workspace, 'stage', `${record.title} · ${chapter.title}`, { item: stage }, archiveInfo)
}

function restoreStages(workspace,book,key,stages) {
  if(!Array.isArray(stages)) return
  for(const stage of stages) {
    const record=book.records[key].find(row=>row.id===stage.recordId)
    const chapter=book.chapters.find(row=>row.id===stage.chapterId)
    if(record && chapter && !recordStages(book,key,record.id).some(row=>row.chapterId===chapter.id)) {
      putStage(book,key,record,chapter.id,stage)
      continue
    }
    // Either parent can be restored first. Pass its stage to the other
    // parent's archive so it survives normalization, sync and an intervening export.
    const owner=workspace.archive.find(row=>row.bookId===book.id && (
      !chapter && row.kind==='chapter' && row.payload.item?.id===stage.chapterId ||
      !record && row.kind==='material' && row.module===key && row.payload.item?.id===stage.recordId))
    if(owner) {
      const payload=owner.payload
      let list
      if(owner.kind==='chapter') {
        payload.stages ||= {}
        list=payload.stages[key] ||= []
      } else list=payload.stages ||= []
      if(!list.some(row=>row.recordId===stage.recordId && row.chapterId===stage.chapterId)) list.push(stage)
    } else {
      archive(workspace,'stage',(record?.title || stage.recordId)+' · '+(chapter?.title || stage.chapterId),{item:stage},{bookId:book.id,bookTitle:book.project.title,module:key})
    }
  }
}

export function restoreArchived(workspace, entry) {
  const payload = entry.payload
  const item = payload.item
  const pending=new Set()
  if (!item) fail('归档数据缺失，无法恢复。')
  function insert(list) {
    if (list.some(current => current.id === item.id)) fail('已存在相同 ID 的项目，请确认是否已经恢复。')
    list.splice(Number.isInteger(payload.index) ? payload.index : list.length, 0, item)
  }
  if (entry.kind === 'book') insert(workspace.books)
  else {
    const book = workspace.books.find(row=>row.id===entry.bookId) || fail('请先恢复所属书籍。')
    if (entry.kind === 'chapter') {
      // A reference can outlive either parent. Keep its restore intent on
      // the archived material before normalizing the live chapter's links.
      for(const row of workspace.archive.filter(a=>a.kind==='material' && a.bookId===book.id)){
        const p=row.payload, materialId=p.item?.id
        if(item.muted?.[row.module]?.includes(materialId) || row.module==='plots'&&[item.scene?.volume,item.scene?.event].includes(materialId) ||
          payload.stages?.[row.module]?.some(stage=>stage.recordId===materialId))pending.add(row.title)
        if(item.muted?.[row.module]?.includes(materialId) && !(p.mutedAt||=[]).includes(item.id))p.mutedAt.push(item.id)
        if(row.module==='plots' && [item.scene?.volume,item.scene?.event].includes(materialId) &&
          !(p.linkedChapters||=[]).some(c=>c.id===item.id))p.linkedChapters.push({id:item.id,volume:item.scene.volume,event:item.scene.event})
      }
      insert(book.chapters)
      for (const key of dynamicModules) restoreStages(workspace,book,key,payload.stages?.[key])
    } else if (entry.kind === 'material') {
      insert(book.records[entry.module])
      if (dynamicModules.includes(entry.module)) restoreStages(workspace,book,entry.module,payload.stages)
      const archived=workspace.archive.filter(a=>a.bookId===book.id && a.kind==='chapter').map(a=>a.payload.item)
      const archivedPlots=workspace.archive.filter(a=>a.bookId===book.id && a.kind==='material' && a.module==='plots')
      if(entry.module==='plots' && item.kind==='volume'){
        for(const link of payload.linkedChapters||[]){
          const event=archivedPlots.find(a=>a.payload.item.id===link.event)
          if(!event)continue
          const links=event.payload.linkedChapters||=[]
          const saved=links.find(c=>c.id===link.id)
          if(saved)saved.volume=link.volume
          else links.push({...link})
        }
      }
      for (const chapter of [...book.chapters,...archived]) {
        if (payload.mutedAt?.includes(chapter.id) && !chapter.muted[entry.module].includes(item.id)) chapter.muted[entry.module].push(item.id)
        const link = payload.linkedChapters?.find(link => link.id === chapter.id)
        if(archived.includes(chapter)&&(link||payload.mutedAt?.includes(chapter.id)||payload.stages?.some(stage=>stage.chapterId===chapter.id)))pending.add(chapter.title)
        if (link && !chapter.scene.volume && link.volume === item.id) chapter.scene.volume = item.id
        if(link && !chapter.scene.event && book.records.plots.some(e=>e.kind==='event'&&e.id===link.event) &&
          (!chapter.scene.volume||chapter.scene.volume===link.volume))chapter.scene.event=link.event
        if(link?.volume && link.event===item.id){
          const volume=archivedPlots.find(row=>row.payload.item.id===link.volume)
          if(volume && !(volume.payload.linkedChapters||=[]).some(c=>c.id===link.id))volume.payload.linkedChapters.push({...link})
        }
      }
      for (const event of [...book.records.plots,...archivedPlots.map(a=>a.payload.item)].filter(event => payload.linkedEvents?.includes(event.id) && event.kind === 'event' && !event.parent)) event.parent = item.id
      if(entry.module==='plots' && item.kind==='event' && item.parent){
        const archivedVolume=archivedPlots.find(a=>a.payload.item.id===item.parent)
        if(archivedVolume && !(archivedVolume.payload.linkedEvents||=[]).includes(item.id))archivedVolume.payload.linkedEvents.push(item.id)
      }
    } else {
      const record = book.records[entry.module].find(record => record.id === item.recordId)
      if (!record || !book.chapters.some(chapter => chapter.id === item.chapterId)) fail('先恢复阶段所属的条目和章节。')
      if (recordStages(book, entry.module, item.recordId).some(stage => stage.chapterId === item.chapterId)) fail('该章已有新的阶段状态，请先检查它。')
      putStage(book, entry.module, record, item.chapterId, item)
    }
    reconcileBook(book)
  }
  workspace.archive = workspace.archive.filter(item => item.id !== entry.id)
  return { restored:true,kind:entry.kind,title:entry.title,...(pending.size?{pendingDependencies:[...pending],message:'关联内容仍在归档，恢复后自动接回：'+[...pending].join('、')}:{}) }
}

