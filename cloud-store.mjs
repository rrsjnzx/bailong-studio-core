import { emptyLibrary, normalizeLibrary } from './site/books.js'
import { cloudDocument,shelfByteLimit } from './site/cloud-document.js'
import {narrativeBackupStatements,recoverNarrativeFields,recoverCanvasLinkFields} from './narrative-compat.mjs'

export const maxLibraryBytes = shelfByteLimit
const partSize = 180_000
const encoder = new TextEncoder()

export class LibraryError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export async function readLibrary(db, user, knownRevision) {
  if (knownRevision) {
    const head = await db.prepare('SELECT revision FROM writing_library WHERE user_id = ?').bind(user).first()
    if (head?.revision === knownRevision) return { revision: knownRevision, unchanged: true }
  }
  const { results } = await db.prepare(`SELECT l.revision, p.body,0 AS supplemental,p.part FROM writing_library l
    JOIN writing_library_parts p ON l.user_id = p.user_id WHERE l.user_id = ?
    UNION ALL SELECT l.revision,n.body,1 AS supplemental,n.part FROM writing_library l
    JOIN narrative_compat_parts n ON n.user_id=l.user_id AND n.revision<>l.revision
    WHERE l.user_id=?
    UNION ALL SELECT l.revision,c.body,2 AS supplemental,c.part FROM writing_library l
    JOIN canvas_link_compat_parts c ON c.user_id=l.user_id AND c.revision<>l.revision
    WHERE l.user_id=? ORDER BY supplemental,part`).bind(user,user,user).all()
  if (!results.length) return { revision: null, document: emptyLibrary() }
  const revision=results[0].revision
  const source=results.filter(row=>!row.supplemental).map(row=>row.body).join('')
  const document=recoverNarrativeFields(results.filter(row=>row.supplemental===1),JSON.parse(source))
  return { revision, document:recoverCanvasLinkFields(results.filter(row=>row.supplemental===2),document) }
}

export function validatedDocument(input) {
  if (input?.version !== 2 || !Array.isArray(input.books)) throw new LibraryError('书架数据格式有误。')
  try { return cloudDocument(normalizeLibrary(input)) } catch { throw new LibraryError('书籍或章节数据格式有误。') }
}

export async function saveLibrary(db, user, expected, document, reviewedTask, worldGrant) {
  const raw = JSON.stringify(document)
  if (encoder.encode(raw).length > maxLibraryBytes) throw new LibraryError('书库内容过大，暂时无法保存此次修改。', 413)
  const revision = crypto.randomUUID()
  if(worldGrant&&(expected===null||reviewedTask))throw new LibraryError('共享引用需基于已同步的作品。',409)
  const head = worldGrant
    ? worldGrant.id?db.prepare('UPDATE writing_library SET revision=?,updated_at=? WHERE user_id=? AND revision=? AND EXISTS (SELECT 1 FROM world_reference_grants WHERE id=? AND recipient=? AND project_id=? AND version_id=? AND revoked=0)')
      .bind(revision,Date.now(),user,expected,worldGrant.id,user,worldGrant.projectId,worldGrant.versionId)
    : db.prepare('UPDATE writing_library SET revision=?,updated_at=? WHERE user_id=? AND revision=? AND EXISTS (SELECT 1 FROM world_project_versions WHERE user_id=? AND project_id=? AND id=?)').bind(revision,Date.now(),user,expected,user,worldGrant.projectId,worldGrant.versionId)
    : expected === null
    ? db.prepare('INSERT INTO writing_library (user_id, revision, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING').bind(user, revision, Date.now())
    : reviewedTask
      ? db.prepare(`UPDATE writing_library SET revision = ?, updated_at = ? WHERE user_id = ? AND revision = ?
          AND EXISTS (SELECT 1 FROM writing_tasks WHERE user_id = ? AND task_id = ? AND status = 'submitted' AND review_version = ?)`)
        .bind(revision, Date.now(), user, expected, user, reviewedTask.id, reviewedTask.version)
      : db.prepare('UPDATE writing_library SET revision = ?, updated_at = ? WHERE user_id = ? AND revision = ?').bind(revision, Date.now(), user, expected)
  const parts = []
  for (let start = 0; start < raw.length;) {
    let end = Math.min(start + partSize, raw.length)
    if (raw.charCodeAt(end - 1) >= 0xd800 && raw.charCodeAt(end - 1) <= 0xdbff) end -= 1
    parts.push(db.prepare(`INSERT INTO writing_library_parts (user_id, part, body)
      SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM writing_library WHERE user_id = ? AND revision = ?)
      ON CONFLICT(user_id, part) DO UPDATE SET body = excluded.body`).bind(user, parts.length, raw.slice(start, end), user, revision))
    start = end
  }
  const remove = db.prepare(`DELETE FROM writing_library_parts WHERE user_id = ? AND part >= ?
    AND EXISTS (SELECT 1 FROM writing_library WHERE user_id = ? AND revision = ?)`).bind(user, parts.length, user, revision)
  const statements = [head, ...parts, remove,...narrativeBackupStatements(db,user,revision,document)]
  if (reviewedTask) {
    statements.push(db.prepare(`UPDATE writing_tasks SET status = 'applied', review = NULL, suggestion = ''
      WHERE user_id = ? AND task_id = ? AND EXISTS (SELECT 1 FROM writing_library WHERE user_id = ? AND revision = ?)`)
      .bind(user, reviewedTask.id, user, revision))
  }
  const [result] = await db.batch(statements)
  if (!result.meta.changes) throw new LibraryError('书库刚被另一处修改。请重新读取后再试。', 409)
  return revision
}
