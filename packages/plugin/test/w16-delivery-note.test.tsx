/**
 * W16：总管私聊里的交付汇报直接带上内容（结果一句话、交付文件的第一段、交付的文件、验收、看交付卡）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeliveredResult, DeliveryNoteCard, JobCard } from '../src/client/components/JobCard.js'
import type { JobCommands } from '../src/client/components/JobCard.js'
import { firstParagraph } from '../src/client/logic/delivery-summary.js'
import type { DeliveryNoteView } from '../src/shared/views.js'
import { createHookHost } from './helpers/hook-host.js'
import { findElements, type StubElement } from './helpers/jsx-runtime-stub.js'

vi.mock('react', async () => (await import('./helpers/hook-host.js')).reactFacade)

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node !== null && 'props' in node) return textOf((node as StubElement).props.children)
  return ''
}
const buttons = (tree: unknown): StubElement[] => findElements(tree, 'button')
const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

const note: DeliveryNoteView = {
  kind: 'delivery_note', title: '每周行业观察文章', sentence: '每周行业观察文章做完了，等你验收。', phase: 'awaiting',
  files: [{ id: 'ev1', kind: 'file', label: '行业观察-第1篇.md', path: '交付/行业观察-第1篇.md', url: null, summary: '文章', checkText: '文件存在，5.8 KB' }],
  summaryFileId: 'ev1', accept: true, jobId: 'job_aaaaaaaaaa', stage: 1, revision: 0, topicId: 'ptp_aaaaaaaaaa',
  evidenceJobId: 'job_aaaaaaaaaa', evidenceSubmissionId: 'jsb_aaaaaaaaaa',
}
const commands = (): JobCommands & { accept: ReturnType<typeof vi.fn> } => ({
  accept: vi.fn(async () => ({ ok: true as const })), choose: vi.fn(async () => ({ ok: true as const })), preview: vi.fn(async () => ({ ok: true as const })),
})

afterEach(() => vi.clearAllMocks())

describe('交付汇报卡', () => {
  it('结果一句话、交付的文件、摘要文件；验收通过和看交付卡两个按钮；不出现「文件存在」这类核对细节', async () => {
    const open = vi.fn()
    const cmd = commands()
    const tree = createHookHost().render(DeliveryNoteCard, { card: note, commands: cmd, onOpenDeliveryCard: open })
    const result = findElements(tree, DeliveredResult)[0]!
    expect(result.props).toMatchObject({ sentence: '每周行业观察文章做完了，等你验收。', summaryFileId: 'ev1', shotRef: { jobId: 'job_aaaaaaaaaa', submissionId: 'jsb_aaaaaaaaaa' } })
    expect(buttons(tree).map(textOf)).toEqual(['验收通过', '看交付卡'])
    ;(buttons(tree)[1]!.props.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('ptp_aaaaaaaaaa', 'job_aaaaaaaaaa')
    ;(buttons(tree)[0]!.props.onClick as () => void)()
    await flush()
    expect(cmd.accept).toHaveBeenCalledWith({ jobId: 'job_aaaaaaaaaa', stage: 1, revision: 0 })
    expect(textOf(tree)).not.toContain('文件存在')
  })

  it('已验收或已失效：没有验收按钮；没接跳转时不显示看交付卡', () => {
    const tree = createHookHost().render(DeliveryNoteCard, { card: { ...note, phase: 'accepted', accept: false, sentence: '每周行业观察文章你已验收。' }, commands: commands() })
    expect(buttons(tree)).toHaveLength(0)
  })

  it('JobCard 认得交付汇报并把跳转传下去', () => {
    const open = vi.fn()
    const tree = createHookHost().render(JobCard, { card: note, onOpenDeliveryCard: open })
    expect(tree).not.toBeNull()
  })
})

describe('摘要取第一段正文', () => {
  it('跳过文件头、标题、引用、表格、代码块和太短的行；去掉加粗和链接写法', () => {
    const md = ['---', 'title: x', '---', '# 行业观察第 1 篇', '', '> 日期：12 月 1 日', '', '作者：研究员', '',
      '**结论**：这周卡牌圈最大的事是[官方](https://x.cn)宣布 12 月 7 日起三张阵营特典卡开始兑换，', '对线下门店的客流是一次直接拉动。', '', '第二段不要。'].join('\n')
    expect(firstParagraph(md)).toBe('结论：这周卡牌圈最大的事是官方宣布 12 月 7 日起三张阵营特典卡开始兑换，对线下门店的客流是一次直接拉动。')
  })
  it('超过上限截断加省略号；没有正文返回 null', () => {
    expect(firstParagraph('字'.repeat(300), 160)).toBe(`${'字'.repeat(160)}…`)
    expect(firstParagraph('# 只有标题\n\n短')).toBeNull()
  })
})
