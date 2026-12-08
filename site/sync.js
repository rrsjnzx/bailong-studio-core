import { cloudDocument, fingerprints, mergeCloudDocuments, prepareShelfUpload } from './cloud-document.js'

const metadataKey = 'bailong-library-cloud.v2'
const previousKey = 'bailong-library-cloud.v1'
const endpoint = '/api/library'
const sameVersion = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function request(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) })
  if (response.status === 401 || response.redirected) throw Error('登录后可同步到 ChatGPT 和 Codex')
  const result = await response.json()
  if (response.status === 409) return { retry: true }
  if (!response.ok) throw Error(result.message || '云端同步暂不可用')
  return result
}

function getMetadata() {
  try { return JSON.parse(localStorage.getItem(metadataKey) || localStorage.getItem(previousKey) || 'null') } catch { return null }
}

export function connectLibrary({ getWorkspace, acceptDocument, needsDocument, status, blocked }) {
  let meta = getMetadata()
  let remote
  let timer
  let busy = false
  let lastAction = 0
  let pending=Array.isArray(meta?.pending)?meta.pending:[]
  let incoming

  function schedule(delay = 800) {
    clearTimeout(timer)
    timer = setTimeout(run, delay)
  }

  function remember() {
    meta = { revision: remote.revision, hashes: remote.hashes, pending }
    try { localStorage.setItem(metadataKey, JSON.stringify(meta)) } catch { /* keep baseline for this session */ }
  }

  // A request can finish while a dialog is open or while the author is typing.
  // Reconcile against the full merged copy, including the local-only versions.
  async function finishIncoming(){
    const packet=incoming
    if(!packet||blocked()){schedule();return false}
    const current=cloudDocument(getWorkspace())
    let merged=packet.full,conflicts=packet.conflicts
    const edited=!sameVersion(packet.local,current)
    const latest=edited?structuredClone(current):current
    if(edited){
      const [latestHashes,fullHashes]=await Promise.all([fingerprints(latest),fingerprints(packet.full)])
      if(blocked()||!sameVersion(latest,cloudDocument(getWorkspace()))){schedule();return false}
      const rebased=mergeCloudDocuments(latest,packet.full,packet.localHashes,latestHashes,fullHashes)
      merged=rebased.document
      conflicts+=rebased.conflicts
    }
    pending=packet.pending
    if(needsDocument?.()||!sameVersion(latest,merged))acceptDocument(merged,conflicts)
    incoming=undefined
    remember()
    if(edited){status('正在同步书库…');schedule();return false}
    status(pending.length?`正文与资料已同步 · ${pending.length} 个作品版本待上传，云端空间足够后自动补传`:
      remote.revision?'书库已同步':'云端书库已就绪')
    return true
  }

  async function run() {
    if (busy) return
    if (blocked() || Date.now() - lastAction < 640) return schedule(800)
    busy = true
    try {
      if(incoming)return await finishIncoming()
      // Use the cached revision only when its full document is still in memory.
      const url = remote?.revision ? `${endpoint}?revision=${encodeURIComponent(remote.revision)}` : endpoint
      const fresh = await request(url)
      if (!fresh.unchanged) remote = { ...fresh, hashes: await fingerprints(fresh.document) }
      // A matching v1 revision is a verified baseline for the new per-book fields.
      if(meta?.revision&&meta.revision===remote.revision)meta={...meta,hashes:remote.hashes}
      if (blocked()) return
      const local = structuredClone(cloudDocument(getWorkspace()))
      const localHashes = await fingerprints(local)
      const { document, conflicts } = mergeCloudDocuments(local, remote.document, meta?.hashes, localHashes, remote.hashes)
      if (blocked() || !sameVersion(local, cloudDocument(getWorkspace()))) return schedule()
      const unchanged=sameVersion(document,remote.document)
      const upload=unchanged?{document,pending:[]}:prepareShelfUpload(document,remote.document)
      if (!unchanged&&!sameVersion(upload.document, remote.document)) {
        status('正在同步书库…')
        const saved = await request(endpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Book-Canvas': '5', 'X-Writing-Workflow':'1','X-Narrative-Studio':'1','X-Canvas-Links':'1' }, body: JSON.stringify({ revision: remote.revision, document:upload.document }) })
        if (saved.retry) { remote = undefined; return schedule(300) }
        remote = { document:upload.document, revision: saved.revision, hashes: await fingerprints(upload.document) }
      }
      incoming={local,localHashes,full:document,conflicts,pending:upload.pending}
      return await finishIncoming()
    } catch (error) {
      status(error instanceof SyntaxError ? '登录后可同步到 ChatGPT 和 Codex' : error instanceof TypeError||error.name==='TimeoutError' ? '云端暂时无法连接，等待重试' : error.message || '云端同步暂不可用')
    } finally {
      busy = false
    }
  }

  setInterval(() => { if (!document.hidden) void run() }, 7500)
  window.addEventListener('focus', () => void run())
  window.addEventListener('online', () => void run())
  queueMicrotask(run)
  return {
    pendingVersion(bookId,versionId){return pending.some(v=>v.bookId===bookId&&v.versionId===versionId)},
    async acknowledgeChapter(change) {
      const prior=remote
      if(incoming||!prior?.revision||prior.revision!==change.baseRevision||!change.revision)return false
      // Replay exactly the two fields the server has committed against this
      // known base. A concurrent remote revision must still go through merge.
      const document=structuredClone(prior.document)
      const chapter=document.books.find(b=>b.id===change.bookId)?.chapters.find(c=>c.id===change.chapterId)
      if(!chapter||chapter.manuscript!==change.previous)return false
      chapter.manuscript=change.manuscript
      chapter.appliedSources=structuredClone(change.appliedSources)
      const hashes=await fingerprints(document)
      if(remote!==prior)return false
      remote={document,hashes,revision:change.revision};remember()
      return true
    },
    changed() {
      lastAction = Date.now()
      status('本机更改等待同步')
      schedule()
    },
    force() { status('正在同步书库…'); if(busy)schedule();else void run() },
    async flush() {
      const until = Date.now() + 20000
      while (Date.now() < until) {
        if (!busy && !blocked()) {
          lastAction = 0
          if(await run()&&remote?.revision)return
        }
        await new Promise(resolve => setTimeout(resolve, 150))
      }
      throw Error('书库尚未同步到云端，请检查连接后重试。')
    },
  }
}
