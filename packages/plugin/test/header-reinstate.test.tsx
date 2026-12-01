/**
 * 员工详情页头部的「恢复在岗」按钮：
 * - 员工停用时，头部（「查看状态」左边）直接有「恢复在岗」，点了调用 onTogglePause（HubPage 里走 lifecycleAction 的 reinstate，
 *   与收件箱告警卡上的「恢复在岗」同一个命令）；
 * - 在岗、归档、不是员工私聊时不显示；
 * - 命令没结束前按钮不可再点，防止连点；
 * - 「更多」菜单里不再重复放「恢复在岗」，在岗时仍有「停用」。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThreadPane } from '../src/client/components/ThreadPane.js'
import type { ThreadView } from '../src/shared/views.js'
import { createHookHost } from './helpers/hook-host.js'
import { findElements, type StubElement } from './helpers/jsx-runtime-stub.js'

vi.mock('react', async () => (await import('./helpers/hook-host.js')).reactFacade)
afterEach(() => { vi.unstubAllGlobals() })

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && node !== null && 'props' in node) return textOf((node as StubElement).props.children)
  return ''
}
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }
const headerReinstate = (tree: unknown): StubElement | undefined =>
  findElements(tree, 'button').find(button => button.props['data-testid'] === 'ah-header-reinstate')
const menuButtons = (tree: unknown): string[] => {
  const menu = findElements(tree, 'div').find(div => div.props.id === 'ah-thread-more')
  return menu ? findElements(menu, 'button').map(textOf) : []
}

const thread = { threadId: 'bot-yan', title: '研究员', messages: [], hasMore: false, oldestId: null } as unknown as ThreadView
function props(staffStatus: 'on_duty' | 'suspended' | 'archived' | null, onTogglePause: () => void | Promise<void> = () => undefined) {
  return {
    threadId: thread.threadId, thread, loading: false,
    header: { name: '研究员', roleLabel: '调研', activityText: '已停用（你停用的）', nextThinkText: null, staffStatus, thinking: false },
    inputPlaceholderName: '研究员', banner: null, onBannerDismiss: () => undefined, onLoadEarlier: () => undefined,
    onSend: async () => undefined, actions: { onPick: async () => null }, busyInboxId: null, onRetry: () => undefined,
    error: null, onOpenSession: () => undefined, onTogglePause, onInterrupt: () => undefined,
    rightCollapsed: true, onExpandRight: () => undefined,
  } as never
}

describe('员工头部「恢复在岗」', () => {
  it('停用时显示，位置在「查看状态」左边', () => {
    const tree = createHookHost().render(ThreadPane, props('suspended'))
    const button = headerReinstate(tree)!
    expect(textOf(button)).toBe('恢复在岗')
    const order = findElements(tree, 'button').map(b => b.props['data-testid'] ?? textOf(b))
    expect(order.indexOf('ah-header-reinstate')).toBeLessThan(order.indexOf('ah-detail-open'))
  })

  it('在岗、归档、非员工私聊时不显示', () => {
    for (const status of ['on_duty', 'archived', null] as const) {
      expect(headerReinstate(createHookHost().render(ThreadPane, props(status)))).toBeUndefined()
    }
  })

  it('点了调用 onTogglePause；命令结束前不可再点，结束后恢复可点', async () => {
    let finish: () => void = () => undefined
    const toggle = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const host = createHookHost()
    const view = (): unknown => host.render(ThreadPane, props('suspended', toggle))
    ;(headerReinstate(view())!.props.onClick as () => void)()
    expect(toggle).toHaveBeenCalledTimes(1)
    const busy = headerReinstate(view())!
    expect(busy.props.disabled).toBe(true)
    ;(busy.props.onClick as () => void)()
    expect(toggle).toHaveBeenCalledTimes(1)
    finish()
    await flush()
    expect(headerReinstate(view())!.props.disabled).toBe(false)
  })

  it('命令失败（被拒）也会恢复可点', async () => {
    const toggle = vi.fn(() => Promise.reject(new Error('x')))
    const host = createHookHost()
    const view = (): unknown => host.render(ThreadPane, props('suspended', toggle))
    ;(headerReinstate(view())!.props.onClick as () => void)()
    await flush()
    expect(headerReinstate(view())!.props.disabled).toBe(false)
  })

  it('「更多」菜单：停用时不再重复「恢复在岗」；在岗时仍有「停用」', () => {
    expect(menuButtons(createHookHost().render(ThreadPane, props('suspended')))).not.toContain('恢复在岗')
    expect(menuButtons(createHookHost().render(ThreadPane, props('on_duty')))).toContain('停用')
  })
})
