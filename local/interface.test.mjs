import assert from 'node:assert/strict'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {makeBook, makeChapter} from '../site/books.js'
import {cloudDocument} from '../site/cloud-document.js'
import {clientPath, readClientToken} from './mcp-access.mjs'
import {startStudio} from './server.mjs'

test('material edits and approved chapter drafts use the same workspace', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'studio-test-'))
  const studio = await startStudio({directory, port:0, aiAccess:'edit'})
  try {
    const library = async () => (await fetch(studio.origin + '/api/library')).json()
    const empty = await library()
    assert.deepEqual(empty.document.books, [])
    const book = makeBook('B1')
    const chapter = makeChapter('C1', '', {manuscript:'M0'})
    book.chapters.push(chapter)
    book.records.world.push({id:'e1', title:'E1', body:'V1', rule:'always', enabled:true})
    const saved = await fetch(studio.origin + '/api/library', {
      method:'PUT', headers:{Origin:studio.origin, 'Content-Type':'application/json'},
      body:JSON.stringify({revision:empty.revision, document:cloudDocument({...empty.document, books:[book]})}),
    })
    assert.equal(saved.ok, true)
    const token = await readClientToken(directory)
    async function invoke(name, args) {
      const reply = await fetch(studio.origin + clientPath, {
        method:'POST',
        headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}}),
      })
      assert.equal(reply.status, 200)
      const {result} = await reply.json()
      return result
    }
    function value(result) {
      assert.ok(!result.isError, result.content[0].text)
      return result.structuredContent ?? JSON.parse(result.content[0].text)
    }
    const material = value(await invoke('read_book', {book:book.id, section:'world', item:'e1'}))
    value(await invoke('manage_material', {book:book.id, module:'world', action:'update', item:'e1',
      ifRevision:material.revision, fields:{body:'VALUE_2'}}))
    const scene = {book:book.id, chapter:chapter.id, taskType:'continue', instruction:'I1'}
    const selection = value(await invoke('read_writing_context', scene))
    assert.equal(selection.phase, 'review')
    const request = {...scene, requestId:'r1', ifRevision:selection.revision}
    assert.equal((await invoke('prepare_chat_draft', request)).isError, true)
    const {taskId} = value(await invoke('prepare_chat_draft', {
      ...request, worldbookApproval:{key:selection.worldReview.key, enabled:['e1']},
    }))
    const context = value(await invoke('get_writing_task', {taskId}))
    assert.ok(context.prompt.includes('VALUE_2'))
    assert.ok(!(await invoke('submit_writing_suggestion', {taskId, suggestion:'M1'})).isError)
    const review = await (await fetch(studio.origin + '/api/collaboration?id=' + taskId)).json()
    assert.equal(review.suggestion, 'M1')
    assert.equal((await library()).document.books[0].chapters[0].manuscript, 'M0')
  } finally {
    await studio.close()
    await rm(directory, {recursive:true, force:true})
  }
})
