import type { Language, SyncItem } from '../types/api';
import { formatRelativeShort } from './format';

export interface HumanItemMeta {
  badge: string;
  sentence: string;
  pillClass: string;
  dotClass: string;
}

export function getHumanItemMeta(item: SyncItem, lang: Language): HumanItemMeta {
  const isFa = lang === 'fa';
  const relTime = formatRelativeShort(item.localMtime ?? item.remoteMtime, isFa);

  switch (item.status) {
    case 'committed-unsynced':
      return {
        badge: isFa ? 'کامیت شده (آپلود نشده)' : 'Committed · Not uploaded',
        sentence: isFa
          ? 'در گیت کامیت شده ولی هنوز روی هاست ارسال نشده است.'
          : 'Committed in Git, waiting to be uploaded to host.',
        pillClass: 'bg-violet-500/15 text-violet-700 border-violet-500/30 dark:text-violet-300',
        dotClass: 'bg-violet-400',
      };
    case 'local-modified':
      return {
        badge: isFa ? 'تغییر روی کامپیوتر' : 'Changed locally',
        sentence: isFa
          ? `روی کامپیوتر شما ویرایش شده (${relTime}) و با هاست فرق دارد.`
          : `Edited on your computer (${relTime}) — differs from host.`,
        pillClass: 'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300',
        dotClass: 'bg-amber-400',
      };
    case 'local-new':
      return {
        badge: isFa ? 'فایل جدید' : 'New file',
        sentence: isFa
          ? 'این فایل در کامپیوتر شما هست ولی هنوز روی هاست ساخته نشده.'
          : 'Exists on your computer only — not on the host yet.',
        pillClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
        dotClass: 'bg-emerald-400',
      };
    case 'remote-modified':
      return {
        badge: isFa ? 'روی هاست جدیدتر است' : 'Newer on host',
        sentence: isFa
          ? `نسخه هاست جدیدتر از کامپیوتر شماست (${relTime}).`
          : `The version on the host is newer (${relTime}).`,
        pillClass: 'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300',
        dotClass: 'bg-sky-400',
      };
    case 'remote-new':
      return {
        badge: isFa ? 'فقط روی هاست' : 'Only on host',
        sentence: isFa
          ? 'این فایل روی هاست وجود دارد ولی در کامپیوتر شما نیست.'
          : 'Exists only on the host — missing locally.',
        pillClass: 'bg-cyan-500/15 text-cyan-700 border-cyan-500/30 dark:text-cyan-300',
        dotClass: 'bg-cyan-400',
      };
    case 'conflict':
      return {
        badge: isFa ? 'تداخل (هر دو طرف تغییر)' : 'Conflict (both changed)',
        sentence: isFa
          ? 'هم روی کامپیوتر و هم روی هاست تغییر کرده — قبل از سینک مقایسه کنید.'
          : 'Edited on both sides — compare before overwriting.',
        pillClass: 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300',
        dotClass: 'bg-rose-400',
      };
    case 'local-deleted':
      return {
        badge: isFa ? 'حذف شده از کامپیوتر' : 'Deleted locally',
        sentence: isFa
          ? 'از کامپیوتر شما پاک شده ولی هنوز روی هاست باقی مانده.'
          : 'Removed locally but still exists on the host.',
        pillClass: 'bg-slate-500/20 text-slate-700 border-slate-500/30 dark:text-slate-300',
        dotClass: 'bg-slate-400',
      };
    case 'remote-deleted':
      return {
        badge: isFa ? 'حذف شده از هاست' : 'Deleted on host',
        sentence: isFa
          ? 'از هاست پاک شده ولی در کامپیوتر شما هست.'
          : 'Removed on the host but still exists locally.',
        pillClass: 'bg-slate-500/20 text-slate-700 border-slate-500/30 dark:text-slate-300',
        dotClass: 'bg-slate-400',
      };
    default:
      return {
        badge: isFa ? 'همگام' : 'In sync',
        sentence: isFa ? 'هر دو نسخه کاملاً یکی هستند.' : 'Both copies match.',
        pillClass: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-400',
        dotClass: 'bg-emerald-400',
      };
  }
}

export function describeTransferStatus(status: string, lang: Language): string {
  const isFa = lang === 'fa';
  switch (status) {
    case 'queued':
      return isFa ? 'در صف' : 'Waiting';
    case 'running':
      return isFa ? 'در حال انجام' : 'Transferring';
    case 'paused':
      return isFa ? 'متوقف شده' : 'Paused';
    case 'completed':
      return isFa ? 'انجام شد' : 'Done';
    case 'failed':
      return isFa ? 'خطا' : 'Failed';
    case 'cancelled':
      return isFa ? 'لغو شد' : 'Cancelled';
    default:
      return status;
  }
}
