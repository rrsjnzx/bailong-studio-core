export function connectionHelp() {
  return '<ol><li>在已连接书屋的 AI 对话里指定书籍、章节和本次要求。</li><li>在对话里确认采用的资料，AI 会把候选正文送回本章待审区。</li><li>在章节待审区核对和编辑候选，再决定追加正文或替换原选段。</li></ol>'
}

export function connectionPage() {
  return '<section class="view-head"><h1>AI 接入</h1><p>在支持 MCP 的第三方 AI 对话里查书屋、编辑资料和回传待审稿。</p></section>'+
    '<section class="connection-box"><h2>第三方 MCP 连接</h2><p data-client-mcp-state role="status">正在查本机接入状态…</p>'+
    '<p>首次使用时，以 <code>node local/server.mjs --ai-access edit</code> 启动书屋，并在 AI 客户端添加本机 MCP 命令 <code>node local/mcp-stdio.mjs</code>。客户端配置使用脚本的绝对路径。非默认端口和数据目录须两边一致。</p>'+
    connectionHelp()+'</section><section class="connection-box"><h2>内置演示</h2><p>可以在章节 AI 协作面板发起任务，再点「生成演示回稿」，体验固定样稿如何进入待审。</p></section>'
}

export async function mountConnectionStatus(status) {
  try {
    const response=await fetch('/api/local-ai',{cache:'no-store'})
    if (!response.ok) throw Error()
    const {access}=await response.json()
    status.textContent=access==='edit'?'已开启 · 读取、编辑和回稿':access==='read'?'已开启 · 只读':'本机第三方接入尚未开启'
  } catch { status.textContent='暂时读不到本机接入状态' }
}
