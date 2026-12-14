import React from 'react';

export default function DelegationActionButton({ task, onClick }) {
  if (!task) return null;

  const uiState = task.delegation_ui_state || 'LOCKED_HIDE';

  if (uiState === 'LOCKED_HIDE') {
    return null;
  }

  if (uiState === 'WAITING_RESPONSE') {
    const tooltip = task.lock_reason || 'Menunggu respon bawahan';
    return (
      <button
        type="button"
        disabled
        title={tooltip}
        aria-label={tooltip}
        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-400 text-[11px] font-semibold cursor-not-allowed select-none"
      >
        Delegasikan
      </button>
    );
  }

  if (uiState === 'CAN_REDELEGATE') {
    return (
      <button
        type="button"
        title="Delegasikan Ulang Penugasan (Bawahan sebelumnya menolak)"
        onClick={() => onClick && onClick(task)}
        className="px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-bold cursor-pointer"
      >
        ↱ Delegasikan Ulang
      </button>
    );
  }

  if (uiState === 'CAN_DELEGATE') {
    return (
      <button
        type="button"
        title="Delegasikan Penugasan ke bawahan (1 level di bawah)"
        onClick={() => onClick && onClick(task)}
        className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#0F5132] hover:bg-emerald-100 text-[11px] font-semibold cursor-pointer"
      >
        Delegasikan
      </button>
    );
  }

  return null;
}
