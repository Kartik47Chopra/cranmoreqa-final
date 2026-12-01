// @ts-nocheck
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { jsPDF } from 'npm:jspdf@4.2.1';
import { readAll, retry } from '../../shared/paging.ts';
import { buildStats, locationIndex } from '../../shared/stats.ts';
import { isStepComplete } from '../../shared/qaStatus.ts';
import { pdfText } from '../../shared/pdfBuilder.ts';
import { buildItpPdf } from '../../shared/itpPdf.ts';

const LOGO_URL = 'https://media.base44.com/images/public/6ac2fe66433c73be25836cc7/ec2c18589_logo.png';
const MAX_EMAIL_BYTES = 4.7 * 1024 * 1024;
const PHOTOS_PER_VISI = 8;
const OVERRIDE_LABEL = { closed: 'Force closed', cant_close: "Can't close", in_review: 'In review', in_dispute: 'In dispute' };

const toBase64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const melDate = (d) => (d ? new Date(d).toLocaleDateString('en-AU', { timeZone: 'Australia/Melbourne', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const melDateTime = (d) => new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
// never show 100% until every step is signed off
const pctOf = (a, b) => (!b ? '0%' : a >= b ? '100%' : Math.min(99, Math.floor((a / b) * 100)) + '%');

async function fetchDataUrl(url, mime) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  return `data:${mime};base64,` + toBase64(await r.arrayBuffer());
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const { projectId, building = 'all', trade = 'all', include = 'both', email = false, to = null } = await req.json().catch(() => ({}));
    if (!projectId) return Response.json({ error: 'projectId required' }, { status: 400 });
    const isManager = ['admin', 'pm'].includes(user.role);
    if (email && !isManager) return Response.json({ error: 'Only admins and project managers can email reports to accounts.' }, { status: 403 });

    const E = isManager ? base44.asServiceRole.entities : base44.entities;
    const project = await E.Project.get(projectId).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });
    if (email && !to && !project.accounts_email) return Response.json({ error: 'Add an accounts email in Project Setup first.' }, { status: 400 });

    const [visis, locations, companies, users] = await Promise.all([
      readAll(E.Visi, { project_id: projectId }), readAll(E.Location, { project_id: projectId }),
      readAll(E.Company, {}), base44.asServiceRole.entities.User.list().catch(() => []),
    ]);
    const idx = locationIndex(locations);
    const stats = buildStats(visis, locations, { building_id: building !== 'all' ? building : undefined, trade: trade !== 'all' ? trade : undefined });
    const items = stats.items.filter((v) => v.override_status !== 'na' && (include === 'completed' ? v.bucket === 'completed' : v.bucket !== 'open'));
    if (!items.length) return Response.json({ error: 'No signed-off Visis match these filters.' }, { status: 400 });

    const companyName = Object.fromEntries(companies.flatMap((c) => [[c.id, c.name], ...(c.original_id ? [[c.original_id, c.name]] : [])]));
    const userName = Object.fromEntries(users.map((u) => [u.id, u.full_name || u.email]));
    // a chosen recipient must already be a user of the app; otherwise only the accounts address (domain-gated) is allowed
    const recipient = to ? users.find((u) => String(u.email || '').toLowerCase() === String(to).toLowerCase())?.email : project.accounts_email;
    if (email && !recipient) return Response.json({ error: 'That address is not a user of this app, so it cannot be emailed yet.' }, { status: 400 });

    // photos: thumbnails, oldest first, fetched 6 at a time
    const atts = [], ids = items.map((v) => v.id);
    for (let i = 0; i < ids.length; i += 200) atts.push(...await readAll(E.Attachment, { visi_id: { $in: ids.slice(i, i + 200) } }));
    const photosByVisi = {}, photoTotals = {}, jobs = [];
    for (const a of atts.filter((x) => !x.is_deleted).sort((p, q) => String(p.uploaded_at).localeCompare(String(q.uploaded_at)))) {
      const uri = a.thumb_uri || ((a.size || 0) < 300000 ? a.file_uri : null);
      if (!uri || String(uri).startsWith('pending')) continue;
      photoTotals[a.visi_id] = (photoTotals[a.visi_id] || 0) + 1;
      const list = (photosByVisi[a.visi_id] ||= []);
      if (list.length >= PHOTOS_PER_VISI) continue;
      const slot = { caption: [a.step_label, melDate(a.captured_at || a.uploaded_at)].filter(Boolean).join(' - '), data: null };
      list.push(slot);
      jobs.push(async () => {
        try {
          const { signed_url } = await retry(() => base44.asServiceRole.integrations.Core.CreateFileSignedUrl({ file_uri: uri, expires_in: 600 }));
          slot.data = await fetchDataUrl(signed_url, 'image/jpeg');
        } catch (_) { /* photo skipped */ }
      });
    }
    for (let i = 0; i < jobs.length; i += 6) await Promise.allSettled(jobs.slice(i, i + 6).map((f) => f()));
    const logo = await fetchDataUrl(LOGO_URL, 'image/png').catch(() => null);

    // records, sorted by building -> location order -> trade -> code
    const records = items.map((v) => {
      const path = idx.ancestors(idx.locOf(v));
      const steps = (v.steps || []).map((s, i) => {
        const done = isStepComplete(s);
        return { n: i + 1, label: s.label || `Step ${i + 1}`, type: s.type === 'task' ? 'Task' : 'Inspection', done, result: done ? 'Signed off' : 'Pending', by: done ? (userName[s.completed_by] || s.completed_by || 'Not recorded') : '', date: done ? (melDate(s.completed_at) || 'Not recorded') : '' };
      });
      const done = steps.filter((s) => s.done).length;
      const kind = v.bucket === 'completed' ? 'closed' : v.bucket === 'in_progress' ? 'progress' : 'open';
      return {
        sortKey: v.building + '|' + [...path].reverse().map((l) => String(l.order ?? 0).padStart(5, '0')).join('.') + '|' + (v.trade || '') + '|' + (v.code || ''),
        code: v.code, trade: v.trade, building: v.building, kind,
        statusLabel: kind === 'closed' ? 'CLOSED' : `IN PROGRESS ${done}/${steps.length}`,
        location: path.slice(0, -1).reverse().map((l) => l.name).join(' / ') || v.location_name || '-',
        assignee: companyName[v.assignee_company_id] || '-', reviewer: companyName[v.reviewer_company_id] || '-',
        template: `${v.template_name || v.trade || '-'} (Rev ${v.template_revision || 1})`,
        created: [melDate(v.created_at || v.created_date), userName[v.created_by] || v.created_by].filter(Boolean).join(' by '),
        closed: kind === 'closed' ? melDate(v.closed_at || v.last_updated) || '-' : '-',
        override: OVERRIDE_LABEL[v.override_status] ? { label: OVERRIDE_LABEL[v.override_status], comment: v.override_comment } : null,
        steps, stepsDone: done, allPhotos: (photosByVisi[v.id] || []).filter((p) => p.data), photoTotal: photoTotals[v.id] || 0,
      };
    }).sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    const group = (key) => {
      const g = {};
      for (const r of records) { const s = (g[r[key]] ||= { name: r[key], visis: 0, closed: 0, inProgress: 0, sd: 0, st: 0 }); s.visis++; if (r.kind === 'closed') s.closed++; else s.inProgress++; s.sd += r.stepsDone; s.st += r.steps.length; }
      return Object.values(g).sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ ...s, steps: `${s.sd}/${s.st}`, pct: pctOf(s.sd, s.st) }));
    };
    const tradeRows = group('trade'), buildingRows = group('building');
    const kpis = {
      visis: records.length, closed: records.filter((r) => r.kind === 'closed').length, inProgress: records.filter((r) => r.kind !== 'closed').length,
      stepsDone: records.reduce((a, r) => a + r.stepsDone, 0), stepsTotal: records.reduce((a, r) => a + r.steps.length, 0), photos: 0,
    };
    const buildingName = building !== 'all' ? (idx.byId[building]?.name || building) : 'All buildings';
    const scopeLabel = `${buildingName} - ${trade !== 'all' ? trade : 'All trades'}`;
    const includeLabel = include === 'completed' ? 'Closed Visis only' : 'Closed and in-progress Visis (N/A excluded)';
    const generatedLabel = melDateTime(new Date());

    const make = (limit) => buildItpPdf(jsPDF, {
      // cover photo count = photos actually shown in this PDF
      projectName: project.name, address: project.address, scopeLabel, includeLabel, generatedLabel, generatedBy: user.full_name || user.email, logo,
      kpis: { ...kpis, photos: records.reduce((a, r) => a + Math.min(limit, r.allPhotos.length), 0) }, tradeRows, buildingRows, visis: records.map((r) => ({ ...r, photos: r.allPhotos.slice(0, limit) })),
    });
    const filename = `ITP-Report_${pdfText(project.name).replace(/\s+/g, '-')}_${new Date().toISOString().slice(0, 10)}.pdf`;
    const upload = (out) => retry(() => base44.asServiceRole.integrations.Core.UploadPrivateFile({ file: new File([out.bytes], filename, { type: 'application/pdf' }) }));

    let limit = PHOTOS_PER_VISI, photoNote = '';
    if (email) {
      // email attachments are capped: pick the largest photos-per-Visi that should fit, from the photo sizes
      const photoBytes = (n) => records.reduce((a, r) => a + r.allPhotos.slice(0, n).reduce((b, p) => b + p.data.length * 0.75, 0), 0);
      const budget = MAX_EMAIL_BYTES - 150000 - records.length * 6000;
      limit = [PHOTOS_PER_VISI, 4, 2, 1, 0].find((n) => photoBytes(n) <= budget) ?? 0;
    }
    let out = make(limit);
    if (email && out.bytes.byteLength > MAX_EMAIL_BYTES && limit > 0) { limit = 0; out = make(0); }
    if (email && limit < PHOTOS_PER_VISI) photoNote = limit ? `Up to ${limit} photo${limit > 1 ? 's' : ''} per Visi are included so the file fits in an email. Download the PDF for every photo.` : 'Photos were left out so the file fits in an email. Download the PDF for the full photo version.';
    if (email && out.bytes.byteLength > MAX_EMAIL_BYTES) return Response.json({ error: 'This report is too large to email. Pick one building or trade and try again.' }, { status: 400 });
    const { file_uri } = await upload(out);

    if (email) {
      const res = await base44.asServiceRole.integrations.Core.SendEmail({
        to: recipient, template_name: 'ItpReport', category: 'transactional',
        variables: { project_name: project.name, scope: scopeLabel, visis: String(kpis.visis), closed: String(kpis.closed), steps: `${kpis.stepsDone}/${kpis.stepsTotal}`, generated: generatedLabel, sender: user.full_name || user.email, photo_note: photoNote || 'All photo evidence is included.' },
        attachments: [{ filename, file_url: file_uri }],
      }).catch((e) => ({ success: false, message: e?.message || 'Email could not be sent' }));
      if (res && res.success === false) return Response.json({ error: `Email not sent: ${res.message || res.reason}` }, { status: 502 });
      return Response.json({ emailed: true, to: recipient, pages: out.pages, photoNote, bytes: out.bytes.byteLength });
    }
    const { signed_url } = await retry(() => base44.asServiceRole.integrations.Core.CreateFileSignedUrl({ file_uri, expires_in: 600 }));
    return Response.json({ url: signed_url, filename, pages: out.pages, visis: records.length, photosEmbedded: out.photosEmbedded, bytes: out.bytes.byteLength });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}