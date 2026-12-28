import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

type Notice = { type: 'success' | 'info' | 'error' | 'warning'; message: string };

const styles = {
  success: 'bg-emerald-700 text-white',
  error: 'bg-rose-700 text-white',
  warning: 'bg-amber-300 text-slate-950',
  info: 'bg-blue-800 text-white',
};

export function SoftToast({ type, message }: Notice) {
  const Icon = type === 'success' ? CheckCircle2 : type === 'info' ? Info : AlertCircle;
  return (
    <div role={type === 'error' ? 'alert' : 'status'}
      className={`soft-toast fixed left-1/2 top-5 z-[90] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-white/25 px-4 py-3 text-xs font-bold shadow-xl pointer-events-none ${styles[type]}`}>
      <Icon size={18} className="shrink-0" />
      <span className="break-words">{message}</span>
    </div>
  );
}
