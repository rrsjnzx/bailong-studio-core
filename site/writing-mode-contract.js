const id={type:'string',description:'作者在章节确认取材后发出的任务编号。'}
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
export const accessRoutes=[
  {accessRoute:'subscription_agents',title:'订阅额度 · 多智能体协作',executor:'author_device',requires:['enabled_device','open_bookshop_tab']},
  {accessRoute:'codex_web',title:'Codex 网页直接接入',executor:'codex_web'}
]
export const writingModes=[
  {mode:'original',title:'对话协助'},
  {mode:'independent',title:'独立写作'}
]
const routeField={type:'string',enum:accessRoutes.map(row=>row.accessRoute)}
const modeField={type:'string',enum:writingModes.map(row=>row.mode)}
export const writingModeTools=[
  {name:'propose_chapter_conversation_notes',title:'提议本章可沿用的讨论要点',description:'仅在作者要求把本次讨论带入章节写作时使用。将作者要求的摘要送往指定书章供作者勾选编辑。仅保存最新提案；作者确认取材后才可进入对话协助。',inputSchema:schema({bookId:{type:'string'},chapterId:{type:'string'},notes:{type:'string',minLength:1,maxLength:12000}},['bookId','chapterId','notes']),annotations:{idempotentHint:true,destructiveHint:false}},
  {name:'get_writing_modes',title:'查看接入和写作方式',description:'检查作者保存的接入方式、写作方式及本机接单状态。未选择时请作者从书屋 AI 接口页选择。',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'run_writing_mode',title:'按作者所选方式领取章节任务',description:'使用书屋中作者确认的接入方式与写作方式。可传两个选择核对。订阅任务交给作者设备上的多智能体；Codex 对话协助在当前聊天处理；Codex 独立写作由作者打开全新聊天领取。',inputSchema:schema({taskId:id,accessRoute:routeField,mode:modeField},['taskId']),annotations:{idempotentHint:true,destructiveHint:false}},
  {name:'list_clean_writing_tasks',title:'查看作者开放给新对话的任务',description:'在作者新开的空白 Codex 聊天中查看本书屋账号开放领取的任务编号与章节标题。多项待领时让作者指定一项。',inputSchema:schema({}),annotations:{readOnlyHint:true}},
  {name:'open_clean_writing_task',title:'在新 Codex 聊天领取独立稿',description:'仅在作者新开的空白 Codex 聊天使用。用 list_clean_writing_tasks 返回的 taskId 及新生成的随机 UUID v4 writerKey 领取。如果作者使用私密交接码，首次额外传 handoffKey。按 nextOffset 与同一 writerKey 分页读完冻结资料，写好后用同一 writerKey 调用 submit_writing_suggestion。',inputSchema:schema({taskId:id,handoffKey:{type:'string'},writerKey:{type:'string'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:32000}},['taskId','writerKey']),annotations:{idempotentHint:true,destructiveHint:false}},
  {name:'get_writing_mode_status',title:'查看进度与待审稿',description:'查看接入方式、写作方式、任务状态。需要回读待审稿时传 includeDraft=true，按 nextOffset 读完。',inputSchema:schema({taskId:id,includeDraft:{type:'boolean'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:16000}},['taskId']),annotations:{readOnlyHint:true}}
]
