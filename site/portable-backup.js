import {prepareBookImport,installBookImport,worldbookRevisionSources} from './books.js'
import {cloudDocument,shelfByteLimit} from './cloud-document.js'

const format='bailong-portable-shelf'
const endpoint=params=>'/api/worldbook?'+new URLSearchParams(params)
const fileTypes=['catalog','canon']
const encoder=new TextEncoder()
const digestPattern=/^[a-f0-9]{64}$/u

function ownerBookIds(shelf) {
  return [...new Set([...shelf.books.map(b=>b.id),...(shelf.archive||[]).filter(a=>a.kind==='book').map(a=>a.payload.item.id)])]
}

async function checked(response) {
  if (response.ok && !response.redirected) return response
  const info=await response.json().catch(()=>({}))
  throw Error(info.message || '无法读取云端世界书，请确认已登录并重试。')
}

async function sha256(bytes) {
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}

function base64(bytes) {
  const chunks=[]
  for(let i=0;i<bytes.length;i+=24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return chunks.join('')
}

async function collectSubmittedReviews(shelf,books,request) {
  const byBook=new Map(books.map(book=>[book.id,book]))
  const chapters=books.flatMap(book=>book.chapters.map(chapter=>({book,chapter})))
  for(const row of shelf.archive || []) if(row.kind==='chapter' && byBook.has(row.bookId)) chapters.push({book:byBook.get(row.bookId),chapter:row.payload.item})
  if(!chapters.length) return
  const read=async params=>{
    const response=await request('/api/collaboration'+(params?'?'+new URLSearchParams(params):''))
    if(!response.ok || response.redirected) throw Error('无法读取待审稿，请重新登录或稍后再导出。')
    return response.json()
  }
  const {tasks}=await read()
  const known=new Set(chapters.map(row=>row.chapter.taskId).filter(Boolean)), matched=new Set()
  const submitted=tasks.filter(row=>row.submitted).sort((a,b)=>Number(known.has(b.taskId))-Number(known.has(a.taskId)))
  for(const task of submitted) {
    const matches=task.bookId ? chapters.filter(({book,chapter})=>book.id===task.bookId && chapter.id===task.chapterId)
      : chapters.filter(({book,chapter})=>chapter.taskId===task.taskId || book.project.title+' / '+chapter.title===task.title)
    if(!matches.length) continue
    const chapter=(matches.find(row=>row.chapter.taskId===task.taskId) || (matches.length===1 && matches[0]))?.chapter
    if(!chapter) throw Error('部分旧待审稿对应多项同名书章，请在所属章节打开协作面板核对后再导出。')
    const current=await read({id:task.taskId})
    if(!current.active || !current.submitted) throw Error('导出时待审稿已变化，请重新导出。')
    const localEdit=chapter.taskId===task.taskId && chapter.reviewEdited
    if(localEdit && chapter.reviewVersion!==current.reviewVersion && chapter.suggestion!==current.suggestion) throw Error('待审稿有尚未合并的异地编辑，请核对后再导出。')
    const draft={suggestion:localEdit ? chapter.suggestion : current.suggestion,target:null}
    if(current.target) {
      const target=current.target
      const original=target.promptStart!=null ? (await read({id:task.taskId,original:'1'})).source : null
      const captured=chapter.taskId===task.taskId && chapter.target ? chapter.target.source : chapter.manuscript.slice(target.start,target.end)
      const source=original ?? (await sha256(encoder.encode(captured))===target.digest ? captured : null)
      draft.target=source===null ? null : {...target,source}
    }
    if(matched.has(chapter) || chapter.detachedReview) (chapter.queuedReviews ||= []).push(draft)
    else Object.assign(chapter,draft,{taskId:task.taskId,reviewVersion:current.reviewVersion})
    matched.add(chapter)
  }
}

export async function exportPortableShelf(workspace,request=fetch,pendingVersion=()=>false) {
  const shelf=structuredClone(workspace), worldbooks=[]
  const books=[...shelf.books,...(shelf.archive||[]).filter(a=>a.kind==='book').map(a=>a.payload.item)]
  await collectSubmittedReviews(shelf,books,request)
  for(const work of books) {
    const book=work.id
    const stored=new Map()
    async function collect(binding={}) {
      const params={book,...binding}
      const {worldbook}=await (await checked(await request(endpoint({...params,op:'manifest'})))).json()
      if(!worldbook) return null
      if(!stored.has(worldbook.digest)) {
        const files={}
        for(const file of fileTypes) {
          const info=worldbook.files[file]
          const response=await checked(await request(endpoint({...params,op:'file',file,digest:worldbook.digest})))
          const bytes=new Uint8Array(await response.arrayBuffer())
          if(bytes.byteLength!==info.bytes || await sha256(bytes)!==info.sha256) throw Error('世界书原件校验失败，请重新导出。')
          files[file]={name:info.name,bytes:info.bytes,sha256:info.sha256,data:base64(bytes)}
        }
        stored.set(worldbook.digest,files)
      }
      return worldbook.digest
    }
    const digest=await collect(), versions=[]
    for(const snapshot of work.canvasHistory||[]){
      const ref=snapshot.writing?.worldbookVersion
      if(!ref)continue
      let pinned
      if(!pendingVersion(book,snapshot.id))pinned=await collect({version:snapshot.id})
      else if(ref.digest===null)pinned=null
      else if(stored.has(ref.digest))pinned=ref.digest
      else pinned=await collect({localVersion:ref.digest||'head',storageBook:ref.bookId||book})
      if(ref.digest && pinned!==ref.digest)throw Error('命名版本的原件与记录不符，请重新导出。')
      versions.push({id:snapshot.id,digest:pinned})
    }
    const localSnapshots=(work.canvasHistory||[]).filter(v=>pendingVersion(book,v.id))
    const localRefs=new Set(worldbookRevisionSources({id:book,canvasHistory:localSnapshots}).map(({record,storageBook})=>JSON.stringify([storageBook,record.sourceDigest])))
    for(const {record,storageBook} of worldbookRevisionSources(work,shelf.archive)) {
      if(stored.has(record.sourceDigest))continue
      const binding=localRefs.has(JSON.stringify([storageBook,record.sourceDigest]))?{localVersion:record.sourceDigest,storageBook}:{sourceDigest:record.sourceDigest,storageBook}
      if(await collect(binding)!==record.sourceDigest)throw Error('修订来源原件缺失，请核对后重新导出。')
    }
    const files=stored.get(digest)
    stored.delete(digest)
    worldbooks.push({book,digest,...(files?{files}:{}),...(versions.length?{versions}:{}),...(stored.size?{originals:Object.fromEntries(stored)}:{})})
  }
  return {format,version:1,shelf,worldbooks}
}

export function previewShelfImport(raw) {
  const portable=raw?.format===format
  if(portable && (raw.version!==1 || !Array.isArray(raw.worldbooks))) throw Error('此书架备份版本或原件目录无效。')
  const shelf=portable?raw.shelf:raw
  const prepared=prepareBookImport(shelf)
  const worldbooks=portable?raw.worldbooks:[]
  if(!portable) {
    // A manuscript-only import has a fresh book ID and carries no original files.
    for(const book of [...prepared.books,...prepared.archive.filter(row=>row.kind==='book').map(row=>row.payload.item)]) {
      delete book.worldbookVersion
      for(const {record} of worldbookRevisionSources(book,prepared.archive)) record.sourceBookId=book.id
      for(const snapshot of book.canvasHistory||[]) if(snapshot.writing) delete snapshot.writing.worldbookVersion
    }
  }
  if(portable) {
    const ids=new Set(ownerBookIds(shelf))
    for(const item of worldbooks) {
      if(!item||!ids.delete(item.book)) throw Error('备份的书籍与世界书清单不匹配。')
      const work=[...prepared.books,...prepared.archive.filter(row=>row.kind==='book').map(row=>row.payload.item)].find(row=>row.id===prepared.ids.get(item.book))
      if(!work) throw Error('找不到原件所属作品。')
      work.worldbookVersion={bookId:work.id,digest:item.digest}
      for(const {record} of worldbookRevisionSources(work,prepared.archive)) {
        if(record.sourceDigest!==item.digest && !Object.hasOwn(item.originals || {},record.sourceDigest)) throw Error('书内修订缺少来源原件。')
        record.sourceBookId=work.id
      }
      const snapshots=(work.canvasHistory||[]).filter(row=>row.writing?.worldbookVersion)
      if(!Array.isArray(item.versions||[]) || snapshots.length!==(item.versions||[]).length) throw Error('作品版本缺少原件映射。')
      for(const row of snapshots) {
        const ref=item.versions.find(v=>v.id===row.id)
        if(!ref || (ref.digest!==null && ref.digest!==item.digest && !Object.hasOwn(item.originals||{},ref.digest))) throw Error('作品版本缺少原件。')
        row.writing.worldbookVersion={bookId:work.id,digest:ref.digest}
      }
      const sources=Object.entries(item.originals||{})
      if(item.digest!==null) sources.push([item.digest,item.files])
      for(const [digest,files] of sources) {
        if(!digestPattern.test(digest) || !fileTypes.every(key=>{
          const f=files?.[key]
          return f && typeof f.name==='string' && f.name.trim() && Number.isSafeInteger(f.bytes) && f.bytes>=0 &&
            digestPattern.test(f.sha256) && typeof f.data==='string' && f.data.length===4*Math.ceil(f.bytes/3)
        }) || files.catalog.bytes+files.canon.bytes>20_000_000) throw Error('备份原件缺失或体积不符。')
      }
    }
    if(ids.size) throw Error('部分书籍缺少世界书原件清单。')
  }
  return {portable,prepared,worldbooks,worldbookCount:worldbooks.filter(item=>item.digest).length}
}

export async function restoreShelfFiles(plan,request=fetch) {
  const originals=plan.worldbooks.flatMap(item=>[
    ...(item.digest?[item]:[]),
    ...Object.entries(item.originals||{}).map(([digest,files])=>({book:item.book,digest,files,historical:'1'})),
  ])
  for(const item of originals) {
    for(const key of fileTypes) {
      const f=item.files[key],bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))
      if(bytes.byteLength!==f.bytes || await sha256(bytes)!==f.sha256) throw Error('原件 '+f.name+' 校验失败。')
    }
    const digest=await sha256(encoder.encode(item.files.catalog.sha256+'\n'+item.files.canon.sha256))
    if(digest!==item.digest) throw Error('世界书清单指纹与原件不符。')
  }
  for(const item of originals) {
    const form=new FormData()
    for(const key of fileTypes) {
      const f=item.files[key],bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))
      form.set(key,new Blob([bytes]),f.name)
    }
    const response=await checked(await request(endpoint({book:plan.prepared.ids.get(item.book),op:'restore-files',digest:item.digest,...(item.historical?{historical:item.historical}:{})}),{method:'POST',body:form}))
    if((await response.json()).digest!==item.digest) throw Error('世界书恢复未通过校验。')
  }
}

export function checkShelfCapacity(workspace,plan) {
  const preview={...workspace,books:[...workspace.books],archive:[...(workspace.archive||[])]}
  installBookImport(preview,plan.prepared)
  if(encoder.encode(JSON.stringify(cloudDocument(preview))).length>shelfByteLimit) throw Error('导入副本后书架将超过云端 10 MB 书稿容量。')
}
