import { getWritingTask, readTaskSource, recoverLegacyTask, submitWritingTask, taskFields, taskPattern, writingApi } from './writing-tasks.mjs'
import { LibraryError, maxLibraryBytes, readLibrary, saveLibrary, validatedDocument } from './cloud-store.mjs'
import { assembleWritingContext, libraryTools, runLibraryTool, selectionKey, valid } from './workspace-tools.mjs'
import { worldRelationHttp } from './world-relations-tools.mjs'
import { executorHttp } from './executor-service.mjs'
import { authorPreferencesHttp } from './author-preferences.mjs'
import { bookReadersHttp } from './book-readers.mjs'
import { dropsNarrativeFields, dropsCanvasLinkFields } from './narrative-compat.mjs'
import { narrativeTools, runNarrativeTool } from './narrative-tools.mjs'
import { worldReferenceHttp } from './world-references.mjs'
import { worldProjectsHttp, runWorldProjectTool } from './world-projects.mjs'
import { worldProjectTools } from './site/world-project-contract.js'
import { worldDesignHttp, runWorldDesignTool, worldDesignTools } from './world-design.mjs'
import { reviewTools, runManuscriptReview } from './quality-review.mjs'
import { outlineTool, outlineSession } from './outline-session.mjs'
import {writingModeCall,writingModesHttp} from './writing-modes.mjs'
import {writingModeTools} from './site/writing-mode-contract.js'
import { authoringGuideEntry, authoringGuideTool, authoringInstructions, getAuthoringGuide } from './site/ai-guide.js'
import { worldbookRevisionSources } from './site/books.js'
import { loadWorldbook, readWorldbookEntry, readWorldbookEvidence, saveWorldbook, searchWorldbook, worldbookFile, worldbookStats } from './worldbook.mjs'

const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const maxBytes = 220_000
const json = (data, status = 200) => Response.json(data, { status, headers: noStore })

export async function readJson(request, limit = maxBytes, oversized = null) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) { await reader.cancel(); return oversized }
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export const authoringTools = [
  ...narrativeTools,
  ...worldProjectTools,
  ...worldDesignTools,
  ...writingModeTools,
  authoringGuideTool,
  ...reviewTools,
  outlineTool,
  ...libraryTools,
  { name: 'get_writing_task', title: '读取白龙书屋章节写作任务', description: '读取作者发出的章节任务（多任务时按编号选取，按 nextOffset 分页读全提示、按 pendingReads 补读已批准的原文）、正文、已启用资料和具体写作要求。用户请你处理白龙书屋写作任务时先调用此工具。草拟正文后使用 submit_writing_suggestion 回传给作者审阅。', inputSchema: { type: 'object', properties: taskFields, additionalProperties: false }, annotations: { readOnlyHint: true, untrustedContentHint: true } },
  { name: 'read_writing_task_source', title:'补读本次任务已确认的世界书原文', description:'用 get_writing_task 返回的 pendingReads 及 taskId、entryId、offset 逐段补读到末尾，再回传建议。', inputSchema:{type:'object',properties:{taskId:{type:'string'},entryId:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:20000}},required:['taskId','entryId','offset'],additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true} },
  { name: 'submit_writing_suggestion', title: '将待审正文送回白龙书屋', description: '将符合本次要求的正文送回待审区。Codex 独立写作由领取的新聊天携带 writerKey 回稿。', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, writerKey:{type:'string'}, suggestion: { type: 'string', minLength: 1, maxLength: 120000 } }, required: ['taskId', 'suggestion'], additionalProperties: false }, annotations: { destructiveHint: false, idempotentHint: true } },
]

async function mcp(request, db, user, bucket) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const input = await readJson(request,user ? maxLibraryBytes : maxBytes)
  const id = input?.id ?? null
  const result = value => json({ jsonrpc: '2.0', id, result: value })
  const error = (code, message) => json({ jsonrpc: '2.0', id, error: { code, message } })
  const message = (text, isError = false) => result({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) })
  if (input?.jsonrpc !== '2.0' || typeof input.method !== 'string') return error(-32600, 'Invalid request')
  if (input.method === 'server/discover') return result({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} }, instructions: authoringInstructions })
  if (input.method === 'tools/list') return result({ tools: authoringTools })
  if (input.method !== 'tools/call') return error(-32601, 'Method not found')
  if (!user) return message('请使用已授权的书屋连接。', true)
  const { name, arguments: args } = input.params || {}
  const fallback = authoringGuideEntry.fallback
  const readGuideEntry = name === fallback.tool && args?.section === fallback.arguments.section && args?.item === fallback.arguments.item
  if (name === authoringGuideTool.name || readGuideEntry) {
    try {
      const guide = getAuthoringGuide(readGuideEntry ? {} : args)
      return result({ content: [{type:'text', text:JSON.stringify(guide)}], structuredContent:guide })
    }
    catch (cause) { return message(cause.message, true) }
  }
  if (!db) return message('协作存储暂时不可用。', true)
  if(name==='read_book'&&args?.section==='overview'&&['canvas-links','world-navigation'].includes(args.item)){
    try{
      const options=JSON.parse(args.query||'{}')
      if(!options||typeof options!=='object'||Array.isArray(options))return message('query 应是包含检索参数的 JSON 对象。',true)
      const pagination={...(args.offset!=null?{offset:args.offset}:{}),...(args.limit!=null?{limit:args.limit}:{})}
      const data=args.item==='canvas-links'
        ? await runLibraryTool(libraryTools.find(t=>t.name==='read_canvas'),{...options,book:args.book,view:'links',...pagination},db,user,bucket)
        : await runWorldProjectTool('read_world_project',{...options,projectId:args.book,...pagination},db,user)
      return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
    }catch(cause){
      if(cause instanceof SyntaxError)return message('query 不是有效的 JSON 对象。',true)
      if(cause instanceof LibraryError)return message(cause.message,true)
      throw cause
    }
  }
  const wrappedStoryEdit=name==='edit_canvas'&&Array.isArray(args?.operations)&&args.operations.some(op=>op?.kind==='bailong.story-edit.v1')
  const cachedStoryTool=wrappedStoryEdit?'edit_story_record':name==='read_book' && (
    args?.section==='overview' && args.item==='story-structure' ? 'read_story_structure' :
    args?.section==='chapter' && args.item==='chapter-sources' ? 'trace_chapter_sources' : null)
  if(cachedStoryTool||narrativeTools.some(tool=>tool.name===name)){
    try{
      let parameters=args??{}
      if(wrappedStoryEdit){
        const op=args.operations[0]
        if(args.operations.length!==1||op.op!=='upsert_node'||args.intent!=='author_edit'||typeof op.body!=='string'||Object.keys(op).some(k=>!['op','kind','body'].includes(k)))return message('结构化叙事编辑需独立预览，以作者编辑方式提交。',true)
        let payload
        try{payload=JSON.parse(op.body)}catch{return message('叙事记录正文必须是 JSON 对象。',true)}
        if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).some(k=>!['record','authorConfirmed','previewKey'].includes(k)))return message('结构化叙事编辑参数无效。',true)
        parameters={...payload,bookId:args.book,mode:args.mode,...(args.ifRevision?{ifRevision:args.ifRevision}:{})}
      }else if(cachedStoryTool){
        let options
        try{options=JSON.parse(args.query||'{}')}catch{return message('query 应为叙事筛选参数的 JSON 对象。',true)}
        if(!options||typeof options!=='object'||Array.isArray(options))return message('请将叙事筛选参数作为 JSON 对象提供。',true)
        parameters={...(cachedStoryTool==='read_story_structure'?{scope:'registry'}:{}),...options,bookId:args.book}
        if(args.chapter!==undefined)parameters.chapterId=args.chapter
        if(args.offset!==undefined)parameters.offset=args.offset
        if(args.limit!==undefined)parameters.limit=args.limit
      }
      const data=await runNarrativeTool(cachedStoryTool||name,parameters,db,user,bucket)
      return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
    }catch(cause){if(cause instanceof LibraryError)return message(cause.message,true);throw cause}
  }
  if (name==='read_book' && args?.section==='overview' && args.item==='world-projects') {
    try {
      const data=args.book
        ? await runWorldProjectTool('read_world_project',{projectId:args.book,scope:'summary'},db,user)
        : await runWorldProjectTool('list_world_projects',{offset:args.offset??0,limit:Math.min(args.limit??50,100)},db,user)
      return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
    } catch (cause) {
      if(cause instanceof LibraryError)return message(cause.message,true)
      throw cause
    }
  }
  const worldTool = worldProjectTools.some(tool => tool.name === name) ? runWorldProjectTool
    : worldDesignTools.some(tool => tool.name === name) ? runWorldDesignTool : null
  if (worldTool) {
    try {
      const data = await worldTool(name, args ?? {}, db, user)
      return result({content:[{type:'text',text:JSON.stringify(data)}], structuredContent:data})
    } catch (cause) {
      if (cause instanceof LibraryError) return message(cause.message,true)
      throw cause
    }
  }
  if(name==='read_book' && args?.section==='overview' && args.item==='writing-modes'){
    const data=await writingModeCall('get_writing_modes',{},db,user)
    return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
  }
  if(writingModeTools.some(tool=>tool.name===name)){
    try{
      const data=await writingModeCall(name,args??{},db,user,bucket)
      return result({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
    }catch(cause){if(cause instanceof LibraryError)return message(cause.message,true);throw cause}
  }
  if(name===outlineTool.name){
    try {return message(JSON.stringify(await outlineSession('read',args,db,bucket,user)))}
    catch(cause){if(cause instanceof LibraryError)return message(cause.message,true);throw cause}
  }
  if(name==='read_book' && args?.section==='chapter' && args.item==='quality-review') {
    try { return message(JSON.stringify(await runManuscriptReview('review_manuscript',{book:args.book,chapter:args.chapter,...(args.query?{reviewKey:args.query}:{}),offset:args.offset??0,limit:Math.min(args.limit??8000,16000)},db,bucket,user))) }
    catch(cause) { if(cause instanceof LibraryError) return message(cause.message,true); throw cause }
  }
  if (reviewTools.some(tool => tool.name === name)) {
    try { return message(JSON.stringify(await runManuscriptReview(name, args, db, bucket, user))) }
    catch (cause) { if (cause instanceof LibraryError) return message(cause.message, true); throw cause }
  }
  if (['get_writing_task','read_writing_task_source','submit_writing_suggestion'].includes(name)) {
    try {
      await recoverLegacyTask(db,user)
      if (name === 'get_writing_task') return message(JSON.stringify(await getWritingTask(db,user,args ?? {},bucket)))
      if (name === 'read_writing_task_source') return message(JSON.stringify(await readTaskSource(db,user,bucket,args ?? {})))
      await submitWritingTask(db,user,args?.taskId,args?.suggestion,bucket,null,args?.writerKey)
      return message('建议已送达白龙书屋的待审稿区。')
    } catch (e) {
      if (e instanceof LibraryError) return message(e.message,true)
      throw e
    }
  }
  const definition = libraryTools.find(tool => tool.name === name)
  if (definition) {
    try {
      return message(JSON.stringify(await runLibraryTool(definition, args ?? {}, db, user, bucket)))
    } catch (cause) {
      if (cause instanceof LibraryError) return message(cause.message, true)
      return message('书库暂时无法访问，请稍后重试。', true)
    }
  }
  return error(-32602, 'Unknown tool')
}

function usesNewWritingFields(document,books) {
  const extendedWorld=entry=>Boolean(entry?.sourceId || entry?.aliases || entry?.tags)
  const extendedChapter=chapter=>Boolean(chapter?.detachedReview || chapter?.queuedReviews?.length)
  const extendedGraph=graph=>graph?.nodes?.some(n=>n.visualGroup || n.missingPrerequisites?.length ||
    Object.values(n.layouts || {}).some(side=>side.visualGroup))
  const extendedBook=book=>book?.records?.world?.some(extendedWorld) || book?.chapters?.some(extendedChapter) || extendedGraph(book?.canvas)
  return books.some(book=>extendedBook(book) || book.canvasHistory?.some(snapshot=>extendedGraph(snapshot.canvas) || extendedBook(snapshot.writing))) ||
    document.archive?.some(row=>row.kind==='chapter' && extendedChapter(row.payload?.item) ||
      row.kind==='material' && row.module==='world' && extendedWorld(row.payload?.item))
}

async function libraryApi(request, db, user, url) {
  if (!user) return json({ message: '请先连接书屋。' }, 401)
  if (!db) return json({ message: '云端书库暂不可用。' }, 503)
  if (request.method === 'GET') return json(await readLibrary(db, user, url.searchParams.get('revision')))
  if (request.method !== 'PUT') return json({ message: '请求不存在。' }, 405)
  if (request.headers.get('origin') !== url.origin) return json({ message: '请在白龙书屋页面内同步。' }, 403)
  const overLimit=Symbol()
  const data = await readJson(request, maxLibraryBytes + 1000, overLimit)
  if(data===overLimit)return json({message:'书架超出 10 MB。请先导出备份，再在作品版本中移除旧版本后重试同步。'},413)
  if (!data || (data.revision !== null && (typeof data.revision !== 'string' || !taskPattern.test(data.revision)))) return json({ message: '同步请求无效。' }, 400)
  const clientVersion=request.headers.get('X-Book-Canvas')
  const readsCanvasLinks=request.headers.get('X-Canvas-Links')==='1'
  if (!readsCanvasLinks || clientVersion!=='5' || request.headers.get('X-Writing-Workflow')!=='1' || request.headers.get('X-Narrative-Studio')!=='1') {
    const current = await readLibrary(db, user)
    if(!readsCanvasLinks && data.document && dropsCanvasLinkFields(current.document,data.document))return json({message:'本书已有画布来源或阶段定位，请刷新白龙书屋后同步。'},426)
    if (data.document && request.headers.get('X-Narrative-Studio')!=='1' && dropsNarrativeFields(current.document,data.document)) return json({message:'书中已有叙事标注或世界书引用，请刷新到新版后继续同步。'},426)
    const books=[...current.document.books,...(current.document.archive||[]).filter(i=>i.kind==='book').map(i=>i.payload.item)]
    const hasSkillStage = book => book?.records?.skills?.some(skill => skill.workflowStage)
    if(request.headers.get('X-Writing-Workflow')!=='1' && (books.some(b=>hasSkillStage(b) || b.canvasHistory?.some(s=>hasSkillStage(s.writing))) || current.document.archive?.some(row=>row.module==='skills' && row.payload?.item?.workflowStage))) return json({message:'本书已指定写作 Skill 的生效阶段，请刷新书屋再同步。'},426)
    const newer=books.some(b=>b.canvasHistory?.some(s=>s.writing) || b.canvasTextLinks?.exports?.some(l=>l.sections) ||
      b.canvas?.nodes?.some(n=>n.locked || Object.values(n.layouts||{}).some(side=>'locked' in side)))
    const canvas=books.some(b=>b.canvas || b.canvasHistory?.length || b.canvasTextLinks || b.canvasReviewExceptions)
    const hasArc = canvas => [...canvas?.nodes || [], ...canvas?.edges || []].some(item=>item.arc)
    const currentFeatures = books.some(b=>b.worldRelations || hasArc(b.canvas) || b.canvasHistory?.some(s=>s.writing?.worldRelations || hasArc(s.canvas)))
    const upcoming=[...(data.document?.books||[]),...(data.document?.archive||[]).filter(i=>i.kind==='book').map(i=>i.payload?.item)].filter(Boolean)
    const droppedSource=books.some(book=>{
      const next=upcoming.find(row=>row.id===book.id)
      if(!next) return false
      return book.worldbookVersion && !next.worldbookVersion || book.canvasHistory?.some(s=>s.writing?.worldbookVersion && next.canvasHistory?.some(n=>n.id===s.id && !n.writing?.worldbookVersion))
    })
    if(clientVersion!=='5' && (usesNewWritingFields(current.document,books) || clientVersion!=='4' && (droppedSource || clientVersion!=='3' && (currentFeatures || clientVersion!=='2' && (newer || clientVersion!=='1' && canvas))))) return json({ message: '书中有新版画布与作品资料，请刷新白龙书屋后继续同步。' }, 426)
  }
  try {
    const document = validatedDocument(data.document)
    return json({ revision: await saveLibrary(db, user, data.revision, document) })
  } catch (cause) {
    if (cause instanceof LibraryError) return json({ message: cause.message }, cause.status)
    throw cause
  }
}

function pageValue(value, defaultValue, max) {
  const n = value === null ? defaultValue : Number(value)
  return Number.isSafeInteger(n) && n >= 0 ? Math.min(n, max) : defaultValue
}

async function worldbookForm(request) {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) throw new LibraryError('请选择两个世界书文件。')
  if (Number(request.headers.get('content-length')) > 20_040_000) throw new LibraryError('文件总量超过 20 MB。', 413)
  try { return await request.formData() } catch { throw new LibraryError('无法读取上传的两个文件。') }
}

async function worldbookApi(request, env, user, url) {
  if (!user) return json({ message: '请先连接书屋。' }, 401)
  if (!env.DB || !env.BUCKET) return json({ message: '世界书档案暂不可用。' }, 503)
  const params = url.searchParams
  const op = params.get('op')
  const { document, revision } = await readLibrary(env.DB, user)
  const bookId=params.get('book')
  const archived=document.archive?.find(item=>item.kind==='book' && item.payload?.item?.id===bookId)
  const active=document.books.find(item=>item.id===bookId)
  if(op==='restore-files' && request.method==='POST') {
    if(request.headers.get('origin')!==url.origin) return json({message:'请在白龙书屋内导入备份。'},403)
    if(!taskPattern.test(bookId||'') || !/^[a-f0-9]{64}$/u.test(params.get('digest')||'')) return json({message:'备份原件识别信息无效。'},400)
    if(active || archived) return json({message:'恢复位置已被书籍占用，请重新选择备份。'},409)
    return json(await saveWorldbook(env.BUCKET,user,bookId,await worldbookForm(request),params.get('digest'),params.get('historical')==='1'))
  }
  const book=active || (request.method==='GET' && ['manifest','file'].includes(op) && archived?.payload.item)
  if (!book) return json({ message: '找不到此书，或书籍还未同步。' }, 404)
  if (op==='relations') return worldRelationHttp(request,env,user,url)
  const bucket = env.BUCKET
  if (request.method === 'POST') {
    if (request.headers.get('origin') !== url.origin) return json({ message: '请在白龙书屋页面内提交。' }, 403)
    if(op==='evidence')return json(await readWorldbookEvidence(bucket,user,book.id,await loadWorldbook(bucket,user,book),await readJson(request,32000)))
    if (op === 'context') {
      const chapter = book.chapters.find(item => item.id === params.get('chapter'))
      const input = await readJson(request, maxLibraryBytes)
      if (!input || !chapter) return json({ message: '找不到章节，或章前要求过长。' }, 400)
      const scene = { ...chapter.scene }
      for (const key of ['scene', 'region', 'keywords', 'brief']) {
        if (typeof input.scene?.[key] === 'string') scene[key] = input.scene[key]
      }
      const instruction = typeof input.instruction === 'string' ? input.instruction : ''
      const localMuted = Array.isArray(input.muted) ? input.muted.filter(id => typeof id === 'string') : chapter.muted?.world
      const localChapter = { ...chapter, scene, muted: { ...chapter.muted, world: localMuted } }
      const localBook = input.worldEnabled === false ? { ...book, modules: { ...book.modules, world: false } } : book
      const approval = input.worldbookApproval
      const canvasSelection = input.canvasSelection
      if (canvasSelection !== undefined && (!Array.isArray(canvasSelection) || canvasSelection.length > 40 || canvasSelection.some(id => typeof id !== 'string' || !id || id.length > 220))) {
        return json({ message: '画布选区无效，请重新选择。' }, 400)
      }
      if (approval !== undefined && (typeof approval?.key !== 'string' || !Array.isArray(approval.enabled)
        || approval.enabled.some(id => typeof id !== 'string'))) {
        return json({ message: '世界书选择格式无效，请重新确认。' }, 400)
      }
      const workflow = Object.fromEntries(['taskType','location','viewpoint','sceneGoal','characters','authorDecision','resolutions','requiredSources','sourceRequests','reviewOffset','reviewLimit'].filter(key=>input[key]!==undefined).map(key=>[key,input[key]]))
      const sceneArgs = {
        ...workflow, instruction, storyYear: Number.isSafeInteger(input.storyYear) ? input.storyYear : undefined,
        worldbookApproval: approval, canvasSelection,contextOffset:input.contextOffset,contextKey:input.contextKey,
      }
      const schema=libraryTools.find(tool=>tool.name==='read_writing_context').inputSchema
      const args=Object.fromEntries(Object.entries({...sceneArgs,book:book.id,chapter:chapter.id}).filter(([,value])=>value!==undefined))
      if(!valid(args,schema))return json({message:'取材字段或分页位置无效，请核对本次输入。'},400)
      return json({revision,...await assembleWritingContext(localBook, localChapter, sceneArgs, { bucket, user, revision })})
    }
    if (op) return json({ message: '请求不存在。' }, 400)
    const info=await saveWorldbook(bucket,user,book.id,await worldbookForm(request),undefined,true)
    book.worldbookVersion={bookId:book.id,digest:info.digest}
    await saveLibrary(env.DB,user,revision,document)
    return json({...info,worldbookVersion:book.worldbookVersion})
  }
  if (request.method !== 'GET') return json({ message: '请求不存在。' }, 405)
  let versionBook=book
  if(params.has('localVersion')){
    const digest=params.get('localVersion'),storageBook=params.get('storageBook')
    const sources=[book.id,book.worldbookVersion?.bookId,...(book.canvasHistory||[]).map(v=>v.writing?.worldbookVersion?.bookId),...worldbookRevisionSources(book,document.archive).map(ref=>ref.storageBook)]
    if(!['manifest','file'].includes(op)||params.has('version')||params.has('sourceDigest')||params.has('revisionOf')||
      !sources.includes(storageBook)||!storageBook||(digest!=='head'&&!/^[a-f0-9]{64}$/u.test(digest)))return json({message:'无法核对本机版本的原件来源。'},404)
    versionBook={...book,worldbookVersion:{bookId:storageBook,...(digest==='head'?{}:{digest})}}
  }
  if(params.has('sourceDigest')) {
    const digest=params.get('sourceDigest'), storageBook=params.get('storageBook')
    if(!['manifest','file'].includes(op) || params.has('version') || !worldbookRevisionSources(book,document.archive).some(ref=>ref.storageBook===storageBook && ref.record.sourceDigest===digest)) {
      return json({message:'此书没有引用指定的修订原件。'},404)
    }
    versionBook={...book,worldbookVersion:{bookId:storageBook,digest}}
  }
  if(params.has('revisionOf')) {
    const source=book.records.world.find(row=>row.id===params.get('revisionOf') && row.sourceId===params.get('id'))
    if(op!=='entry' || !source?.sourceDigest) return json({message:'找不到这条修订的来源记录。'},404)
    versionBook={...book,worldbookVersion:{bookId:source.sourceBookId || book.id,digest:source.sourceDigest}}
  }
  if(params.has('version')) {
    const snapshot=book.canvasHistory?.find(item=>item.id===params.get('version'))
    if(!['manifest','file'].includes(op) || !snapshot?.writing?.worldbookVersion) return json({message:'没有此版本的原件记录。'},404)
    versionBook={...book,worldbookVersion:snapshot.writing.worldbookVersion}
  }
  const index = await loadWorldbook(bucket,user,versionBook)
  if(op==='manifest') return json({worldbook:worldbookStats(index)})
  if (op === 'file') {
    if(params.has('digest') && index?.digest!==params.get('digest')) return json({message:'导出期间世界书已更新，请再次导出。'},409)
    const file = await worldbookFile(bucket, user, book.id, index, params.get('file'))
    return new Response(file.body, { headers: { ...noStore, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` } })
  }
  if (op === 'entry') return json({...await readWorldbookEntry(bucket, user, book.id, index, params.get('id'), pageValue(params.get('offset'), 0, 20_000_000)),sourceDigest:index.digest,sourceBookId:index.storageBook})
  if (!index) return json({ worldbook: null, total: 0, items: [] })
  return json({
    worldbook: worldbookStats(index),
    ...await searchWorldbook(bucket, user, book.id, index, params.get('q')?.slice(0, 240), params.get('kind'), pageValue(params.get('offset'), 0, 50000)),
  })
}

export function createWorker(assets) {
  return { async fetch(request, env = {}) {
    const url = new URL(request.url)
    if (url.pathname === '/api/ai-guide') {
      if (request.method !== 'GET') return new Response(null, {status:405, headers:{Allow:'GET'}})
      try { return json(getAuthoringGuide(Object.fromEntries(url.searchParams))) }
      catch (cause) { return json({message:cause.message},400) }
    }
    if (['/mcp','/api/author-preferences','/api/book-readers','/api/executors','/api/world-references','/api/world-projects','/api/world-design','/api/writing-modes', '/api/collaboration', '/api/library', '/api/worldbook','/api/canvas-selection','/api/manuscript-review','/api/outline-session'].includes(url.pathname)) {
      const user = env.AUTHOR_ID
      try {
        if(url.pathname==='/api/world-projects')return await worldProjectsHttp(request,env.DB,user,url,readJson,json,env.BUCKET)
        if(url.pathname==='/api/executors')return await executorHttp(request,env.DB,user,url,readJson,json,env.BUCKET)
        if(url.pathname==='/api/book-readers')return await bookReadersHttp(request,env.DB,user,url,readJson,json)
        if(url.pathname==='/api/author-preferences')return await authorPreferencesHttp(request,env.DB,user,url,readJson,json)
        if(url.pathname==='/api/world-references')return await worldReferenceHttp(request,env,user,url,readJson,json)
        if(url.pathname==='/api/world-design')return await worldDesignHttp(request,env.DB,user,url,readJson,json)
        if(url.pathname==='/api/writing-modes')return await writingModesHttp(request,env.DB,user,url,readJson,json,env.BUCKET)
        if(url.pathname==='/api/outline-session') {
          if(!user)return json({message:'请先登录白龙书屋。'},401)
          if(!env.DB || !env.BUCKET)return json({message:'构思资料暂不可用。'},503)
          if(request.method==='POST'){
            if(request.headers.get('origin')!==url.origin)return json({message:'请在本书屋确认构思资料。'},403)
            return json(await outlineSession('create',await readJson(request,maxLibraryBytes),env.DB,env.BUCKET,user))
          }
          if(request.method!=='GET')return json({message:'请求方式无效。'},405)
          const args=Object.fromEntries(url.searchParams)
          for(const field of ['offset','limit'])if(Object.hasOwn(args,field))args[field]=Number(args[field])
          return json(await outlineSession('read',args,env.DB,env.BUCKET,user))
        }
        if (url.pathname === '/api/manuscript-review') {
          if (!user) return json({message:'请先登录白龙书屋。'},401)
          if (!env.DB) return json({message:'书库暂不可用。'},503)
          if (request.method !== 'POST') return json({message:'请提交复检范围。'},405)
          if (request.headers.get('origin') !== url.origin) return json({message:'请在本书屋发起复检。'},403)
          const data = await readJson(request,maxLibraryBytes)
          const { action, ...args } = data || {}
          if (action !== undefined && !['request','submit'].includes(action)) return json({message:'复检操作无效。'},400)
          const operation={request:'request',submit:'submit_manuscript_review'}[action] || 'review_manuscript'
          return json(await runManuscriptReview(operation,args,env.DB,env.BUCKET,user))
        }
        if(url.pathname==='/api/canvas-selection') {
          if(!user) return json({message:'请先登录。'},401)
          if(request.method!=='PUT' || request.headers.get('origin')!==url.origin) return json({message:'请在站内选择卡片。'},403)
          const book=url.searchParams.get('book'),data=await readJson(request,1_500_000)
          if(!data || !Array.isArray(data.ids) || data.ids.length>5000 || data.ids.some(id=>typeof id!=='string'||!id||id.length>220)) return json({message:'选区格式无效。'},400)
          const {document}=await readLibrary(env.DB,user)
          if(!document.books.some(row=>row.id===book)) return json({message:'请先同步本书。'},404)
          await env.BUCKET.put(selectionKey(user,book),JSON.stringify({ids:[...new Set(data.ids)],at:Date.now()}))
          return json({saved:true})
        }
        if (url.pathname === '/api/library') return await libraryApi(request, env.DB, user, url)
        if (url.pathname === '/api/worldbook') return await worldbookApi(request, env, user, url)
        return await (url.pathname === '/mcp' ? mcp(request, env.DB, user, env.BUCKET) : writingApi(request, env.DB, user, url,readJson,json,env.BUCKET))
      } catch (error) {
        if (error instanceof LibraryError) return json({ message: error.message }, error.status)
        return json({ message: '协作服务暂时不可用，请稍后再试。' }, 503)
      }
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    const asset = Object.hasOwn(assets, path) ? assets[path] : null
    if (!asset) return new Response('找不到页面', { status: 404 })
    const [type, encoded] = asset
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
    return new Response(bytes, { headers: { ...noStore, 'Content-Type': type } })
  } }
}
