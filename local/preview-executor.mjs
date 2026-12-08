import {LibraryError} from '../cloud-store.mjs'
import {executionRow} from '../execution-choice.mjs'
import {frozenDeviceContext,getWritingTask,submitWritingTask,taskPattern} from '../writing-tasks.mjs'

export const previewText = '本条是书屋用于验证回稿流程的占位文本。'

// This adapter is intentionally deterministic. Replace the generate callback
// with a provider under your own deployment and authorization boundary.
export function createPreviewExecutor({DB,BUCKET,user,generate=()=>previewText}) {
  return async function submit(taskId) {
    if (!taskPattern.test(taskId ?? '')) throw new LibraryError('任务编号无效。',400)
    const task = await getWritingTask(DB,user,{taskId,limit:1})
    if (task.status === 'submitted') return {taskId,submitted:true}
    if (task.source==='third_party_chat') throw new LibraryError('请在领取此任务的 AI 对话中完成回稿。',409)
    const choice = await executionRow(DB,user,taskId)
    if (choice?.access_route !== 'codex_web' || choice.mode !== 'original') {
      throw new LibraryError('此发行版的模拟执行器仅接收页面创建的本地演示任务。',409)
    }
    const context = await frozenDeviceContext(DB,user,BUCKET,taskId,500000)
    const suggestion = await generate({taskId,context,bookId:task.bookId,chapterId:task.chapterId})
    await submitWritingTask(DB,user,taskId,suggestion,BUCKET)
    return {taskId,submitted:true}
  }
}
