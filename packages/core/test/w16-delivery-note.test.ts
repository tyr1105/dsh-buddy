/**
 * W16：总管私聊的交付汇报卡（视图与真实流程）；停用提示同一句不重复。
 */
import { describe, expect, it } from 'vitest';
import { jobCardView } from '../src/api/job-card-views.js';
import { DeliveryNoteViewSchema } from '../src/api/job-view-schemas.js';
import { announceParticipantOff } from '../src/job/participants.js';
import { delivered, threadOf, tick, MINUTE } from './p74f-fixtures.js';

describe('总管私聊的交付汇报', () => {
  it('交付时落一张汇报卡（不是「内容在这件事的主题里」），视图通过 schema；验收后同一张卡变成「你已验收」、没有验收按钮', async () => {
    const { fix, job } = await delivered();
    const rows = threadOf(fix.ctx, fix.chief.id).filter(row => row.kind === 'job_card' && row.refId?.startsWith('deliverynote:'));
    expect(rows).toHaveLength(1);
    const view = jobCardView(fix.ctx, rows[0]!.refId);
    expect(DeliveryNoteViewSchema.safeParse(view).success).toBe(true);
    expect(view).toMatchObject({ kind: 'delivery_note', phase: 'awaiting', accept: true, topicId: job.topicId });
    // 线程视图里同样带上这张卡（界面据此画）。
    expect(fix.hub.api.thread(fix.chief.id).messages.some(row => row.jobCard?.kind === 'delivery_note')).toBe(true);
    expect(await fix.hub.api.acceptJob({ jobId: job.id, stage: job.stage })).toMatchObject({ ok: true });
    expect(jobCardView(fix.ctx, rows[0]!.refId)).toMatchObject({ phase: 'accepted', accept: false, sentence: '会员定价页你已验收。' });
  });

  it('巡检补齐交付时不重复落汇报卡', async () => {
    const { fix } = await delivered();
    const count = () => threadOf(fix.ctx, fix.chief.id).filter(row => row.kind === 'job_card' && row.refId?.startsWith('deliverynote:')).length;
    expect(count()).toBe(1);
    await tick(fix, MINUTE);
    await tick(fix, MINUTE);
    expect(count()).toBe(1);
  });
});

describe('停用提示不重复', () => {
  it('同一件事连着说两次只落一句；同名的两件事一次停用也只落一句', async () => {
    const { fix, job } = await delivered();
    const bot = fix.ctx.store.table('bots').get(fix.engineer.id)!;
    const lines = () => threadOf(fix.ctx, fix.chief.id).filter(row => row.kind === 'system' && row.text.includes('已停用'));
    const twin = { ...job, id: 'job_bbbbbbbbbb' };
    announceParticipantOff(fix.ctx, bot, [job, twin]);
    expect(lines()).toHaveLength(1);
    announceParticipantOff(fix.ctx, bot, [job]);
    expect(lines()).toHaveLength(1);
    // 两件事都记下了 participant_off 事件（记录不因为去重而少）。
    expect(fix.ctx.store.log('jobEvents').all().filter(row => row.kind === 'participant_off').length).toBe(3);
  });
});
