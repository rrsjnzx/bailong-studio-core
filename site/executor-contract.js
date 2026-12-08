export const executorRoles = ['brief','writer','reviewer']
export const executorLabels = ['资料编辑','执笔','审稿']
export const executorProtocol = 3
export const preflightFailures={
  signin_required:'订阅授权需重新登录',model_unavailable:'设备没有本任务锁定的模型',no_visible_models:'账号没有可用模型',
  device_not_paired:'本机尚未授权此书屋',device_busy:'设备正在处理其他任务',context_too_large:'本次资料超出设备容量',
}
export const leaseMs = 90000
export function chapterLengthRange(min,max){
  if(min==null&&max==null)return null
  if(!Number.isInteger(min)||!Number.isInteger(max)||min<1||max<min||max>120000)throw Error('请填写完整的正文字数范围，最少 1 字、最多 120000 字。')
  return {min,max}
}
export function chapterLengthCheck(text,min,max){
  const range=chapterLengthRange(min,max)
  if(!range||(typeof text!=='string'&&!Number.isInteger(text)))return null
  const actual=typeof text==='string'?countChapterText(text):text,passed=actual>=min&&actual<=max
  return {actual,min,max,passed,message:`正文字数 ${actual}，作者要求 ${min}–${max} 字。${passed?'符合篇幅要求。':'篇幅需要复核。'}`}
}
export const countChapterText=text=>(text.match(/[\p{L}\p{N}]/gu)||[]).length
export const executorPhaseLabels = {
  ready:'等待设备', leased:'已领取，准备执行', started:'正在执行', uncertain:'执行费用或回执待核对',
  delivery:'已完成审稿，等待送达', blocked:'取材或任务已变化，请回章节核对', done:'已送入待审区', cancelled:'已取消', expired:'已到期',
}
