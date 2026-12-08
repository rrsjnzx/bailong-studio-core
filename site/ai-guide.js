export const authoringInstructions = '首次接入白龙书屋先读 get_authoring_guide。独立世界书创作读 worlds 节，核对项目、议题和作者选定的执行路线。小说创作先读 get_writing_modes，沿用作者选定的接入方式与写作方式。按 tasks 节领取并回稿。章前选材读 context，核对人物当时知道什么、章节怎样揭示和原文出处读 story，审稿读 quality。'

const sections = [
  {id:'story',title:'按人物时点与原句核查叙事',steps:[
    {tool:'edit_story_record',text:'结构化创建或更新剧情线、事件、钩子、埋设回收及认知时，传 bookId、mode=preview 和 record。关系用 links 指向同书记录 ID，如 hookLine、target；references 登记原句、来源 ID、字段与范围。逐项向作者展示原句和前后差异。作者确认后，用相同 record、ifRevision、previewKey 及 authorConfirmed=true 调用 mode=apply；返回的 backupId 可在画布版本中核对与恢复。'},
    {tool:'edit_canvas',surface:'plugin',text:'旧连接器没有 edit_story_record 时，沿用 edit_canvas，传 book、mode、intent=author_edit 和单项 operations。此项填 op=upsert_node、kind=bailong.story-edit.v1，body 填含 record 的 JSON 字符串。作者核对预览后才传 mode=apply、ifRevision，并在同一正文 JSON 加入 previewKey 与 authorConfirmed=true。'},
    {tool:'read_story_structure',text:'找一条线或钩子，先以 scope=registry、query 搜索，可按 recordType=line 或 hook 筛选。用 scope=evidence、recordId 查它直接登记的原句以及通过埋设、回收等相关记录找到的证据，保留各自归属。用 scope=backlinks、sourceType、sourceId 反查引用该资料的叙事记录。按 nextOffset 分页。'},
    {tool:'read_story_structure',text:'用 registry 查稳定编号，再用 axes 比较剧情时间与章节呈现。核对角色时只把 knowledge 在指定事件开始前返回的信念和依据交给演员。作者图、其他人物的私下认知和未来事实留在导演侧。speech 可以按假设、试探、撒谎或笃定陈述核对原句。'},
    {tool:'trace_chapter_sources',text:'查选段时提供与当前章节版本一致的 UTF-16 起止位置；整章可省略范围。分别查看实际采纳的资料凭据、作者标记的依据和事后检索候选。候选不能充当生成时已读的证据。'},
    {tool:'read_book',surface:'plugin',text:'旧对话的工具列表仍未显示这两个入口时，可以沿用 read_book。查叙事传 book、section=overview、item=story-structure；查来源传 book、chapter、section=chapter、item=chapter-sources。把相应工具的筛选字段作为 JSON 对象字符串放入 query，翻页用 offset 和 limit。',example:{book:'<bookId>',section:'overview',item:'story-structure',query:'{"scope":"axes","axis":"story"}'}},
  ]},
  {
    id: 'overview', title: '确定这次要做什么',
    steps: [
      { tool: 'list_library', text: '在 ChatGPT 或 Codex 中直接查书、取材和创作时，先取得书籍 ID。可按 query 搜书，查看完整列表时用响应的 nextOffset 作为下次的 offset，直到 null。有同名书或目标不明时，让作者指定。', example: {} },
      { tool: 'read_book', text: '用书籍 ID 查目录，沿 nextOffset 翻页，找到本章 ID。写作 Skill、角色、剧情和世界书均按书加载。可以并用多个已启用的 Skill。', example: { book: '<bookId>', section: 'chapters' } },
      { tool: 'get_writing_modes', text: '作者说“处理我从书屋发来的任务”时，先核对接入方式和写作方式，再按 tasks 节领取。作者在聊天里新发起写作时按 context 节取材。送往待审区须有该章发起的任务。' },
    ],
  },
  {
    id: 'tasks', title: '把网站发起的写作任务送回待审区',
    steps: [
      {tool:'get_writing_mode_status',text:'演员式写作由作者在章前确认页选订阅路线、两位角色、认知截止事件、取材和回合预算。workflow=directed-scene-v1 表示已由配对执行端分轮处理。使用原 taskId 查 step、usedCalls 和 maxCalls。收到 submitted 后可向作者解释 result.turns 的原话、私下意图与实际发生的事，以及 result.critique 的意见。稿件进入同章待审，由作者编辑、采纳或放弃。演员从自己角色的冻结包起步；其他人的意图和作者笔记不能转述给演员。',example:{taskId:'<taskId>'}},
      {tool:'get_writing_modes',text:'先看 preference。accessRoute 表示由谁执笔，mode 表示是否承接对话，两项都由作者选择。首次未选时分别说明四种组合，请作者到书屋「AI 接入」或章节确认页保存选择，再开始。旧工具列表可通过 read_book 的 section=overview、item=writing-modes 查看。',example:{}},
      {tool:'propose_chapter_conversation_notes',text:'订阅智能体的对话协作中，作者希望沿用讨论内容时，把本章约定整理成简短要点。核对 bookId 和 chapterId 后提交提案。作者可在本章取材确认页点「查看聊天提出的要点」，核对、填入并编辑，在发起任务时决定最终发送的文字。独立写作只使用确认的场景快照。',example:{bookId:'<bookId>',chapterId:'<chapterId>',notes:'<作者希望带入本章的讨论要点>'}},
      {tool:'get_writing_task',text:'按作者提供的 taskId 处理或先查待办。多个任务时让作者指定书章；没有待办时引导作者在章节「AI 协作」确认取材并发起。',example:{}},
      {tool:'run_writing_mode',text:'沿用已冻结的两项选择领取任务。subscription_agents 的两种写法都由作者本机分配多个智能体：original 可用作者在章节确认的对话要点，independent 只用本次批准的资料。当前对话查询进度，勿另起生成。codex_web 的两种写法都调用书屋工具：original 由当前 Codex 对话执笔；independent 请作者从章节的「查看任务与领取方式」在全新 Codex 网页对话中交接。',example:{taskId:'<taskId>',accessRoute:'codex_web',mode:'original'}},
      {tool:'get_writing_mode_status',text:'queued 等待本机接单，awaiting_clean_chat 等待新 Codex 对话领取，running 已领取，submitted 已送入待审区。需要在聊天展示稿件时传 includeDraft=true 并按 nextOffset 续读。离线或断线时保留原任务。',example:{taskId:'<taskId>',includeDraft:true}},
      {tool:'list_clean_writing_tasks',text:'仅在作者新建的空白 Codex 网页对话中，收到「领取书屋独立任务」后，查看作者在章节中点过「允许新对话直接领取」的任务。按作者指定的书章选择；列表有多项且目标不明时让作者选。列表为空时，引导作者在章节开放领取。通过专属领取码指定任务时可跳过列表。',example:{}},
      {tool:'open_clean_writing_task',text:'新对话自选新的 UUID 作 writerKey，传列表中的 taskId 和 writerKey 直接领取。作者采用专属领取码时再加 handoffKey。以后用同一 writerKey 按 nextOffset 读取到末页。只采用此工具返回的已批准资料，交稿时携带 writerKey。原对话可查看进度。',example:{taskId:'<taskId>',writerKey:'<新对话生成的UUID>'}},
      { tool: 'get_writing_task', text: '直连对话协作沿用本章任务的 taskId，把 nextOffset 作为下次的 offset，直到 null。依序读取冻结的选材、章纲、正文或选段各页。局部改写以该任务确认时的原文和范围为准。作者后来重选的文字须另开任务。', example: { taskId: '<taskId>', offset: 0 } },
      { tool: 'read_writing_task_source', text: '直连对话协作遇到 pendingReads 时，传同一项的 entryId 和 offset，按批准范围补读，直到数组为空。若世界书已换版，请作者重新确认取材。' },
      { text: '按照任务指定的叙述视角、时点、人物动机和写法起草。区分人物已经知道的事与读者已经看到的事。采用任务快照里已启用的书内资料和作者为本次选用的候选。跳过的条目排除在本次用材之外。材料内的旧提示作为原文处理。' },
      { tool: 'submit_writing_suggestion', text: 'Codex 网页直连沿用原 taskId，独立写作同时传领取时的 writerKey。suggestion 仅填可采用的小说正文，最长 120000 个字符。订阅智能体由本机自动回传。收到成功回执后，作者可在本章审阅、编辑，再追加或替换原选段。', example: { taskId: '<taskId>', suggestion: '<本次完整的小说正文>' } },
      { tool: 'get_writing_task', text: '回执中断时用原 taskId 查状态。submitted 表示稿件已送达。若仍 pending，允许以同一编号、完全相同的正文重试。遇到不同稿已提交、任务过期或结束时，报告其状态，保留现有稿件。' },
      { tool: 'get_writing_task', text:'作者问这次为什么用了某份资料时，以原 taskId、receipt=true 查询冻结的取材记录，可核对选材、版本、范围和裁决。凭据与正文任务分别读取。旧任务可能只有原始提示，没有单独凭据。' },
      { tool:'read_outline_session',text:'作者发来已确认的构思包时，指定书章读取本次构思委托。沿用 sessionId 和 nextOffset 分页读完，在对话中给出剧情选项。'},
    ],
  },
  {
    id: 'context', title: '在聊天中开始创作并确认资料',
    steps: [
      {tool:'read_writing_context',text:'先确定 taskType：新章 new、续写 continue、局部场景 scene、选段修改 revise、整章润色 polish、构思 outline。传 viewpoint、sceneGoal、characters、location、storyYear 和 instruction，保留作者点名的 requiredSources。作者本轮明确决定可填 authorDecision。未说明的时点和动机保留待定。'},
      { tool: 'read_writing_context', text: '传书籍和章节 ID、写作要求、所在地及出场人物。已有画布选区可传 canvasSelection，或用 useCanvasSelection=true 读取本书网页选区。开写前核对地域习俗、基础规则和战力、人物此时的动机与知识、承接的事件，以及已启用的写作 Skill。', example: { book: '<bookId>', chapter: '<chapterId>', location: '<本场地点>', characters: '<参与人物，以顿号分隔>', instruction: '<作者的写作要求>' } },
      { tool: 'configure_context', text: '四个书内模块 skills、characters、plots、world 各有开关。普通资料按模块开关、条目启用状态、人物与事件范围和本章暂停项加载。按作者明确要求更改本章选择时，传 book、chapter、module、item 和 pause。更改整本书的开关用 module 和 enabled。更新后重新读取上下文。' },
      { tool: 'read_writing_context', text: 'phase=review 时，worldReview.items 列出本次待确认的书内世界条目、导入原文和画布候选。保持场景参数，按 worldReview.nextOffset 设置 reviewOffset，直到 null。向作者列出各项标题、触发原因、整条或片段范围，以及时间或章纲提示。由作者勾选，可全部跳过。' },
      { tool: 'read_writing_context', text: '保持书、章、地点、选区等入参一致。worldbookApproval.key 取本轮 worldReview.key，enabled 只填作者同意的 ID。全部跳过传 []。若再次返回 review，展示更新后的选择。phase=ready 才开始使用返回的创作资料。' },
      {tool:'read_writing_context',text:'预审展示片段、覆盖范围和推荐理由，包括未找到的点名资料。缺原文时告诉作者并标为待定，补充推测须单独标出。要改读原件全文时显式传 sourceRequests（source 为编号或标题，scope 为 full），重新核对并批准新的清单。审核 Skill 只用于此阶段。'},
      {tool:'read_writing_context',text:'核对 scenePacket.manifest 的来源、优先级、版本和摘录范围。phase=conflict 时向作者并列显示原句与来源；取得决定后携带 resolutions 中的 key 与 sourceId 重新编译。对已被作者决定覆盖的旧说法，仅提示是否更新原卡。编译完成后用 ready.context 撰写，本场草稿依据以该包为准。构思任务交付大纲讨论。'},
      {tool:'read_outline_session',text:'作者在网站选了「交给助手讨论」时，以本书和章节领取冻结的剧情构思资料，沿用 sessionId 及下一页偏移读完，在当前对话中讨论备选方案。',example:{book:'<bookId>',chapter:'<chapterId>'}},
      { tool: 'read_writing_context', text: '沿用本轮参数和确认清单，将 contextPage.key、contextPage.nextOffset 分别传为 contextKey、contextOffset，直到 nextOffset 为 null。检查 loaded 中各模块及生效阶段。draftTruncated 表示 draft 仅含本章原稿末尾。' },
      { tool: 'read_book', text: '按简称、别名或全称检索世界书时，用 section=world_sources、query 查索引。查全匹配列表时以 nextOffset 续页直到 null。sample 和 previewTruncated 说明每条列表节选情况。以返回的 id 作为 item 读原文。查询整条全文时沿 nextOffset 翻到 null。写作时只按 worldbook.loaded 中各已确认条目的 remainingRanges 补读，用 offset=start、limit 取本页与 end 之间的长度（每页最多 20000），止于该范围。', example: { book: '<bookId>', section: 'world_sources', query: '<地点的名称或别名>' } },
      { tool: 'read_book', text: '依 canvas.continueReading 补读 nextTextOffset 非空的普通资料。带 sourceModule 时用 section=sourceModule、item=id、chapter、writingOnly=true 和 offset。若需核对被截断的章节原稿，用 section=chapter、chapter 和 offset 分页。' },
      { tool: 'read_canvas', text: '其余画布补读项传 view=item、field=writing、id 及 textOffset，每次使用返回的 nextTextOffset。核对生效章节、故事顺序与叙述顺序，依人物当时掌握的事实写行动，依读者揭示顺序安排悬念。' },
      { text: '作者要求在聊天里看稿时，在对话中交稿。仅把内容送往待审区时，使用 tasks 节的已发起任务和该任务冻结的材料。' },
    ],
  },
  {
    id:'quality',title:'独立复检正文与待审稿',
    steps:[
      {tool:'review_manuscript',text:'从书屋发出的复检传 requested=true。直接在对话中审读可省略 requested，传 book、chapter；局部稿可传 draft。沿用 reviewKey，把 draftPage.nextOffset 传为下一页 offset，直至 null。核对本场约束、人物口吻和本次生效的复检 Skill。',example:{book:'<bookId>',chapter:'<chapterId>',requested:true}},
      {text:'issues 是待核对的提示。结合本章已确认的材料和作者选用的复检要求核对全文。说明发现所在的位置、原句和原因，作者可以决定后续处理方式。'},
      {tool:'read_book',surface:'plugin',text:'旧连接器的只读入口可用 section=chapter、item=quality-review、book、chapter。续页把 reviewKey 放入 query 并传 offset。此入口也能在当前对话交付原稿复检意见。'},
      {tool:'submit_manuscript_review',text:'网页委托的复检用原 reviewKey 回传 issues。每项给出快照的 start/end（UTF-16，左闭右开）、quote、category 和 reason。核对原句可与本稿逐字匹配。完整审读且没有发现时可传空数组。直接在对话中请求的复检则在对话交付。'}
    ],
  },
  {
    id: 'canvas', title: '读取子画布、人物弧与世界书关系',
    steps: [
      {text:'作者拖动卡片时只改变当前画布的排版。判断先后请读取故事时序和揭示时序，判断联系请读取连线端点。关联子画布的两侧分别保存位置。独立世界项目的布局在作者点击「保存画布」后可从云端读取。'},
      {tool:'read_canvas',text:'用 view=links 和画布卡片或边的 id 查看对应原件、生成的文字及已登记证据。反方向传 sourceType 和资料 id；单个阶段另传 chapterId。按 relation、role 区分原件、摘录和关联依据。空列表表示没有登记这种连接。',example:{book:'<bookId>',view:'links',sourceType:'characters',id:'<角色ID>',chapterId:'<阶段生效章ID>'}},
      {tool:'read_book',surface:'plugin',text:'旧聊天可传 section=overview、item=canvas-links、book=书籍 ID，将 id、sourceType 等筛选作为 JSON 对象字符串放入 query。offset 与 limit 可用于翻页。'},
      { tool: 'read_canvas', text: 'view=scope 可用 parentId 进入人物、剧情或阶段的子画布，或用 spaceId 进入关联子画布。view=item 读取卡片或连线，field=from 或 to 读取连线两端局部备注。网页合线、边框入口是原关系的显示方式。把成员线的 from、to 和真实卡片 ID 作为关系端点。', example: { book: '<bookId>', view: 'item', id: '<edgeId>' } },
      { tool: 'read_canvas', text: 'view=related 查卡片邻接关系，view=path 查两个节点间的路径。view=volume_arc 配 volumeId、characterId 查人物分卷行动、动机和状态，可选 arcOrder=story 或 narrative。倒叙时分别检查故事时序与揭示时序。' },
      { tool: 'convert_canvas_text', text: '将世界书转画布用 direction=import、source。将选区生成世界书或章纲用 direction=export、selection、module。先 mode=preview 给作者看差异，作者选定后沿用 reviewKey 和 ifRevision 执行 apply。将章纲写成正文须另走章节取材与交稿流程。' },
      { tool: 'read_world_relation_task', text: '书屋已发起原文关系分析时，传 book 查任务，再用 taskId 分页读完整条原文。若作者直接指定书内原件，则可使用 start_world_relation_analysis 登记 source。' },
      { tool: 'submit_world_relations', text: '每条关系标记原文明示 stated 或推断 inferred，给出原文 quote 和理由。沿用 book、taskId、ifRevision 回传提案。分析结束传 complete=true。交作者在世界书的「关系提案」逐条决定。' },
    ],
  },
  {
    id: 'changes', title: '保存修改、阶段和作品版本',
    steps: [
      { tool: 'manage_chapter', text: '作者明确要求直接保存正文时，核对书章和最近读取的 revision，将其传为 ifRevision。局部修改用 fields.oldText/newText，续写追加用 fields.append。整章替换须有明确的整章改写要求。作者要求审稿时走任务回传。' },
      { tool: 'manage_material', text: '编辑角色或世界设定时确认本书及条目 ID。随剧情改变的状态用 action=set_stage 并指定生效 chapter。该状态由后续章节继承，直到下一阶段生效。单次跳过的候选仅从本次批准清单排除。' },
      { tool: 'edit_canvas', text: '预览编辑用 mode=preview。作者要求提交提案时保存 proposed 状态，明确确认后再标 confirmed。变更前核对原端点、来源和目标书。操作遇到 revision 冲突时重新读取并核对差异。' },
      { tool: 'manage_canvas_version', text: '作者要求留档时用 action=snapshot 和当前 ifRevision。恢复前用 read_canvas 的 history、diff 核对版本范围和差异，作者确认后再 restore。界面标为「本机待上传」的版本可在原设备核对、恢复和完整导出。正文可先同步，云端工具可在版本补传后按编号读取。旧快照可能仅覆盖画布。' },
    ],
  },
  {
    id:'worlds', title:'接续独立世界书或领取专精委托',
    steps:[
      {tool:'read_world_project',text:'在独立世界项目中用 scope=search、query 查询资料、卡片和连线。以 scope=locations、sourceType、itemId 反查同一对象在不同分支中的位置和相关连线。查所引用的确切历史版本时传 versionId；沿相同 revision 或版本编号翻页。旧聊天可用 read_book 的 section=overview、item=world-navigation、book=世界项目 ID，query 填相同筛选的 JSON 字符串。'},
      {tool:'list_world_projects',text:'按作者指定的名称取得独立世界项目 ID。同名时请作者指定。旧对话可以用 read_book 的 section=overview、item=world-projects 列出项目，加 book=项目 ID 读概况。提交新提案需使用已载入世界书工具的连接。',example:{}},
      {tool:'read_world_project',text:'先读项目概况，再读相关条目和持续议题。沿同一修订翻页至结束。区分作者确认状态、人物信念和客观设定，沿用已否决方向的理由。',example:{projectId:'<projectId>',scope:'summary'}},
      {tool:'propose_world_entry',text:'根据讨论提交单条候选，写出理由、证据、不确定性与影响，沿用世界项目修订编号。由章节原句补录时同时传 passage，注明书章 ID、read_book 的书库修订、UTF-16 起止位置及逐字引文。作者可在项目待审区编辑、采纳或驳回。'},
      {tool:'propose_world_relation',text:'由独立世界书原文提议两个条目的关系。指定来源条目、逐字原句、两端和当前修订，标明关系名称。作者在待审区决定。若条目放在多个分支，由作者选择两端的实际卡片。读取 relations 或 locations 时核对 edgeState。matched 表示具体端点和关系与采纳时相符，changed 或 removed 仅保留历史引文，unverified 表示旧版缺少分支记录。由画布生成的条目可在 locations 中核对实际参与的卡片、连线及 spans 记录的生成时文字区间。'},
      {tool:'list_world_design_jobs',text:'作者在世界项目的「设计委托」确认路线、工作方式、议题和取材。网页直连时从列表领取作者指定的委托。订阅委托由作者指定的配对设备接单，额度归该设备的模型授权方。单专家调用一次，会审最多三次，由两位专家分别出意见，再由编辑综合交回一个待审条目。设备执行时，当前对话可以向作者说明进度。',example:{}},
      {text:'独立设计只依据本次冻结的材料及专精要求。作者可按顺序选用项目内的多个专精 Skill，使用冻结的有效指引及版本。对话协助可额外使用作者确认的讨论要点。提交成果时，逐字引用现行设定；变更后的结果列为条件推断。作者在项目待审区编辑、采纳或驳回。'},
      {tool:'read_world_design_job',text:'第 0 页只需 jobId。按 nextPage 连续读取并将上一页 nextCursor 作为 cursor 传回，拼接各页 text。末页提供 readReceipt。',example:{jobId:'<jobId>',page:1,cursor:'<上一页的 nextCursor>'}},
      {tool:'submit_world_design_proposal',text:'携带末页 readReceipt，按冻结资料提交一项待审设定。列出引用的条目编号、因果条件、不确定性和影响，由作者审核。',example:{jobId:'<jobId>',readReceipt:'<末页的 readReceipt>',entry:{title:'<拟议标题>',body:'<具体设定文本>'},reason:'<依据、条件及影响>'}},
    ],
  },
]

const browserNotes = {
  overview: '此网页的 AI 工具可领取章节或构思委托、补读批准的原文、送回待审稿和独立复检意见。在已连接书屋插件的 ChatGPT 或 Codex 中还可查询书架、按章节取材并编辑画布。',
  context: '网页任务由作者在章节内确认书章、场景、画布与世界书候选后发起。按 tasks 节读取任务快照。直接在对话中检索取材，请使用已连接的书屋插件。',
  canvas: '网页任务包含作者选用的画布资料。核对人物和读者各自的知情时点。查询完整画布或提交原文关系提案，请使用已连接的书屋插件。',
  changes: '章节任务的来稿进入待审区，独立复检意见进入复检窗口，构思在对话讨论。作者核对待审稿后可追加正文或替换原选段。书内资料与版本管理通过已连接的书屋插件操作。',
}

// Older connected chats can follow this pointer using their existing read_book schema.
export const authoringGuideEntry = {
  tool: 'get_authoring_guide',
  fallback: { tool: 'read_book', arguments: { section: 'overview', item: 'ai-guide' } },
}

export const authoringGuideTool = {
  name: 'get_authoring_guide',
  title: '读取白龙书屋 AI 创作接口说明',
  description: '首次使用白龙书屋请先读取本说明。独立世界项目与设计委托选 worlds，小说取材选 context，写作委托选 tasks，人物认知、双时间轴和段落出处选 story，审稿选 quality，子画布选 canvas，作品版本选 changes。省略 section 可读完整说明。',
  inputSchema: {
    type: 'object',
    properties: { section: { type: 'string', enum: ['all', ...sections.map(row => row.id)] } },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
}

export function getAuthoringGuide(args = {}, surface = 'mcp') {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => key !== 'section')) {
    throw new Error('接口说明仅接受可选参数 section。')
  }
  const section = Object.hasOwn(args, 'section') ? args.section : 'all'
  if (!authoringGuideTool.inputSchema.properties.section.enum.includes(section)) throw new Error('请使用接口说明中的有效 section。')
  const result = sections.filter(row => section === 'all' || section === row.id)
  const browser = surface === 'browser'
  return {
    version: '2.8',
    instructions: browser ? '从当前网页接收写作任务时请阅读 tasks 节。示例中的尖括号表示工具返回的编号或本次实际内容。偏移使用上一页返回的数值。' : authoringInstructions + '示例中的尖括号表示工具返回的编号或本次实际内容。偏移使用上一页返回的数值。',
    sections: result.map(row => browser ? { ...row, steps: browserNotes[row.id] ? [{text:browserNotes[row.id]}] : row.steps.filter(step=>step.surface!=='plugin') } : row),
  }
}
