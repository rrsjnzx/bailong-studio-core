import {normalizeLibrary,storageKey,legacyKey} from './books.js'
import {browserDocument,cloudDocument,fingerprints,mergeCloudDocuments} from './cloud-document.js'

const storeName='shelf'
const databaseName='bailong-device-shelf'
const marker=storageKey+'.indexed'
const oldSyncKey='bailong-library-cloud.v1'
const currentSyncKey='bailong-library-cloud.v2'
function smallValue(key){try{return localStorage.getItem(key)}catch{return null}}
function syncHashes(key){try{return JSON.parse(smallValue(key))?.hashes}catch{return undefined}}

function openDatabase(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1)
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
function transact(db,mode,operation){
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(storeName,mode)
    const request=operation(transaction.objectStore(storeName))
    transaction.oncomplete=()=>resolve(request.result)
    transaction.onabort=transaction.onerror=()=>reject(transaction.error||request.error||Error('本机数据库未完成保存。'))
  })
}
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),b=>b.toString(16).padStart(2,'0')).join('')

function deviceChapters(shelf){
  const rows=new Map()
  function add(bookId,chapter){
    const key=JSON.stringify([bookId,chapter.id])
    if(!rows.has(key))rows.set(key,chapter)
  }
  for(const book of shelf.books)for(const chapter of book.chapters)add(book.id,chapter)
  for(const row of shelf.archive||[]){
    const item=row.payload?.item
    if(row.kind==='book' && item?.chapters)for(const chapter of item.chapters)add(item.id,chapter)
    if(row.kind==='chapter' && item?.id)add(row.bookId,item)
  }
  return rows
}

function hasReview(chapter){
  return Boolean(chapter?.taskId || chapter?.suggestion || chapter?.detachedReview || chapter?.reviewEdited)
}
function reviewDraft(chapter){
  return {suggestion:chapter.suggestion||'',target:chapter.target||null,instruction:chapter.instruction||'',mode:chapter.mode||'continue'}
}
function restoreDeviceReview(output,modern,legacy){
  if(!legacy)return
  const active=[modern,legacy].filter(hasReview)
  if(!active.length){
    if(legacy.instruction)output.instruction=legacy.instruction
    if(legacy.mode && legacy.mode!=='continue')output.mode=legacy.mode
    return
  }
  let [first,second]=active
  const sameTask=second && first.taskId && first.taskId===second.taskId
  if(sameTask){
    // An unacknowledged author's edit outranks a cached response. Keep both
    // independent edits if they diverged before either side acknowledged them.
    if(first.reviewEdited!==second.reviewEdited ? second.reviewEdited : second.reviewVersion>first.reviewVersion)
      [first,second]=[second,first]
  }else if(second?.taskId && !first.taskId)[first,second]=[second,first]

  Object.assign(output,reviewDraft(first),{taskId:first.taskId||'',reviewVersion:first.reviewVersion??-1,reviewEdited:Boolean(first.reviewEdited)})
  if(sameTask && !output.target)output.target=second.target
  const queue=[],seen=new Set()
  function key(row){return JSON.stringify([row.suggestion,row.target??null,row.instruction??'',row.mode??'continue'])}
  seen.add(key(output))
  function enqueue(row){
    if(!row || seen.has(key(row)))return
    seen.add(key(row));queue.push(row)
  }
  if(second && (!sameTask || first.reviewEdited && second.reviewEdited) && (second.suggestion || second.detachedReview))
    enqueue(reviewDraft(second))
  for(const chapter of active)for(const row of chapter.queuedReviews||[])enqueue(row)
  if(queue.length)output.queuedReviews=queue
  else delete output.queuedReviews
  if(!output.taskId && (first.detachedReview || queue.length))output.detachedReview=true
  else delete output.detachedReview
}

function restoreDeviceReviews(shelf,current,older,copyOrigins){
  const modern=deviceChapters(current),legacy=deviceChapters(older)
  const hasCopy=new Set(copyOrigins.values())
  for(const [key,chapter] of deviceChapters(shelf)){
    const [bookId,chapterId]=JSON.parse(key),original=copyOrigins.get(bookId)
    if(original){
      const source=legacy.get(JSON.stringify([original,chapterId]))
      if(!source)continue
      // The duplicate book has a new ID. It can carry the draft but cannot
      // own a service task that is bound to the original book and chapter.
      restoreDeviceReview(chapter,null,{...source,taskId:'',reviewVersion:-1,reviewEdited:false,detachedReview:Boolean(source.suggestion||source.detachedReview)})
    }else if(!hasCopy.has(bookId)){
      restoreDeviceReview(chapter,modern.get(key),legacy.get(key))
    }
  }
}

export function createShelfCache(){
  let db,large=false,legacyBefore=null,legacyHash='',retireLegacy=false,forkHashes,queued=null,saving=null
  function readLegacy(){return smallValue(storageKey)||smallValue(legacyKey)}
  async function database(){
    if(!db)db=await openDatabase()
    return db
  }
  async function read(){
    const raw=readLegacy()
    let saved
    try{saved=await transact(await database(),'readonly',s=>s.get(storageKey))}
    catch(error){if(smallValue(marker))throw error}
    if(!saved&&smallValue(marker))throw Error('无法读取本机大书架，请重新打开此浏览器。')
    if(!saved)return raw?normalizeLibrary(JSON.parse(raw)):null
    large=true
    legacyHash=saved.legacyHash
    forkHashes=saved.forkHashes
    const shelf=normalizeLibrary(JSON.parse(saved.json))
    if(!raw||await hash(raw)===legacyHash)return shelf
    // An older release may have edited its own cache while this shelf was in IndexedDB.
    // Reconcile those edits against that client's last cloud baseline before retiring its cache.
    const legacy=normalizeLibrary(JSON.parse(raw)),older=cloudDocument(legacy),current=cloudDocument(shelf)
    // The older client may have acknowledged edits after both copies diverged.
    // Use the baseline saved before they diverged as the common ancestor.
    const legacyBase=syncHashes(currentSyncKey)||forkHashes
    if(!syncHashes(oldSyncKey)){
      // A rolled-back client that started offline had no shelf to delete from.
      for(const field of ['books','archive']){
        const present=new Set(older[field].map(row=>row.id))
        older[field].push(...current[field].filter(row=>!present.has(row.id)))
      }
    }
    const [olderHashes,currentHashes]=await Promise.all([fingerprints(older),fingerprints(current)])
    const copyOrigins=new Map()
    const merged=mergeCloudDocuments(older,current,legacyBase,olderHashes,currentHashes,copyOrigins)
    legacyBefore=raw;legacyHash=await hash(raw);retireLegacy=true
    const restored=browserDocument(merged.document,shelf)
    restoreDeviceReviews(restored,shelf,legacy,copyOrigins)
    await write(restored)
    return restored
  }
  async function drain(){
    try{
      const handle=await database()
      if(legacyBefore!==null&&!legacyHash){
        legacyHash=await hash(legacyBefore)
        if(!forkHashes)forkHashes=await fingerprints(cloudDocument(normalizeLibrary(JSON.parse(legacyBefore))))
      }
      while(queued!==null){
        const json=queued
        queued=null
        await transact(handle,'readwrite',s=>s.put({json,legacyHash,forkHashes},storageKey))
        // Remove the old baseline first so an older client can hydrate its shelf
        // without interpreting the empty small cache as an author's deletion.
        if(retireLegacy&&readLegacy()===legacyBefore){
          try{
            localStorage.removeItem(oldSyncKey)
            localStorage.removeItem(storageKey)
            localStorage.removeItem(legacyKey)
            retireLegacy=false;legacyBefore=null
          }catch{/* The durable copy has already committed. */}
        }
        try{localStorage.setItem(marker,'1')}catch{/* IndexedDB can also be discovered without the hint. */}
      }
    }finally{saving=null}
  }
  function write(shelf){
    const json=JSON.stringify(shelf)
    if(!large){
      try{localStorage.setItem(storageKey,json);return}
      catch{legacyBefore=readLegacy();forkHashes=syncHashes(currentSyncKey)||syncHashes(oldSyncKey);retireLegacy=true;large=true}
    }
    queued=json
    if(!saving)saving=drain()
    return saving
  }
  return {read,write}
}
