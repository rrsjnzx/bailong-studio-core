import { archive, archiveChapter, archiveMaterial, archiveStage, restoreArchived } from './site/library-archive.js'
import { authoringGuideEntry } from './site/ai-guide.js'
import {
  chapterClock, composeChapter, dynamicModules, effectiveRecord, makeBook, makeChapter, normalizeLibrary,
  putStage, recordStages, reconcileBook, timeline,
} from './site/books.js'
import { modules, scopes, plotKinds, eventScopes, worldRules, characterGroups, categories, newRecord, worldMatchReason, writingMaterial } from './site/model.js'
import { cloudDocument,checkBookVersionCapacity } from './site/cloud-document.js'
import { readCanvas, editCanvas, manageCanvasVersion, setReviewException, canvasWritingPlan, composeCanvas } from './canvas-tools.mjs'
import {viewpointRows} from './site/narrative-model.js'
import { applyCanvasText, authorWritingOutline, previewCanvasToText, previewTextToCanvas } from './site/canvas-text.js'
import { LibraryError, readLibrary, saveLibrary } from './cloud-store.mjs'
import { composeWorldbook, loadWorldbook, locationHints, missingWorldbookSources, readWorldbookEntry, reviewWorldbookRow, sameWorldbookPlace, searchWorldbook, worldbookStats, worldReviewKey, writingWorldbookPlan } from './worldbook.mjs'

import { worldRelationTools, worldRelationHandlers } from './world-relations-tools.mjs'
import { compileScene, localWorldMatch, sourceNames, taskLabels, worldRecommendation } from './scene-compiler.mjs'

const string = description => ({ type: 'string', description })
const choice = values => ({ type: 'string', enum: values })
const bool = { type: 'boolean' }
const bookParam = string('书名或书籍 ID，可先用 list_library 查询。')
const chapterParam = string('章节名称或章节 ID。')
const moduleParam = choice(Object.keys(modules))
const operation = (...values) => choice(values)
const revisionParam = string('选填。最近一次读取返回的 revision，用于避免覆盖更新的版本。')
const pagination = { offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1 } }
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
const readOnly = { readOnlyHint: true, untrustedContentHint: true }
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
const tool = (name, title, description, properties, required, annotations) => ({ name, title, description, inputSchema: object(properties, required), annotations })
const canvasSelection = { type:'array', description:'整章可选多个已确认事件。单选一个有时标的本章场景或行动时，按该场时点取材。', items:string('卡片或连线 ID'), maxItems:40 }
const canvasStatus = choice(['plan','confirmed','proposed'])
const canvasLane = choice(['plot','world'])
const canvasLayout = object({x:{type:'number'},y:{type:'number'},collapsed:bool,visualGroup:string('本侧视觉分组')})
const canvasOperation = object({
  resolveMissingPrerequisites:{type:'boolean',description:'作者明确核对后，解除该行动卡对已删除前提的依赖。'},
  arc:object({actor:string('本书人物 ID 或人物卡 ID'),action:string('本章人物行动'),motivation:string('行动的动机'),stateChange:string('行动前后的状态变化')}),
  op:operation('upsert_node','upsert_edge','remove_node','remove_edge'), id:string('稳定 ID。创建时可自行指定临时唯一 ID 以供本批后续步骤引用。'),
  title:string('卡片标题'), kind:string('卡片类型，或线条的 line / module 类型。'), lane:canvasLane, body:string('卡片正文或关系的共享正文'), status:canvasStatus,
  parentId:string('父卡片 ID；根层为空'), spaceId:string('关联子画布的模块链接 ID；主画布为空'),
  source:object({type:choice(['chapters','plots','characters','world','skills','world_sources']),id:string('原资料的准确 ID'),chapterId:string('仅引用本章角色或世界条目阶段时填写。')},['type','id']),
  timing:object({chapterId:string('从本书哪章开始生效，传稳定 ID'),storyOrder:{type:'integer',minimum:1},narrativeOrder:{type:'integer',minimum:1},knowledge:choice(['world','character','reader']),holder:string('拥有这条知识的人物名称或 ID'),occurrence:{...choice(['idea','planned','occurred','discarded']),description:'剧情进度，与作者确认独立。idea 构思、planned 拟发生、occurred 已发生、discarded 已废弃。'}}),
  x:{type:'number'}, y:{type:'number'}, collapsed:bool, visualGroup:string('视觉分组名称，空字符串解除分组'), layouts:object({from:canvasLayout,to:canvasLayout}),
  clearSource:{...bool,description:'清除画布卡片对源资料的引用；保留原始资料。'}, from:string('起点卡片 ID'), to:string('终点卡片 ID'),
  label:string('线条关系名称'), direction:choice(['forward','reverse','both','none']), notes:object({from:string('起点侧局部备注'),to:string('终点侧局部备注')}),
  entryTitles:object({from:string('起点内部的小卡片名称'),to:string('终点内部的小卡片名称')}),
  confirmed:bool,
},['op'])

const chapterFields = {
  title: string('章节名称'), manuscript: string('新建或整章替换时使用的完整正文。'), append: string('追加到正文末尾的段落。'),
  oldText: string('需要原样匹配且只出现一次的原文片段。'), newText: string('替换片段。可留空以移除该片段。'),
  scene: string('场景名称'), region: string('地点'), keywords: string('场景关键词'), brief: string('按章写作要求'),
  volume: string('分卷名称或 ID，空字符串清除关联。'), event: string('事件名称或 ID，空字符串清除关联。'),
}
const materialFields = {
  workflowStage: choice(['auto','audit','draft','review','outline']),
  aliases:string('世界条目别名，用顿号分隔'), tags:string('世界条目标签，用顿号分隔'),
  title: string('条目名称'), body: string('条目正文'), enabled: bool, category: string('分类'), role: string('角色身份'),
  scope: choice(Object.keys(characterGroups)), voice: string('角色语言特点'), relationships: string('人物关系'),
  kind: choice(Object.keys(plotKinds)), parent: string('分卷名称或 ID。'), rule: choice(Object.keys(worldRules)), pattern: string('地点或关键词匹配词'),
  priority: { type: 'integer', minimum: 0, maximum: 999 },
}

export const libraryTools = [
  ...worldRelationTools,
  tool('read_canvas','读取叙事画布、关联路径与创作审查','scope 打开 parentId 或 spaceId 的一层。item 返回卡片、连线、双侧入口和备注（field 取 from/to）。转换的子卡附 origin，按 source.type 与 source.id 在 read_book 查原件。start 是起点，end 是不含终点的字符偏移。search 搜索文字；selection 默认读取该账号在此书网页上最近的选区，也可指定 ID；related/path 查已建关系和有向路径；sources 列书内资料。review 按章节、对象及 reviewMode 给出结构检查与原文位置。impact 查看删除影响；history/diff 查询快照及差异。', {
    book:bookParam, view:choice(['scope','search','item','links','related','path','selection','sources','impact','history','diff','review','volume_arc']), id:string('对象、起点或历史版本 ID。links 以画布 ID 查出处，以资料 ID 和 sourceType 反查卡片、连线与叙事记录。'), target:string('终点卡片 ID'), selection:canvasSelection,
    volumeId:string('volume_arc 查某卷的人物经历；省略看全书，空字符串看未分卷。'),characterId:string('按本书角色或人物卡的 ID 筛选。'),arcOrder:choice(['narrative','story']),
    chapterId:string('审查目标章节的稳定 ID。'),reviewMode:choice(['before','after','impact','global']),
    parentId:string('父卡片 ID'), spaceId:string('关联子画布 ID'), query:string('标题或正文关键词'), kind:string('对象或关系类型'),
    lane:canvasLane, status:canvasStatus, depth:{type:'integer',minimum:1,maximum:8}, followDirection:bool,
    activeAt:string('关联检索的生效章 ID。'),sourceType:choice(['canvas','chapters','plots','characters','world','world_sources','skills','narrative']),sourceField:string('反查来源时指定正文、章纲或具体角色字段；角色及世界阶段另传 chapterId。'),
    timeAxis:choice(['storyOrder','narrativeOrder']),minOrder:{type:'integer',minimum:1},maxOrder:{type:'integer',minimum:1},knowledge:choice(['world','reader','character']),
    field:choice(['body','from','to','writing']), textOffset:{type:'integer',minimum:0}, textLimit:{type:'integer',minimum:1,maximum:20000}, ...pagination,
  },['book'],readOnly),
  tool('edit_canvas','预览或保存画布编辑','按顺序原子执行卡片和线条操作。预览使用 preview。作者要求保存后使用 apply，并传最近读取的 ifRevision。AI 推断或拟议内容使用 proposed，作者确认后才设 confirmed。普通线为 line，module 在双方生成共享关联入口，内部节点的 spaceId 填该链接 ID。删除前向作者说明影响。source 仅建立资料引用；编辑源资料使用相应的书籍工具。', {
    book:bookParam,mode:choice(['preview','apply']),intent:{...choice(['proposal','author_edit']),description:'默认 proposal，将新卡或关系存为提案。作者明确指定结构操作、编辑或确认设定，使用 author_edit。'},operations:{type:'array',items:canvasOperation,maxItems:80},ifRevision:revisionParam,
  },['book','mode','operations'],{...write,destructiveHint:true}),
  tool('manage_canvas_version','保存或恢复作品版本','snapshot 保存画布、正文、章纲、书内资料、阶段及对应记录。恢复前用 read_canvas(view=diff) 读取范围、差异及内容节选，展示给作者。restore 恢复所选版本，并为当前内容留档。旧版快照仅覆盖画布。', {
    book:bookParam,action:choice(['snapshot','restore']),title:string('新快照名称'),id:string('要恢复的快照 ID'),ifRevision:revisionParam,
  },['book','action','ifRevision'],{...write,destructiveHint:true}),
  tool('set_canvas_review_exception','记录作者对叙事审查的例外','仅按作者指令对已核对的审查项记录理由。传入与 read_canvas(view=review) 相同的 reviewMode、章节和卡片。reason 为空字符串时移除例外。', {
    book:bookParam,reviewMode:choice(['before','after','impact','global']),chapterId:string('章节 ID'),id:string('卡片或连线 ID'),key:string('审查项 key'),reason:string('作者说明的理由'),ifRevision:revisionParam,
  },['book','reviewMode','key','reason','ifRevision'],write),
  tool('convert_canvas_text','预览和应用画布与文字的转换','import 将书内世界书或原件拆为可溯源的卡片；export 将画布选区整理成世界书、章纲或其他资料。module=chapters 时，recordId 更新已有章纲，createChapter=true 配 title 可新建章节并保存章纲。生成正文时，先 read_writing_context 按作者选择审阅取材，然后起草、按要求送回章节。先 preview 展示差异，再以 reviewKey 与 ifRevision 应用。', {
    book:bookParam,mode:choice(['preview','apply']),direction:choice(['import','export']),
    includeDescendants:{...bool,description:'默认包含嵌套子卡和关联子画布。设 false 只整理明确选择的卡。'},createChapter:bool,volumeId:string('新章所属分卷 ID，可留空。'),
    source:object({type:canvasOperation.properties.source.properties.type,id:canvasOperation.properties.source.properties.id},['type','id']), selection:canvasSelection, module:choice(['world','characters','plots','chapters']), plotKind:choice(Object.keys(plotKinds)),
    recordId:string('更新已有章节或资料时指定其 ID。新建章节请省略并传 createChapter=true、title 和可选的 volumeId。'), title:string('整理出的文字标题或新章节名称。'),parentId:string('目标父卡片'),spaceId:string('目标关联子画布'),
    reviewKey:string('作者已审阅的转换版本键'),ifRevision:revisionParam,
    skipKeys:{type:'array',items:string('跳过的差异项 key'),maxItems:500},overwriteKeys:{type:'array',items:string('作者已同意解决的冲突项 key'),maxItems:500},
    itemKey:string('要对照全文的一项 key'),textOffset:{type:'integer',minimum:0},textLimit:{type:'integer',minimum:1,maximum:8000},...pagination,
  },['book','mode','direction'],write),
  tool('list_library', '查询白龙书屋的书架', '直接查询当前账号的书架、书籍 ID 和资料数量。用户问有什么书或书名不明确时优先调用，无需打开站点或创建写作任务。', { query: string('按书名或题材过滤。'), ...pagination }, [], readOnly),
  tool('read_book', '读取书籍、章节和世界书原文', '读取目录、章节或资料。characters 和 world 可指定章节及阶段。section=world_sources 按 query 查全量正文与地点别名，列表 sample 为预览并标明 previewTruncated。按 item 中的编号和 offset 读取原文，依据 truncated 和 nextOffset 继续。查归档使用 archive。', {
    revisionOf:string('查看书内修订所据的原件版本时，传本书 world 修订记录 ID，item 为它的 sourceId。'),
    book: bookParam, section: choice(['overview', 'chapters', 'chapter', 'skills', 'characters', 'plots', 'world', 'world_sources', 'archive']), chapter: chapterParam,
    item: string('资料名或 ID。导入的世界书使用稳定编号。'), includeStages: bool, writingOnly:{type:'boolean',description:'补读普通创作资料时设为 true，以排除待作者确认的文字。'}, query: string('标题、别名或关键词。'), kind: string('导入资料类型或状态，可选 canon、reference、proposal、superseded、full。'), ...pagination,
  }, [], readOnly),
  tool('read_writing_context', '按任务审阅取材并编译本场写作包', '开写前给出本轮任务、出场人物、地点、视角及必须发生的变化。phase=review 时，按 worldReview.nextOffset 翻页，列出候选的推荐理由与原件范围，请作者选择，以 worldbookApproval 提交。phase=conflict 时展示 scenePacket.conflicts 的来源原句，由作者选择后传 resolutions，沿用相同场景和批准清单。phase=ready 时只用本场编译后的 context 起草；scenePacket.manifest 供核对来源范围、版本和裁剪。根据 contextPage.nextOffset、remainingRanges 和 canvas.continueReading 读取批准范围。', {
    taskType:choice(Object.keys(taskLabels)), viewpoint:string('本场叙述视角。用人物姓名或对象 ID 可纳入该人物当前获知的信息。'),storyEventId:string('本章已登记的事件 ID；以其起点计算人物认知，省略则采用本章最早时点。'), sceneGoal:string('本场结束时必须发生的变化'), authorDecision:string('作者本轮明确确认或覆盖的设定，逐条填写'),
    requiredSources:{type:'array',items:string('明确点名的书内条目或导入原件的标题或编号'),maxItems:60},
    sourceRequests:{type:'array',items:object({source:string('原件标题或编号'),scope:choice(['scene','full'])},['source','scope']),maxItems:60},
    resolutions:{type:'array',items:object({key:string('scenePacket.conflicts 的原冲突 key'),sourceId:string('作者选中的选项 sourceId')},['key','sourceId']),maxItems:80},
    book: bookParam, chapter: chapterParam, draftLimit: { type: 'integer', minimum: 0, maximum: 35000, description: '提供原稿末尾的最多字符数，默认 12000；设为 0 可只取设定。' },
    instruction: string('本轮的行动、问题和写作要求。'), location: string('本场明确地点，覆盖章节预设地点。'),
    characters: string('本场明确参与或直接涉及的人物姓名，以顿号或逗号分隔。'), canvasSelection, useCanvasSelection:{...bool,description:'使用网页中本书最近一次选区；也可直接传 canvasSelection。'},
    reviewOffset: {type:'integer',minimum:0,description:'候选清单分页起点，沿用同一场景与选区。'},
    reviewLimit: {type:'integer',minimum:1,maximum:80,description:'每页候选数量，默认 80。'},
    storyYear: { type: 'integer', minimum: 0, maximum: 999999, description: '已明确的故事年份。无明确时间时省略。' },
    contextOffset: {type:'integer',minimum:0,description:'本次已批准上下文的续读起点，见 contextPage.nextOffset。'},
    contextKey: string('续读时沿用 contextPage.key，确保页间资料一致。'),
    worldbookApproval: object({
      key: string('本轮 worldReview.key。'),
      enabled: { type: 'array', items: string('作者选用的条目 ID。'), description: '提交作者同意的编号，可来自任意页。空数组表示全部跳过。' },
    }, ['key', 'enabled']),
  }, ['book'], readOnly),
  tool('manage_book', '新建、编辑或归档书籍', '按用户指令新建书籍、修改书名或题材，或将整本书移入可恢复归档。修改现有书籍时按书名或 ID 匹配。', {
    action: operation('create', 'update', 'archive'), book: bookParam, title: string('新书名'), genre: string('题材'), ifRevision: revisionParam,
  }, ['action'], write),
  tool('manage_chapter', '编写或管理章节', '新建章节、修改章节名和场景、追加/替换正文，或归档章节。用户要求续写并保存时，先读本章上下文，再用 update 和 fields.append。要局部替换时传 oldText/newText；只有整篇重写才传 manuscript。仅请求阅读或在聊天里创作时无需使用。', {
    action: operation('create', 'update', 'archive'), book: bookParam, chapter: chapterParam, fields: object(chapterFields), ifRevision: revisionParam,
  }, ['action', 'book'], write),
  tool('manage_material', '管理写作 Skill、角色、大纲和世界书', '新建、编辑、归档指定书的资料。characters 和 world 可用 set_stage 为某章新增或更新阶段状态，用 archive_stage 归档阶段。给出 chapter 以指定阶段从何时开始生效；后续章节继承，较早章沿用原状态。', {
    action: operation('create', 'update', 'archive', 'set_stage', 'archive_stage'), book: bookParam, module: moduleParam, item: string('资料名或 ID。world 可直接按导入原件 ID 执行 update、set_stage，保存本书修订及原件版本。'), chapter: chapterParam,
    fields: object(materialFields), ifRevision: revisionParam,
  }, ['action', 'book', 'module'], write),
  tool('configure_context', '调整创作资料加载', '更新一本书的模块开关、角色范围或剧情层级。设置 pause 时，指定 book、chapter、module 和 item，仅暂停或恢复该章的一条资料。', {
    book: bookParam, chapter: chapterParam, module: moduleParam, item: string('欲暂停或恢复的条目名或 ID。'), pause: bool,
    enabled: bool, characterScope: choice(Object.keys(scopes)), eventScope: choice(Object.keys(eventScopes)), plotLayers: object({ story: bool, volume: bool, event: bool }), ifRevision: revisionParam,
  }, ['book'], write),
  tool('restore_archive', '恢复归档内容', '将书籍、章节、资料或阶段从归档恢复。先用 read_book 的 section=archive 找到归档 ID；可以按返回的书名、条目名和类型向作者确认。', {
    archiveId: string('归档 ID'), ifRevision: revisionParam,
  }, ['archiveId'], write),
]

function fail(message, status) { throw new LibraryError(message, status) }

function locate(items, ref, label, title = item => item.title) {
  const name = typeof ref === 'string' ? ref.trim() : ''
  if (!name) fail(`请选择${label}。`)
  const idMatch = items.find(item => item.id === name)
  if (idMatch) return idMatch
  const matches = items.filter(item => title(item) === name)
  if (matches.length > 1) fail(`有多个${label}同名。请用查询工具返回的 ID 指定。`)
  if (!matches.length) fail(`找不到指定的${label}。`)
  return matches[0]
}

const getBook = (workspace, ref) => locate(workspace.books, ref, '书籍', book => book.project.title)
const getChapter = (book, ref) => locate(book.chapters, ref, '章节')
const materialList = (book, module) => Object.hasOwn(modules, module) ? book.records[module] : fail('请选择有效的资料模块。')
const reference = (items, field, label) => field.trim() ? locate(items, field, label).id : ''
const searchable = (text, query) => !query || text.toLocaleLowerCase('zh-CN').includes(query.trim().toLocaleLowerCase('zh-CN'))
const titleText = value => {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 240) fail('名称需要填写，最多 240 个字符。')
  return name
}
const chapterSummary = chapter => ({ id: chapter.id, title: chapter.title, scene: chapter.scene, characters: chapter.manuscript.length })
const bookSummary = book => ({ id: book.id, title: book.project.title, genre: book.project.genre, chapters: book.chapters.length, materialCounts: Object.fromEntries(Object.keys(modules).map(key => [key, book.records[key].length])) })

function page(values, args, max = 80, fallback = 30) {
  const offset = Number.isInteger(args.offset) && args.offset >= 0 ? args.offset : 0
  const limit = Number.isInteger(args.limit) && args.limit > 0 ? Math.min(max, args.limit) : fallback
  const end = Math.min(values.length, offset + limit)
  return { offset, total: values.length, nextOffset: end < values.length ? end : null, items: values.slice(offset, end) }
}

async function readBook(workspace, args, worldStorage) {
  const section = args.section || 'overview'
  if (section === 'archive') {
    const books=[...workspace.books,...workspace.archive.filter(row=>row.kind==='book').map(row=>row.payload.item)]
    const id=args.book ? locate(books,args.book,'书籍',book=>book.project.title).id : ''
    return page(workspace.archive.filter(row=>(!id || (row.bookId || row.payload.item?.id)===id) && searchable(row.title,args.query)).map(({payload,...summary})=>summary),args)
  }
  const book = getBook(workspace, args.book)
  if (section === 'world_sources' || section === 'overview') {
    const { bucket, user } = worldStorage
    const source=args.revisionOf && book.records.world.find(row=>row.id===args.revisionOf && row.sourceId===args.item)
    if(args.revisionOf && (section!=='world_sources' || !source?.sourceDigest)) fail('找不到这条修订的来源记录。',404)
    const index = await loadWorldbook(bucket,user,source?{...book,worldbookVersion:{bookId:source.sourceBookId || book.id,digest:source.sourceDigest}}:book)
    if (section === 'overview') return { ...bookSummary(book), modules: book.modules, settings: book.settings, worldbook: worldbookStats(index) }
    if (!index) return { worldbook: null, total: 0, offset: 0, nextOffset: null, items: [] }
    if (args.item) return readWorldbookEntry(bucket, user, book.id, index, args.item, args.offset, Math.min(args.limit ?? 12000, 20000))
    return { worldbook: worldbookStats(index), ...await searchWorldbook(bucket, user, book.id, index, args.query, args.kind, args.offset, Math.min(args.limit ?? 25, 50)) }
  }
  if (section === 'chapters') return page(timeline(book).filter(item => searchable(item.title, args.query)).map(chapterSummary), args)
  if (section === 'chapter') {
    const chapter = getChapter(book, args.chapter)
    const excerpt = page(chapter.manuscript, args, 40000, 16000)
    const { items: manuscript, ...pagination } = excerpt
    return { ...chapterSummary(chapter), bookId: book.id, manuscript, ...pagination }
  }
  const list = materialList(book, section)
  const chapter = args.chapter ? getChapter(book, args.chapter) : undefined
  const order = timeline(book)
  const clock = chapterClock(book,order)
  function readMaterial(record, detail) {
    const effective = effectiveRecord(book, section, record, chapter, order,clock)
    const { body, ...recordFields } = args.writingOnly ? writingMaterial(effective) ?? {id:record.id,body:''} : effective
    const stages = section === 'characters' || section === 'world' ? recordStages(book, section, record.id) : []
    const content = detail ? page(body, args, 20000, 12000) : null
    return {
      ...recordFields, body: content ? content.items : body.slice(0, 260), bodyLength: body.length,
      ...(content ? { nextOffset: content.nextOffset, truncated: content.nextOffset !== null } : { previewTruncated: body.length > 260 }), stageCount: stages.length,
      ...(args.includeStages && detail && !args.writingOnly ? { stages: stages.map(({ body: text, ...stage }) => ({ ...stage, chapterTitle: order.find(item => item.id === stage.chapterId)?.title, body: text.slice(0, 1200), previewTruncated:text.length>1200 })) } : {}),
    }
  }
  if (args.item) return readMaterial((section==='world' && list.find(row=>row.sourceId===args.item)) || locate(list,args.item,'资料条目'),true)
  return page(list.filter(item => {
    const current=effectiveRecord(book,section,item,chapter,order,clock)
    return searchable([current.title,current.aliases,current.tags,current.category,current.pattern,current.kind,current.body].filter(Boolean).join(' '),args.query)
  }).map(item => readMaterial(item, false)), args, 40, 20)
}

function mergeSourceRanges(ranges,length) {
  const merged = []
  for (const {start,end} of [...ranges].sort((a,b)=>a.start-b.start)) {
    if (start<0 || end>length || end<=start) continue
    const last=merged.at(-1)
    if (last && start<=last.end) last.end=Math.max(last.end,end)
    else merged.push({start,end})
  }
  return merged
}

export async function assembleWritingContext(book, chapter, args, { bucket, user, revision }) {
  const source = chapter ? book : { ...book, project: { title: book.project.title, genre: book.project.genre, scene: '', region: '', keywords: '', brief: '', volume: '', event: '' } }
  // Apply transient scene input to the same editable-world rules used by the website.
  const requestedScene = chapter?.scene ?? source.project
  const outline=authorWritingOutline(book,chapter)
  const index = book.modules.world ? await loadWorldbook(bucket,user,book) : null
  const changedPlace = Boolean(args.location && !sameWorldbookPlace(index,requestedScene.region,args.location))
  const scene = {
    ...requestedScene,
    ...(changedPlace ? { region: args.location, scene: '', keywords: '' } : {}),
    brief: [changedPlace ? '' : outline.brief, args.instruction].filter(Boolean).join('\n'),
    briefWithoutInstruction: changedPlace ? '' : outline.brief,
  }
  const projected = { ...source, project: { ...source.project, ...scene } }
  const projectedChapter = chapter ? { ...chapter, scene } : null
  let initial = composeChapter(projected, projectedChapter)
  const refs=sourceNames(args)
  const requests=[...(args.sourceRequests || []),...(args.requiredSources || []).filter(n=>!args.sourceRequests?.some(r=>r.source===n)).map(source=>({source,scope:'scene'}))]
  let plan = await writingWorldbookPlan(bucket, user, book.id, index, scene, {
    ...args, sourceRequests:requests, locationHints: locationHints(initial.selected.world),
  })
  const canvasPlan = canvasWritingPlan(projected,projectedChapter,args.canvasSelection,new Set(initial.selected.plots.map(item=>item.id)))
  const linked=book.records.world.filter(item=>item.sourceId)
  const suppressedOriginals = new Set()
  if(linked.length) {
    const matches=new Set([...plan.map(row=>row.id),...canvasPlan.sourceIds,...canvasPlan.fragments.map(row=>row.source.id)])
    const native=new Map(plan.map(row=>[row.id,row]))
    const mirrors=new Set()
    const order=timeline(book), clock=chapterClock(book,order)
    for(const record of linked) {
      const effective=effectiveRecord(book,'world',record,chapter,order,clock)
      const source=index?.entries.find(row=>row.id===record.sourceId && !row.activation?.disable && !row.activation?.manualOnly && !['proposal','superseded'].includes(row.status))
      if(!source) matches.delete(record.sourceId)
      const unchanged=effective.body===native.get(record.sourceId)?.raw || record.sourceBodyDigest && await textDigest(effective.body)===record.sourceBodyDigest
      const useOriginal=effective.enabled && !chapter?.muted?.world.includes(record.id) && effective.rule==='source' && unchanged
      if(useOriginal) mirrors.add(record.id)
      else suppressedOriginals.add(record.sourceId)
    }
    scene.sourceMatches=[...matches]
    projected.project={...projected.project,sourceMatches:scene.sourceMatches}
    projected.records={...projected.records,world:projected.records.world.filter(row=>!mirrors.has(row.id))}
    initial=composeChapter(projected,projectedChapter)
    plan=plan.filter(row=>!suppressedOriginals.has(row.id))
  }
  const scopedPlots=new Set(canvasPlan.scopedPlots)
  const order=timeline(book), clock=chapterClock(book,order)
  const originals=Object.fromEntries(Object.entries(projected.records).map(([type,rows])=>[type,new Map(rows.map(r=>[r.id,
    dynamicModules.includes(type) ? effectiveRecord(book,type,r,chapter,order,clock) : r]))]))
  const reasons=new Map()
  const participants=String(args.characters||'').split(/[、,，;；\n]+/u).map(name=>name.trim()).filter(Boolean)
  const identifies=(row,name)=>row.id===name || row.title===name || row.title.split(/[·・]/u)[0]===name
  for(const [type,byId] of Object.entries(originals)) {
    if(!book.modules[type]) continue
    const included=new Set(initial.selected[type].map(r=>r.id))
    for(const record of byId.values()) {
      if(included.has(record.id) || !record.enabled || chapter?.muted?.[type]?.includes(record.id)) continue
      const requested=refs.includes(record.id) || refs.includes(record.title) || (type==='characters' && participants.some(name=>identifies(record,name)))
      const reason=type==='world' ? localWorldMatch(record,scene,args) : ''
      if(!requested && !reason) continue
      const available=writingMaterial(record)
      if(!available || (type==='world' && record.sourceId && !scene.sourceMatches?.includes(record.sourceId))) continue
      initial.selected[type].push(available)
      if(type==='world') reasons.set(record.id,reason || '作者点名')
    }
  }
  const canvasMaterial = canvasPlan.materials.flatMap(row => {
    if (!(row.sourceModule==='plots' && scopedPlots.has(row.itemId)) && initial.selected[row.sourceModule].some(item => item.id === row.itemId)) return []
    const safe = writingMaterial({title:row.title,body:row.raw})
    return safe?.body ? [{...row,raw:safe.body}] : []
  })
  const inactiveOriginals=new Set([...suppressedOriginals,...(index?.entries || []).filter(entry=>entry.activation?.disable || entry.activation?.manualOnly).map(entry=>entry.id)])
  const inactiveSourceCards=new Set((book.canvas?.nodes || []).filter(node=>node.source?.type==='world_sources' && inactiveOriginals.has(node.source.id)).map(node=>node.id))
  if(args.storyEventId&&!book.canvas?.nodes.some(n=>n.id===args.storyEventId&&n.story?.type==='event'&&n.timing?.chapterId===chapter?.id))fail('所选事件已离开本章，请重新选择场景时点。',409)
  const canvasRows = [...viewpointRows(book,chapter?.id,args.viewpoint,args.storyEventId),...canvasMaterial, ...canvasPlan.rows.filter(row=>!inactiveSourceCards.has(row.itemId) &&
    !(row.origin?.source.type==='world_sources' && inactiveOriginals.has(row.origin.source.id)))]
  const matchedIds = new Set(plan.map(row => row.id))
  const fragmentSamples = new Map()
  const links = new Set(canvasPlan.sourceIds)
  const fragments = new Map()
  for (const origin of canvasPlan.fragments) {
    if (!fragments.has(origin.source.id)) fragments.set(origin.source.id,[])
    fragments.get(origin.source.id).push(origin)
  }
  for (const {id,title,length,source,kind,status,sample,activation} of index?.entries || []) {
    if ((!links.has(id) && !fragments.has(id)) || inactiveOriginals.has(id) || ['proposal','superseded'].includes(status)) continue
    const existing = plan.find(row=>row.id===id)
    const full = !existing && links.has(id) && kind!=='full'
    const ranges = mergeSourceRanges(full ? [{start:0,end:length}] : [...(existing?.ranges||[]),...(fragments.get(id)||[])],length)
    if (!ranges.length || existing && JSON.stringify(existing.ranges)===JSON.stringify(ranges)) continue
    const exact = ranges.length===1 && ranges[0].start===0 && ranges[0].end===length
    const fields = {ranges,scopeLength:ranges.reduce((sum,r)=>sum+r.end-r.start,0),scope:exact?'full':'fragment'}
    const reason = exact && !fragments.has(id)?'本章画布引用此世界书原件':'本章画布子卡引用的原文区间'
    if (existing) Object.assign(existing,fields,{reason:existing.reason+' · '+reason})
    else {
      if (!exact) {
        const first=ranges[0]
        const cached=fragments.get(id).find(part=>part.start===first.start && typeof part.sample==='string')
        const preview=cached?.sample ?? (await readWorldbookEntry(bucket,user,book.id,index,id,first.start,Math.min(160,first.end-first.start))).body
        fragmentSamples.set(id,preview.slice(0,first.end-first.start))
      }
      plan.push({id,title,length,source,kind,status,reason,...fields,raw:sample})
    }
  }
  const items = [
    ...initial.selected.world.map(item => ({
      id: item.id, title: item.title, sourceType: 'book', reason: reasons.get(item.id) || worldMatchReason(item, scene),...(item.sourceId?{originalId:item.sourceId,originalDigest:item.sourceDigest}:{}),
      scope: 'full', length: item.body.length, scopeLength: item.body.length,
      sample: item.body.slice(0, 160), previewTruncated: item.body.length > 160,
    })),
    ...plan.map(row => {
      const review=reviewWorldbookRow(row)
      if (fragmentSamples.has(row.id)) {
        review.sample=fragmentSamples.get(row.id)
        review.previewTruncated=review.sample.length<row.scopeLength
      }
      return {...review,sourceType:'archive'}
    }),
    ...canvasRows.map(row => ({id:row.id,title:row.title,sourceType:'canvas',reason:row.reason,scope:'full',length:row.raw.length,scopeLength:row.raw.length,sample:row.raw.slice(0,160),previewTruncated:row.raw.length>160,...(row.origin?{origin:row.origin}:{})})),
  ]
  for(const row of items) row.recommended = !row.availability && worldRecommendation(row,scene,args)
  const chronologyWarnings=canvasPlan.chronologyWarnings
  const key = items.length || chronologyWarnings.length || outline.notice ? await worldReviewKey([
    book.id, chapter?.id, index?.digest, scene, args.characters, args.storyYear,args.taskType,args.viewpoint,args.sceneGoal,args.authorDecision,requests,
    initial.selected.skills.map(r=>[r.id,r.body,r.workflowStage]),initial.selected.characters.map(r=>[r.id,r.body,r.role,r.voice,r.relationships]),initial.selected.plots.map(r=>[r.id,r.body]),
    initial.selected.world.map(item => [item.id, item.body, item.stageChapter]),
    plan.map(row => [row.id, row.ranges]), args.canvasSelection, canvasRows.map(row => [row.id,row.title,row.reason,row.raw,row.status,row.origin]), chronologyWarnings, outline.notice,
  ]) : null
  const approval = args.worldbookApproval
  const known = new Set(items.filter(item=>item.availability!=='missing').map(item => item.id))
  const approved = new Set(approval?.enabled)
  const needsReview = Boolean(key && (approval?.key !== key || [...approved].some(id => !known.has(id))))
  const ready = !needsReview
  const materials={...initial.selected,plots:initial.selected.plots.filter(r=>!scopedPlots.has(r.id)),world:initial.selected.world.filter(r=>ready && approved.has(r.id))}
  const maxContext = 65000
  const selectedPlan = ready ? plan.filter(item => approved.has(item.id)) : []
  for (const row of selectedPlan) if (!matchedIds.has(row.id)) {
    row.raw = (await readWorldbookEntry(bucket,user,book.id,index,row.id,0,row.length)).body
  }
  const context=await compileScene({book,chapter,scene,args,selected:materials,originalFor:(type,r)=>originals[type].get(r.id),plan:selectedPlan,
    canvasRows:ready?canvasRows.filter(row=>approved.has(row.id)):[],revision,digest:index?.digest,review:needsReview})
  const canWrite=ready&&!context.blocked
  const canvas = composeCanvas(canWrite?context.canvas:[], Math.min(18000,maxContext - context.text.length - 1500))
  const worldbook = composeWorldbook(index, canWrite?context.worldPlan:[], Math.max(0, Math.min(38500, maxContext - context.text.length - canvas.text.length - 1100)))
  const composedText = canWrite ? [context.text, canvas.text, worldbook?.text].filter(Boolean).join('\n\n') : needsReview ? scene.briefWithoutInstruction : ''
  const available=new Set([...items.filter(r=>r.availability!=='missing').flatMap(r=>[r.id,r.title,r.originalTitle]),...Object.values(initial.selected).flatMap(records=>records.filter(r=>r.body?.trim()||r.role?.trim()).flatMap(r=>[r.id,r.title]))])
  context.packet.missingSources=refs.filter(n=>!available.has(n))
  context.packet.sourceWarnings=missingWorldbookSources(index,requests,plan).filter(x=>context.packet.missingSources.includes(x.source))
  context.packet.missingParticipants=participants.filter(name=>!initial.selected.characters.some(row=>identifies(row,name)))
  context.packet.compiledLength=canWrite?composedText.length:0
  const start = args.contextOffset ?? 0
  const contextKey = composedText.length>maxContext || start ? await worldReviewKey(composedText) : null
  if (!Number.isSafeInteger(start) || start<0 || start>composedText.length || start && args.contextKey!==contextKey) fail('取材已变化或分页位置无效，请重新读取本次上下文。',409)
  let end=Math.min(start+maxContext,composedText.length)
  if(end<composedText.length && /[\uD800-\uDBFF]/u.test(composedText[end-1])) end--
  const nextOffset=end<composedText.length?end:null
  return {
    phase: needsReview?'review':context.blocked?'conflict':'ready',
    scenePacket:context.packet,
    effectiveBrief:canWrite?context.effectiveBrief:'',
    ...(outline.notice ? {outlineNotice:outline.notice} : {}),
    worldReview: key ? {
      key, total:items.length, offset:0, nextOffset:null, items: needsReview ? items : items.map(({ sample, ...item }) => item), requiresApproval: needsReview,
      ...(chronologyWarnings.length ? {chronologyWarnings} : {}),
      ...(outline.notice ? {outlineNotice:outline.notice} : {}),
      ...(ready ? { enabled: [...approved] } : {}),
      ...(approval && needsReview ? { message: '场景、资料或选择已变更，请确认新的清单。' } : {}),
    } : null,
    context: composedText.slice(start,end),
    contextTruncated: nextOffset!==null,
    contextPage:{key:contextKey,offset:start,total:composedText.length,nextOffset,...(nextOffset===null?{}:{continueReading:'写作前沿用本次书章、选区及审核参数，以 contextKey 和 contextOffset=nextOffset 继续读取。按偏移拼接所有正文页。'})},
    worldbook: worldbook ? { total: worldbook.total, referenceYear: worldbook.referenceYear, digest: worldbook.digest, loaded: worldbook.loaded } : null,
    canvas: { loaded:canvas.loaded, omittedCandidates:0, chronologyWarnings,
      ...(canvas.loaded.some(item => item.nextTextOffset !== null) ? {continueReading:'写作前补读 nextTextOffset 非空的每项。带 sourceModule 时使用 read_book，传本书、本章、section=sourceModule、item=id、writingOnly=true、offset=nextTextOffset。其余使用 read_canvas，传 view=item、field=writing、id 和 textOffset=nextTextOffset。逐页读到末尾。'} : {}) },
    loaded: Object.fromEntries(Object.keys(modules).map(key => [key, (canWrite?context.selected[key]:[]).map((item,i) => {
      const span=context.materialSpans[key][i]
      return {id:item.id,title:item.title,...(item.stageChapter?{stageChapter:item.stageChapter}:{}),...span,
        includedLength:Math.max(0,Math.min(end,span.end)-Math.max(start,span.start)),complete:span.start>=start && span.end<=end}
    })])),
  }
}

async function readContext(workspace, args, worldStorage) {
  const book = getBook(workspace, args.book)
  const chapter = args.chapter ? getChapter(book, args.chapter) : null
  const result = await assembleWritingContext(book, chapter, args, worldStorage)
  const defaultLimit = ['new','outline','scene'].includes(result.scenePacket.taskType) ? 0 : 12000
  const limit = Number.isInteger(args.draftLimit) ? Math.max(0, Math.min(args.draftLimit, 35000)) : defaultLimit
  const original = limit && chapter && result.phase==='ready' ? chapter.manuscript.slice(-limit) : ''
  if (result.worldReview) {
    const slice=page(result.worldReview.items,{offset:args.reviewOffset,limit:args.reviewLimit},80,80)
    Object.assign(result.worldReview,slice)
  }
  return {
    book: bookSummary(book), chapter: chapter ? {...chapterSummary(chapter),scene:{...chapter.scene,brief:result.effectiveBrief}} : null,
    draft: original, draftScope: original ? (original.length===chapter.manuscript.length?'full':'tail') : 'none',
    draftTruncated: Boolean(original && original.length < chapter.manuscript.length),
    ...result,
  }
}

function manageBook(workspace, args) {
  if (args.action === 'create') {
    const book = makeBook(titleText(args.title), args.genre?.trim() || '')
    workspace.books.push(book)
    return bookSummary(book)
  }
  const book = getBook(workspace, args.book)
  if (args.action === 'archive') {
    const index = workspace.books.indexOf(book)
    workspace.books.splice(index, 1)
    return archive(workspace, 'book', book.project.title, { item: book, index })
  }
  if (args.action !== 'update' || (args.title === undefined && args.genre === undefined)) fail('请选择要更新的书名或题材。')
  if (args.title !== undefined) book.project.title = titleText(args.title)
  if (args.genre !== undefined) book.project.genre = args.genre.trim()
  return bookSummary(book)
}

function manageChapter(workspace, args) {
  const book = getBook(workspace, args.book)
  if (args.action === 'archive') {
    return archiveChapter(workspace,book,getChapter(book,args.chapter))
  }
  const fields = args.fields || {}
  if (args.action !== 'create' && args.action !== 'update') fail('请选择有效的章节操作。')
  if (args.action === 'update' && !Object.keys(fields).length) fail('请指定要修改的章节字段。')
  const chapter = args.action === 'create' ? makeChapter(titleText(fields.title)) : getChapter(book, args.chapter)
  if (fields.title !== undefined) chapter.title = titleText(fields.title)
  if (fields.scene === undefined && !chapter.scene.scene && args.action === 'create') chapter.scene.scene = chapter.title
  for (const key of ['scene', 'region', 'keywords', 'brief']) if (fields[key] !== undefined) chapter.scene[key] = fields[key].trim()
  if (fields.volume !== undefined) chapter.scene.volume = reference(book.records.plots.filter(item => item.kind === 'volume'), fields.volume, '分卷')
  if (fields.event !== undefined) chapter.scene.event = reference(book.records.plots.filter(item => item.kind === 'event' && (!item.parent || item.parent === chapter.scene.volume)), fields.event, '本卷事件')
  const replace = fields.oldText !== undefined || fields.newText !== undefined
  if ([fields.manuscript !== undefined, fields.append !== undefined, replace].filter(Boolean).length > 1) fail('请在整章替换、追加、局部替换中选择一项。')
  if (replace) {
    const at = chapter.manuscript.indexOf(fields.oldText || '')
    if (!fields.oldText || fields.newText === undefined || at < 0 || at !== chapter.manuscript.lastIndexOf(fields.oldText)) fail('替换片段需要在原稿中只出现一次，请读取正文后提供唯一的原文。')
    chapter.manuscript = chapter.manuscript.slice(0, at) + fields.newText + chapter.manuscript.slice(at + fields.oldText.length)
  }
  if (fields.manuscript !== undefined) chapter.manuscript = fields.manuscript
  if (fields.append !== undefined) {
    if (!fields.append.trim()) fail('追加正文不能为空。')
    chapter.manuscript = appendManuscript(chapter.manuscript, fields.append)
  }
  if (args.action === 'create') book.chapters.push(chapter)
  reconcileBook(book)
  return { bookId: book.id, ...chapterSummary(chapter) }
}

const stageKeys = { characters: ['body', 'role', 'scope', 'voice', 'relationships'], world: ['body', 'rule', 'pattern'] }
const materialKeys = { skills: ['title', 'body', 'enabled', 'category','workflowStage'], characters: ['title', 'body', 'enabled', ...stageKeys.characters.filter(key => key !== 'body')], plots: ['title', 'body', 'enabled', 'kind', 'parent'], world: ['title', 'body', 'enabled', 'category', 'aliases','tags','priority', 'rule', 'pattern'] }

async function editableWorldSource(book,item,{bucket,user}) {
  const linked=book.records.world.find(row=>row.sourceId===item)
  if(linked) return linked
  const index=await loadWorldbook(bucket,user,book)
  const entry=index?.entries.find(row=>row.id===item)
  if(!entry) fail('找不到指定的资料条目。')
  const raw=await readWorldbookEntry(bucket,user,book.id,index,item,0,entry.length)
  const record={...newRecord('world'),title:entry.title,body:raw.body,sourceId:item,sourceDigest:index.digest,sourceBookId:index.storageBook || book.id,sourceBodyDigest:await textDigest(raw.body),rule:'source'}
  book.records.world.push(record)
  return record
}
async function manageMaterial(workspace, args,storage) {
  const book = getBook(workspace, args.book)
  const list = materialList(book, args.module)
  const key = args.module
  const record = args.action === 'create' ? newRecord(key) : key==='world' && ['update','set_stage'].includes(args.action) && !list.some(r=>r.id===args.item||r.title===args.item) ? await editableWorldSource(book,args.item,storage) : locate(list, args.item, '资料条目')
  const fields = args.fields || {}
  if (args.action === 'archive') {
    return archiveMaterial(workspace,book,key,record)
  }
  if (['set_stage', 'archive_stage'].includes(args.action)) {
    if (!dynamicModules.includes(key)) fail('此模块不支持阶段状态。')
    const chapter = getChapter(book, args.chapter)
    if (args.action === 'archive_stage') {
      return archiveStage(workspace,book,key,record,chapter)
    }
    if (!Object.keys(fields).length || Object.keys(fields).some(field => !stageKeys[key].includes(field))) fail('请填写这个阶段要更新的正文、角色状态或加载规则。')
    const stage = { ...effectiveRecord(book, key, record, chapter), ...fields }
    validateMaterial(key, stage)
    putStage(book, key, record, chapter.id, stage)
    return { bookId: book.id, itemId: record.id, title: record.title, effectiveFrom: chapterSummary(chapter) }
  }
  if (!['create', 'update'].includes(args.action) || !Object.keys(fields).length || Object.keys(fields).some(field => !materialKeys[key].includes(field))) fail('请指定此模块支持的资料字段。')
  Object.assign(record, fields)
  record.title = titleText(record.title)
  if (key === 'plots' && fields.parent !== undefined) record.parent = reference(list.filter(item => item.kind === 'volume' && item.id !== record.id), fields.parent, '分卷')
  if (key==='world') record.category=record.category.trim() || '其他'
  validateMaterial(key, record)
  if (args.action === 'create') list.push(record)
  reconcileBook(book)
  return { id: record.id, title: record.title, bookId: book.id, module: key }
}

function validateMaterial(key, record) {
  if (!record.body?.trim()) fail('资料正文不能为空。')
  if (key === 'world' && ['location','keyword'].includes(record.rule) && !record.pattern.split(/[,，、;；\n]+/).some(item => item.trim())) fail('地点或关键词规则需要匹配词。')
  if (key === 'world' && record.rule==='source' && !record.sourceId) fail('请先指定要修订的导入原件。')
}

async function convertCanvas(workspace,args,{bucket,user}) {
  const book = getBook(workspace,args.book)
  try {
    let view
    if (args.direction === 'import') {
      if (!args.source) fail('请选择要拆分的原始资料。')
      const options = { source:args.source,parentId:args.parentId,spaceId:args.spaceId }
      if (args.source.type === 'world_sources') {
        const index = await loadWorldbook(bucket,user,book)
        const entry = index?.entries.find(item => item.id === args.source.id)
        if (!entry) fail('本书中找不到该世界书原件。')
        const original = await readWorldbookEntry(bucket,user,book.id,index,entry.id,0,entry.length)
        Object.assign(options,{text:original.body,title:entry.title})
      }
      view = await previewTextToCanvas(book,options)
    } else {
      if (args.module === 'chapters' && !args.recordId && !args.createChapter) fail('请选择已有章节，或通过 createChapter 新建章节。')
      if (args.plotKind && args.module !== 'plots') fail('剧情层级只适用于大纲与事件。')
      const readOriginal=async id=>{
        const index=await loadWorldbook(bucket,user,book)
        const entry=index?.entries.find(item=>item.id===id)
        if(!entry) fail('本书中找不到该世界书原件。')
        return (await readWorldbookEntry(bucket,user,book.id,index,id,0,entry.length)).body
      }
      view = await previewCanvasToText(book,{type:args.module,nodeIds:args.selection,includeDescendants:args.includeDescendants,recordId:args.recordId,title:args.title,plotKind:args.plotKind,createChapter:args.createChapter,volumeId:args.volumeId,readOriginal})
    }
    if (args.mode === 'apply') {
      if (!args.ifRevision || !args.reviewKey || args.reviewKey !== view.reviewKey) fail('转换资料或范围已变动。请先向作者展示最新预览。',409)
      if (view.needsFactConfirmation) fail('这次转换会将计划、阶段知识或提案写入基础设定。请由作者在站内转换面板确认。')
      const keys = new Set(view.items.map(item => item.key))
      if ([...args.skipKeys || [],...args.overwriteKeys || []].some(key => !keys.has(key))) fail('所选差异项已失效，请重新预览。')
      return { saved:true,...await applyCanvasText(book,view,{skipKeys:args.skipKeys,overwriteKeys:args.overwriteKeys}) }
    }
    const readDiff = (item,offset,limit) => ({
      key:item.key,title:item.title,action:item.action,reason:item.reason,offset,
      before:item.before.slice(offset,offset+limit),beforeLength:item.before.length,
      after:item.after.slice(offset,offset+limit),afterLength:item.after.length,
      nextTextOffset:offset+limit < Math.max(item.before.length,item.after.length) ? offset+limit : null,
    })
    const summary = { saved:false, direction:args.direction, title:view.title, reviewKey:view.reviewKey,
      needsFactConfirmation:Boolean(view.needsFactConfirmation), rootId:view.rootId,recordId:view.recordId }
    if (args.itemKey) {
      const item = view.items.find(row => row.key === args.itemKey)
      if (!item) fail('找不到这项差异。')
      return { ...summary,item:readDiff(item,args.textOffset || 0,args.textLimit || 3000) }
    }
    const paged = page(view.items,args,30,15)
    return {...summary,...paged,items:paged.items.map(item => readDiff(item,0,180))}
  } catch (cause) { if (cause instanceof LibraryError) throw cause; fail(cause.message || '无法转换画布与文字。') }
}

async function configure(workspace, args,storage) {
  const book = getBook(workspace, args.book)
  if (args.enabled === undefined && args.characterScope === undefined && args.eventScope === undefined && args.plotLayers === undefined && args.pause === undefined) fail('请指定要调整的开关、范围或章节暂停项。')
  if (args.enabled !== undefined) { materialList(book, args.module); book.modules[args.module] = args.enabled }
  if (args.characterScope) book.settings.characterScope = args.characterScope
  if (args.eventScope) book.settings.eventScope = args.eventScope
  if (args.plotLayers) Object.assign(book.settings.plotLayers, args.plotLayers)
  if (args.pause !== undefined) {
    const chapter = getChapter(book, args.chapter)
    const list=materialList(book,args.module)
    const record = args.module==='world' && !list.some(row=>row.id===args.item||row.title===args.item) ? await editableWorldSource(book,args.item,storage) : locate(list, args.item, '资料条目')
    const muted = new Set(chapter.muted[args.module])
    if (args.pause) muted.add(record.id)
    else muted.delete(record.id)
    chapter.muted[args.module] = [...muted]
    return { bookId: book.id, chapterId: chapter.id, itemId: record.id, paused: args.pause, loaded: composeChapter(book, chapter).total }
  }
  return { bookId: book.id, modules: book.modules, settings: book.settings }
}

function restore(workspace,args) {
  const entry=locate(workspace.archive,args.archiveId,'归档项目')
  try { return restoreArchived(workspace,entry) } catch(error) { fail(error.message) }
}

const handlers = {
  ...worldRelationHandlers(getBook),
  read_canvas: async (workspace,args,{bucket,user}) => {
    const book=getBook(workspace,args.book),local=readCanvas(book,args)
    if(args.view!=='sources'||!bucket||args.lane==='plot'||args.sourceType&&args.sourceType!=='world_sources')return local
    const index=await loadWorldbook(bucket,user,book)
    if(!index)return local
    const offset=args.offset||0,limit=Math.min(args.limit||30,80),room=limit-local.items.length
    const originals=await searchWorldbook(bucket,user,book.id,index,args.query||'','',Math.max(0,offset-local.total),Math.max(1,room))
    const items=local.items.concat(originals.items.slice(0,room).map(r=>({type:'world_sources',id:r.id,title:r.title,kind:r.kind,lane:'world',previewTruncated:r.previewTruncated})))
    const total=local.total+originals.total
    return {items,total,offset,nextOffset:offset+items.length<total?offset+items.length:null}
  },
  manage_canvas_version: (workspace,args) => manageCanvasVersion(getBook(workspace,args.book),args,next=>checkBookVersionCapacity(workspace,next)),
  set_canvas_review_exception: (workspace,args) => setReviewException(getBook(workspace,args.book),args),
  convert_canvas_text: convertCanvas,
  edit_canvas: async (workspace,args,{bucket,user}) => {
    const book = getBook(workspace,args.book)
    const rawIds = args.operations.filter(op => op.source?.type === 'world_sources').map(op => op.source.id)
    if (rawIds.length) {
      const index = await loadWorldbook(bucket,user,book)
      const existing = new Set(index?.entries.map(entry => entry.id))
      if (rawIds.some(id => !existing.has(id))) fail('本书的全量世界书中没有这个来源编号。')
    }
    return editCanvas(book,args)
  },
  list_library: (workspace, args) => ({
    ...page(workspace.books.filter(book => searchable(book.project.title + book.project.genre, args.query)).map(bookSummary), args),
    authoringGuide: authoringGuideEntry,
  }),
  read_book: readBook, read_writing_context: readContext, manage_book: manageBook, manage_chapter: manageChapter,
  manage_material: manageMaterial, configure_context: configure, restore_archive: restore,
}

export function valid(value, schema) {
  if (schema.type === 'object') return value && typeof value === 'object' && !Array.isArray(value) && schema.required.every(key => Object.hasOwn(value, key)) && Object.entries(value).every(([key, child]) => Object.hasOwn(schema.properties, key) && valid(child, schema.properties[key]))
  if (schema.type === 'array') return Array.isArray(value) && value.length <= (schema.maxItems ?? Infinity) && value.every(item => valid(item, schema.items))
  if (schema.type === 'integer') return Number.isInteger(value) && value >= (schema.minimum ?? 0) && value <= (schema.maximum ?? Number.MAX_SAFE_INTEGER)
  if (schema.type === 'number') return Number.isFinite(value)
  if (typeof value !== schema.type) return false
  return !schema.enum || schema.enum.includes(value)
}

export async function runLibraryTool(definition, args, db, user, bucket) {
  if (!valid(args, definition.inputSchema)) fail('请用工具定义中的字段提供有效参数。')
  const current = await readLibrary(db, user)
  const workspace = normalizeLibrary(current.document)
  if (args.ifRevision && args.ifRevision !== current.revision) fail('书库有新版本。请先重新读取目标，再修改。', 409)
  let shared
  const readSelection=definition.name==='read_canvas' && args.view==='selection' && !args.selection
  if(readSelection || definition.name==='read_writing_context' && args.useCanvasSelection && !args.canvasSelection) {
    const book=getBook(workspace,args.book)
    shared=await (await bucket?.get(selectionKey(user,book.id)))?.json()
    if(!shared?.ids?.length) {
      if(readSelection) return {revision:current.revision,nodes:[],edges:[],missing:[],selectionUpdatedAt:shared?.at || null}
      fail('此书的网页选区为空，请先选择卡片。')
    }
    if(!readSelection && shared.ids.length>40) fail('写作取材最多支持 40 项，请缩小网页选区。')
    args={...args,[readSelection?'selection':'canvasSelection']:shared.ids}
  }
  const output = await handlers[definition.name](workspace, args, { bucket, user,revision:current.revision })
  if(shared) output.selectionUpdatedAt=shared.at
  const previewOnly = ['edit_canvas','convert_canvas_text'].includes(definition.name) && args.mode === 'preview'
  const revision = definition.annotations.readOnlyHint || previewOnly ? current.revision : await saveLibrary(db, user, current.revision, cloudDocument(workspace))
  return { revision, ...output }
}
import { appendManuscript,textDigest } from './site/manuscript.js'

export const selectionKey=(user,book)=>'canvas-selection/'+encodeURIComponent(user)+'/'+encodeURIComponent(book)
