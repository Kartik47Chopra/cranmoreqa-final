import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { ClipboardCheck, FileText, Mail, Loader2, AlertTriangle, CheckCircle2, X } from "lucide-react";

export default function ItpReportDialog({ project, buildings, trades, onClose }) {
  const { user } = useAuth();
  const [f, setF] = useState({ building: "all", trade: "all", include: "both" });
  const [users, setUsers] = useState([]);
  const [to, setTo] = useState(project.accounts_email || "");
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const canEmail = user?.role === "admin" || user?.role === "pm";
  const accountsIsUser = users.some((u) => u.email === project.accounts_email);

  useEffect(() => {
    if (!canEmail) return;
    base44.entities.User.list().then((list) => {
      setUsers(list);
      if (!list.some((u) => u.email === project.accounts_email)) {
        const fallback = list.find((u) => (u.email || "").endsWith("@cranmorecarpentry.com.au")) || list[0];
        if (fallback) setTo(fallback.email);
      }
    }).catch(() => {});
  }, [canEmail, project.accounts_email]);

  async function run(email) {
    setBusy(email ? "email" : "pdf"); setMsg(null);
    const tab = email ? null : window.open("", "_blank");
    try {
      const res = await base44.functions.invoke("generateItpReport", { projectId: project.id, ...f, email, to: email ? to : undefined });
      if (email) setMsg({ ok: true, text: `Sent to ${res.data.to}. ${res.data.photoNote || ""}` });
      else if (tab) tab.location.href = res.data.url; else window.location.href = res.data.url;
    } catch (e) {
      if (tab) tab.close();
      setMsg({ ok: false, text: e?.response?.data?.error || e.message || "Something went wrong. Please retry." });
    }
    setBusy(null);
  }

  const sel = "w-full rounded-lg border border-slate-200 p-2 text-sm";
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className="rounded-t-2xl sm:rounded-lg bg-white p-4 sm:p-6 max-w-lg w-full max-h-[92dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 mb-4">
          <div className="h-10 w-10 shrink-0 rounded-lg bg-emerald-50 flex items-center justify-center"><ClipboardCheck size={20} className="text-emerald-600" /></div>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg font-bold">ITP Report</h3>
            <p className="text-sm text-slate-500">Every signed-off Visi with its checklist, who signed each step and when, and photo evidence.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="text-xs font-semibold text-slate-500">Building</label>
            <select value={f.building} onChange={(e) => setF({ ...f, building: e.target.value })} className={sel}>
              <option value="all">All buildings</option>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-500">Trade</label>
            <select value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })} className={sel}>
              <option value="all">All trades</option>
              {trades.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <div className="mb-4">
          <label className="text-xs font-semibold text-slate-500">Include</label>
          <select value={f.include} onChange={(e) => setF({ ...f, include: e.target.value })} className={sel}>
            <option value="both">Closed and in progress</option>
            <option value="completed">Closed only</option>
          </select>
        </div>
        {canEmail && (
          <div className="mb-4">
            <label className="text-xs font-semibold text-slate-500">Email to</label>
            <select value={to} onChange={(e) => setTo(e.target.value)} className={sel}>
              {!accountsIsUser && project.accounts_email && <option value={project.accounts_email}>{project.accounts_email} (not a user yet)</option>}
              {users.map((u) => <option key={u.id} value={u.email}>{u.full_name || u.email} · {u.email}</option>)}
            </select>
          </div>
        )}
        {msg && (
          <div className={`rounded-lg border p-3 mb-3 text-sm flex items-start gap-2 ${msg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-red-50 border-red-200 text-red-600"}`}>
            {msg.ok ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} {msg.text}
          </div>
        )}
        <p className="text-xs text-slate-400 mb-3">Large projects can take a minute or two to build.</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <button onClick={() => run(false)} disabled={!!busy} className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} Download PDF
          </button>
          {canEmail && (
            <button onClick={() => run(true)} disabled={!!busy || !to} className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-slate-200 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              {busy === "email" ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />} Email report
            </button>
          )}
        </div>
        {canEmail && !accountsIsUser && (
          <p className="mt-2 text-center text-xs text-slate-400">Emails outside the app need a verified custom domain. Pick a user above, or connect one in Domains.</p>
        )}
      </div>
    </div>
  );
}