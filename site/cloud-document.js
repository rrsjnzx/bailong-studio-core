import { normalizeLibrary, selectChapter } from './books.js'

function cloudBook(book) {
  const { title, genre } = book.project
  return {
    version: book.version, example: book.example, project: { title, genre }, modules: book.modules, settings: book.settings,
    records: book.records, id: book.id, chapters: book.chapters.map(chapter => {
      const {id,title,manuscript,scene,muted,suggestion,target,instruction,mode}=chapter
      return {id,title,manuscript,scene,muted,...(chapter.storySequence?{storySequence:chapter.storySequence}:{}),...(chapter.appliedSources?.length?{appliedSources:chapter.appliedSources}:{}),...(chapter.detachedReview ? {detachedReview:true,suggestion,target,instruction,mode,...(chapter.queuedReviews?.length?{queuedReviews:chapter.queuedReviews}:{})} : {})}
    }),
    ...(book.worldbookVersion ? {worldbookVersion:book.worldbookVersion} : {}),
    activeChapter: '', stages: book.stages,
    ...(book.canvas?.nodes.length || book.canvas?.edges.length ? { canvas: book.canvas } : {}),
    ...(book.canvasHistory?.length ? { canvasHistory: book.canvasHistory } : {}),
    ...(book.canvasTextLinks?.imports.length || book.canvasTextLinks?.exports.length ? { canvasTextLinks: book.canvasTextLinks } : {}),
    ...(book.canvasReviewExceptions && Object.keys(book.canvasReviewExceptions).length ? {canvasReviewExceptions:book.canvasReviewExceptions} : {}),
    ...(book.worldRelations?.requests.length ? {worldRelations:book.worldRelations} : {}),
  }
}

export function cloudDocument(workspace) {
  return { version: 2, activeBook: '', books: workspace.books.map(cloudBook), archive: workspace.archive || [] }
}

export function browserDocument(content, previous) {
  const next = normalizeLibrary(content)
  next.activeBook = next.books.some(book => book.id === previous.activeBook) ? previous.activeBook : ''
  const oldById = new Map(previous.books.map(book => [book.id, book]))
  for (const book of next.books) {
    const prior = oldById.get(book.id)
    if (!prior) continue
    const chapters = new Map(prior.chapters.map(chapter => [chapter.id, chapter]))
    for (const chapter of book.chapters) {
      const old = chapters.get(chapter.id)
      if (!old || chapter.detachedReview || old.detachedReview && !old.taskId) continue
      for (const field of ['taskId', 'target', 'suggestion', 'instruction', 'mode','reviewVersion','reviewEdited']) chapter[field] = old[field]
      if (old.taskId && old.reviewConflict) chapter.reviewConflict = true
      // Additional drafts behind a live task stay on this device until the
      // author advances the queue. A detached review follows the shelf instead.
      if (old.taskId && old.queuedReviews?.length) chapter.queuedReviews = structuredClone(old.queuedReviews)
    }
    if (book.chapters.some(chapter => chapter.id === prior.activeChapter)) selectChapter(book, prior.activeChapter)
  }
  return next
}

const encoder = new TextEncoder()
export const shelfByteLimit=10_000_000
const byteSize=value=>encoder.encode(JSON.stringify(value)).length
export function checkBookVersionCapacity(workspace,nextBook){
  const projected={...workspace,books:workspace.books.map(book=>book.id===nextBook.id?nextBook:book)}
  if(byteSize(cloudDocument(projected))>shelfByteLimit)
    throw Error('这个版本会超过整个书架的 10 MB 云端容量。请导出备份或移除较早的作品版本后再试。此次版本操作未写入，原书可继续编辑。')
}
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value))))].map(byte => byte.toString(16).padStart(2, '0')).join('')

export async function fingerprints(document) {
  const result={}
  async function bookFields(book,location,whole){
    const {canvasHistory,...content}=book
    result['content:'+book.id]=canvasHistory||!whole?await hash(content):whole
    result['versions:'+book.id]=(canvasHistory||[]).map(v=>v.id)
    result['place:'+book.id]=location
  }
  await Promise.all([...document.books.map(async book=>{
    const key='book:'+book.id
    result[key]=await hash(book)
    await bookFields(book,key,result[key])
  }),...document.archive.map(async row=>{
    const key='archive:'+row.id
    result[key]=await hash(row)
    const archived=archivedBook(row)
    if(archived)await bookFields(cloudBook(archived),key)
  })])
  return result
}

// Named versions are immutable. Merge their additions and removals independently
// of the manuscript so a pending local version cannot masquerade as a prose edit.
function mergeVersions(left,right,baseIds) {
  const local=new Map((left.canvasHistory||[]).map(v=>[v.id,v]))
  const remote=new Map((right.canvasHistory||[]).map(v=>[v.id,v]))
  const combined=new Map([...remote,...local])
  for(const id of baseIds)if(!remote.has(id)||!local.has(id))combined.delete(id)
  return [...combined.values()].sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id))
}

function withVersions(book,versions){
  const result={...book}
  if(versions.length)result.canvasHistory=versions
  else delete result.canvasHistory
  return result
}

function archivedBook(row){
  const book=row.kind==='book'&&row.payload?.item
  return book?.id&&book.project&&Array.isArray(book.chapters)?book:null
}
function bookLocations(document){
  const rows=new Map(document.books.map(book=>[book.id,{key:'book:'+book.id,book}]))
  for(const row of document.archive){
    const book=archivedBook(row)
    if(!book)continue
    // Legacy shelves may already contain two copies with this ID. Preserve their
    // separate records instead of guessing which move the author intended.
    rows.set(book.id,rows.has(book.id)?null:{key:'archive:'+row.id,book,row})
  }
  return rows
}

function conflictCopy(book,copyOrigins){
  const id=crypto.randomUUID()
  copyOrigins?.set(id,book.id)
  return {...cloudBook(book),worldbookVersion:book.worldbookVersion||{bookId:book.id},id,
    project:{title:book.project.title+'（本机副本）',genre:book.project.genre}}
}

function mapShelvedBooks(document,map) {
  return {...document,books:document.books.map(map),archive:document.archive.map(row=>
    row.kind==='book'&&row.payload?.item?{...row,payload:{...row.payload,item:map(row.payload.item)}}:row)}
}
function shelvedBooks(document){
  return [...document.books,...document.archive.filter(row=>row.kind==='book'&&row.payload?.item).map(row=>row.payload.item)]
}

// Only immutable versions absent from the cloud can be deferred. All book text,
// archive records and previously published versions remain in the submitted document.
export function prepareShelfUpload(document,remote) {
  const pending=[]
  if(byteSize(document)<=shelfByteLimit)return {document,pending}
  const known=new Map()
  for(const book of shelvedBooks(remote)){
    const set=known.get(book.id)||new Set()
    for(const v of book.canvasHistory||[])set.add(v.id)
    known.set(book.id,set)
  }
  const candidates=[],hasHistory=new Set()
  const core=mapShelvedBooks(document,book=>{
    const history=book.canvasHistory||[]
    const keep=history.filter(v=>known.get(book.id)?.has(v.id))
    if(keep.length)hasHistory.add(book)
    if(keep.length===history.length)return book
    const {canvasHistory,...body}=book
    for(const version of history)if(!known.get(book.id)?.has(version.id))candidates.push({book,version})
    return keep.length?{...body,canvasHistory:keep}:body
  })
  let available=shelfByteLimit-byteSize(core)
  if(available<0)throw Error('正文、资料和已上传的版本合计已超过云端书架的 10 MB 容量。请先备份，再整理书架后同步。')
  // Retry older local versions first, but still upload a later one if it fits.
  const deferred=new Map()
  for(const {book,version} of candidates.sort((a,b)=>a.version.at-b.version.at||a.version.id.localeCompare(b.version.id))){
    const cost=byteSize(version)+(hasHistory.has(book)?1:',"canvasHistory":[]'.length)
    if(cost<=available){available-=cost;hasHistory.add(book);continue}
    const ids=deferred.get(book)||new Set()
    ids.add(version.id);deferred.set(book,ids)
    pending.push({bookId:book.id,versionId:version.id})
  }
  const upload=mapShelvedBooks(document,book=>{
    const ids=deferred.get(book)
    if(!ids)return book
    const {canvasHistory,...rest}=book,keep=canvasHistory.filter(v=>!ids.has(v.id))
    return keep.length?{...book,canvasHistory:keep}:rest
  })
  return {document:upload,pending}
}

export function mergeCloudDocuments(local, remote, base, localHashes, remoteHashes, copyOrigins) {
  let conflicts = 0
  const overrides=new Map(),copies=[]
  const rightLocations=bookLocations(remote)
  for(const [id,left] of bookLocations(local)){
    const right=rightLocations.get(id),original=base?.['place:'+id]
    if(!left||!right||!original)continue
    if(left.key===right.key&&(!left.row||localHashes[left.key]===remoteHashes[right.key]||
      localHashes[left.key]===base[left.key]||remoteHashes[right.key]===base[right.key]))continue
    // Moving a whole book changes its shelf key. The version belongs to the book
    // ID and must follow the move in either direction.
    const destination=left.key===right.key||left.key===original?right:right.key===original?left:left.row&&right.row?right:null
    if(!destination)continue
    const localContent=localHashes['content:'+id],remoteContent=remoteHashes['content:'+id],originalContent=base['content:'+id]
    const content=localContent===remoteContent?destination:localContent===originalContent?right:remoteContent===originalContent?left:null
    overrides.set(left.key,null);overrides.set(right.key,null)
    if(!content){
      overrides.set(right.key,right.row||right.book)
      copies.push(conflictCopy(left.book,copyOrigins));conflicts++;continue
    }
    let raw=content.book
    if(destination.row&&content!==destination){
      raw=browserDocument({version:2,books:[cloudBook(raw)],archive:[]},{books:[destination.book]}).books[0]
    }
    const book=withVersions(raw,mergeVersions(left.book,right.book,base['versions:'+id]))
    const row=destination.row
    overrides.set(destination.key,row?{...row,payload:{...row.payload,item:book}}:cloudBook(book))
  }
  function merge(items, otherItems, kind) {
    const localById = new Map(items.map(item => [item.id, item]))
    const remoteById = new Map(otherItems.map(item => [item.id, item]))
    const ids = new Set([...remoteById.keys(), ...localById.keys()])
    const output = []
    for (const id of ids) {
      const key = `${kind}:${id}`
      if(overrides.has(key)){const entry=overrides.get(key);if(entry)output.push(entry);continue}
      const left = localById.get(id)
      const right = remoteById.get(id)
      const original = base?.[key]
      const localHash = localHashes[key]
      const remoteHash = remoteHashes[key]
      if (localHash === remoteHash || localHash === original) { if (right) output.push(right); continue }
      if (remoteHash === original) { if (left) output.push(left); continue }
      if(kind==='book'&&left&&right&&Array.isArray(base?.['versions:'+id])){
        const localContent=localHashes['content:'+id],remoteContent=remoteHashes['content:'+id],originalContent=base['content:'+id]
        const selected=localContent===remoteContent||remoteContent===originalContent?left:localContent===originalContent?right:null
        if(selected){
          output.push(cloudBook(withVersions(selected,mergeVersions(left,right,base['versions:'+id]))));continue
        }
      }
      if (right) output.push(right)
      if (left && kind === 'book') {
        output.push(conflictCopy(left,copyOrigins))
        conflicts += 1
      }
    }
    return output
  }
  return { document: { ...remote, books: [...merge(local.books, remote.books, 'book'),...copies], archive: merge(local.archive, remote.archive, 'archive') }, conflicts }
}
