export const narrativeTypes={line:'剧情线',event:'事件',object:'对象',hook:'钩子',mark:'钩子进展',fact:'待追踪事实',knowledge:'认知变化',reveal:'向读者揭示',citation:'来源判断',note:'灵感备注'}
export const knowledgeStates={unknown:'不知',rumor:'听说',suspect:'怀疑',mistaken:'误信',certain:'自以为确定',confirmed:'已确认',corrected:'已纠正'}
export const hookStages={plant:'埋设',echo:'呼应',partial:'部分揭示',resolve:'回收'}
export const lineKinds={visible:'明线',hidden:'暗线'}
export const roles={line:'推进线',parent:'所属主线',object:'涉及对象',hookLine:'所属线',target:'勾住对象',hook:'推进钩子',event:'发生于事件',fact:'涉及事实',actor:'认知持有人',before:'先于'}
export const rolesFor={line:{parent:'line'},event:{line:'line',object:'object',before:'event'},object:{},fact:{},hook:{hookLine:'line',target:'object'},mark:{hook:'hook',event:'event'},knowledge:{actor:'object',fact:'fact',event:'event'},reveal:{fact:'fact',event:'event'},citation:{},note:{}}
export const sourceJudgments={supports:'原文佐证',inference:'作者推断',conflict:'资料冲突',unsupported:'尚无依据'}
export function check(ok,message){if(!ok)throw Error(message)}
export function trim(s,max,required=false){check(typeof s==='string'&&s.length<=max&&(!required||s.trim()),'叙事记录的内容或长度有误。');return s}
export function enumValue(v,set){check(Object.hasOwn(set,v),'叙事记录类型无效。');return v}

export const storySourceTypes=['plots','world','characters','world_sources','skills','chapters','narrative']
export function storyReference(o){
  check(o&&storySourceTypes.includes(o.type),'资料类型无效。')
  const ref={type:o.type,id:trim(o.id,220,true),title:trim(o.title||'',500),version:trim(o.version||'',128),quote:trim(o.quote||'',2400)}
  if(o.chapterId)ref.chapterId=trim(o.chapterId,220,true)
  if(o.field)ref.field=enumValue(o.type==='chapters'&&o.field==='scene.brief'?'brief':o.field,{body:1,role:1,voice:1,relationships:1,manuscript:1,brief:1,belief:1,evidence:1,publicStatement:1})
  if(o.start!=null||o.end!=null){
    check(Number.isSafeInteger(o.start)&&o.start>=0&&Number.isSafeInteger(o.end)&&o.end>=o.start&&o.end-o.start===ref.quote.length,'来源引文范围无效。')
    ref.start=o.start;ref.end=o.end
  }
  if(o.before)ref.before=trim(o.before,100)
  if(o.after)ref.after=trim(o.after,100)
  return ref
}

export function validateStoryRecord(value){
  if(value==null)return null
  const type=enumValue(value.type,narrativeTypes),out={type}
  if(type==='line')out.visibility=enumValue(value.visibility||'visible',lineKinds)
  if(type==='event'&&value.dateLabel)out.dateLabel=trim(value.dateLabel,160)
  if(type==='knowledge'){
    out.state=enumValue(value.state,knowledgeStates)
    out.belief=trim(value.belief||'',12000,out.state!=='unknown')
    out.evidence=trim(value.evidence||'',12000,out.state!=='unknown')
    if(value.credibility)out.credibility=trim(value.credibility,500)
    out.publicStatement=trim(value.publicStatement||'',12000)
  }
  if(type==='mark')out.stage=enumValue(value.stage,hookStages)
  if(type==='citation'){
    out.judgment=enumValue(value.judgment||'supports',sourceJudgments)
    if(value.chapterId)out.chapterId=trim(value.chapterId,220,true)
  }
  if(type==='object')out.category=trim(value.category||'人物',120,true)
  if(value.references!==undefined){
    check(Array.isArray(value.references)&&value.references.length<=80,'每条叙事记录最多可登记 80 份补充依据。')
    out.references=value.references.map(storyReference)
  }
  if(value.origin){
    const ref=storyReference(value.origin)
    // Earlier clients validate the primary origin against a fixed field set.
    // Keep newer anchor context in the versioned references list.
    if(ref.before||ref.after||ref.field&&!['body','role','voice','relationships'].includes(ref.field)){
      out.references=[ref,...out.references||[]]
      check(out.references.length<=80,'每条叙事记录最多可登记 80 份补充依据。')
    }else out.origin=ref
  }
  if(value.anchor){
    const a=value.anchor
    check(Number.isSafeInteger(a.start)&&a.start>=0&&Number.isSafeInteger(a.end)&&a.end>a.start&&a.end-a.start===a.quote?.length&&/^[0-9a-f]{64}$/u.test(a.version),'段落锚点无效。')
    out.anchor={chapterId:trim(a.chapterId,220,true),start:a.start,end:a.end,quote:trim(a.quote,24000,true),before:trim(a.before||'',100),after:trim(a.after||'',100),version:a.version}
  }
  return out
}
export function validateStoryRole(value){return enumValue(value,roles)}
