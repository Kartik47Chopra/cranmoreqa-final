// @ts-nocheck
// ITP (Inspection & Test Plan) report PDF builder (jsPDF). Pure function: no database, no network.
// Every block is measured before it is drawn and moved to a new page when it would not fit.
import { pdfText } from './pdfBuilder.ts';

const GREEN = [12, 141, 98], DARK = [15, 23, 42], MUTED = [100, 110, 125], LINE = [220, 225, 232], AMBER = [180, 100, 0], WHITE = [255, 255, 255];
const KIND = {
  closed: { color: GREEN, tint: [232, 245, 239] },
  progress: { color: AMBER, tint: [253, 244, 229] },
  open: { color: MUTED, tint: [241, 243, 246] },
};

export function buildItpPdf(jsPDF, o) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight();
  const M = 12, CW = PW - 2 * M, TOP = 20, BOTTOM = PH - 16, PT = 0.3528;
  const lh = (s) => s * PT * 1.3;
  let y = M, photoCount = 0;
  const GAP = 3, PCOLS = 4, PW_ = (CW - GAP * (PCOLS - 1)) / PCOLS, PH_ = 33, CAP_H = 8;

  const setF = (s, b, c) => { doc.setFont('helvetica', b ? 'bold' : 'normal'); doc.setFontSize(s); doc.setTextColor(...(c || DARK)); };
  const text = (str, x, top, { size = 9, bold = false, color, align = 'left' } = {}) => { setF(size, bold, color); doc.text(pdfText(str), x, top + size * PT * 0.9, { align }); };
  const width = (str, size, bold) => { setF(size, bold); return doc.getTextWidth(pdfText(str)); };
  const wrap = (str, w, size, bold) => { setF(size, bold); return doc.splitTextToSize(pdfText(str) || '-', w); };
  const fit = (str, w, size, bold) => { const l = wrap(str, w, size, bold); return l.length > 1 ? doc.splitTextToSize(l[0], w - width('...', size, bold))[0] + '...' : l[0]; };
  const fill = (c) => doc.setFillColor(...c);
  const newPage = () => { doc.addPage(); y = TOP; };
  const ensure = (h) => { if (y + h > BOTTOM) { newPage(); return true; } return false; };

  // Height a table will take (same maths as table()), so a whole Visi can be kept on one page.
  function tableHeight(cols, rows, size = 8.5) {
    const scale = CW / cols.reduce((a, c) => a + c.w, 0); const cs = cols.map((c) => ({ ...c, w: c.w * scale }));
    return 6.5 + rows.reduce((a, r) => a + Math.max(...cs.map((c) => (c.r ? 1 : wrap(String(r[c.k] ?? ''), c.w - 4, size, c.bold).length))) * lh(size) + 3, 0);
  }
  const captionLines = (str) => wrap(str || '', PW_, 6.5).slice(0, 2);

  // Generic table: cols [{h, k, w, r (right align), bold, color(row)}]; header repeats after a page break.
  function table(cols, rows, size = 8.5) {
    const scale = CW / cols.reduce((a, c) => a + c.w, 0); const cs = cols.map((c) => ({ ...c, w: c.w * scale }));
    const head = () => {
      fill(DARK); doc.rect(M, y, CW, 6.5, 'F'); let x = M;
      cs.forEach((c) => { text(c.h, c.r ? x + c.w - 2 : x + 2, y + 1.8, { size: 7, bold: true, color: WHITE, align: c.r ? 'right' : 'left' }); x += c.w; });
      y += 6.5;
    };
    ensure(6.5 + lh(size) + 3); head();
    rows.forEach((r, i) => {
      const cells = cs.map((c) => (c.r ? [String(r[c.k] ?? '')] : wrap(String(r[c.k] ?? ''), c.w - 4, size, c.bold)));
      const h = Math.max(...cells.map((l) => l.length)) * lh(size) + 3;
      if (ensure(h)) head();
      if (i % 2 === 0) { fill([247, 249, 250]); doc.rect(M, y, CW, h, 'F'); }
      doc.setDrawColor(...LINE); doc.setLineWidth(0.15); doc.line(M, y + h, M + CW, y + h);
      let x = M;
      cs.forEach((c, ci) => { cells[ci].forEach((t, li) => text(t, c.r ? x + c.w - 2 : x + 2, y + 1.5 + li * lh(size), { size, bold: !!c.bold, color: c.color ? c.color(r) : DARK, align: c.r ? 'right' : 'left' })); x += c.w; });
      y += h;
    });
  }
  const sectionTitle = (t, sub) => {
    ensure(16); text(t, M, y, { size: 13, bold: true }); y += lh(13);
    if (sub) { text(sub, M, y, { size: 8.5, color: MUTED }); y += lh(8.5); }
    fill(GREEN); doc.rect(M, y + 0.6, 18, 0.8, 'F'); y += 4.5;
  };

  // ---------------- cover ----------------
  fill(GREEN); doc.rect(0, 0, PW, 5, 'F');
  y = 13;
  if (o.logo) { try { const p = doc.getImageProperties(o.logo); const h = 15, w = Math.min(55, (h * p.width) / p.height); doc.addImage(o.logo, 'PNG', M, y, w, h); } catch (_) { /* no logo */ } }
  text('INSPECTION & TEST PLAN', PW - M, y + 1, { size: 8, bold: true, color: GREEN, align: 'right' });
  text('ITP Report', PW - M, y + 5.5, { size: 18, bold: true, align: 'right' });
  y = 40;
  wrap(o.projectName, CW, 24, true).forEach((t) => { text(t, M, y, { size: 24, bold: true }); y += lh(24); });
  if (o.address) { text(o.address, M, y, { size: 11, color: MUTED }); y += lh(11); }
  y += 3; doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y, PW - M, y); y += 5;
  [['Scope', o.scopeLabel], ['Includes', o.includeLabel], ['Generated', o.generatedLabel], ['Prepared by', o.generatedBy]].forEach(([k, v]) => {
    text(k.toUpperCase(), M, y + 0.6, { size: 7.5, bold: true, color: MUTED });
    const ls = wrap(v || '-', CW - 38, 10); ls.forEach((l, i) => text(l, M + 38, y + i * lh(10), { size: 10 }));
    y += ls.length * lh(10) + 1.8;
  });
  y += 4;

  const pctStr = (a, b) => (!b ? '0%' : a >= b ? '100%' : Math.min(99, Math.floor((a / b) * 100)) + '%');
  const k = o.kpis;
  const tiles = [['Visis', k.visis, DARK], ['Closed', k.closed, GREEN], ['In progress', k.inProgress, AMBER], ['Steps signed off', `${k.stepsDone}/${k.stepsTotal}`, DARK], ['Photos', k.photos, DARK]];
  const tw = (CW - 4 * 3) / 5;
  tiles.forEach(([l, v, c], i) => {
    const x = M + i * (tw + 3);
    fill([244, 247, 246]); doc.roundedRect(x, y, tw, 21, 1.5, 1.5, 'F'); fill(c); doc.rect(x, y, 1.2, 21, 'F');
    text(String(v), x + 4, y + 3.5, { size: 15, bold: true, color: c });
    text(l.toUpperCase(), x + 4, y + 14, { size: 6.5, bold: true, color: MUTED });
  });
  y += 28;
  const pc = k.stepsTotal ? k.stepsDone / k.stepsTotal : 0;
  text('Checklist completion', M, y, { size: 9, bold: true }); text(pctStr(k.stepsDone, k.stepsTotal), PW - M, y, { size: 9, bold: true, color: GREEN, align: 'right' }); y += lh(9) + 1.2;
  fill([230, 234, 238]); doc.roundedRect(M, y, CW, 3, 1.5, 1.5, 'F');
  if (pc > 0) { fill(GREEN); doc.roundedRect(M, y, Math.max(3, CW * pc), 3, 1.5, 1.5, 'F'); }
  y += 10;

  sectionTitle('Summary by trade');
  const pctColor = (r) => (r.pct === '100%' ? GREEN : DARK);
  table([{ h: 'Trade', k: 'name', w: 60, bold: true }, { h: 'Visis', k: 'visis', w: 18, r: 1 }, { h: 'Closed', k: 'closed', w: 18, r: 1 }, { h: 'In progress', k: 'inProgress', w: 22, r: 1 }, { h: 'Steps signed off', k: 'steps', w: 30, r: 1 }, { h: 'Complete', k: 'pct', w: 20, r: 1, color: pctColor }], o.tradeRows);
  y += 7;
  sectionTitle('Summary by building');
  table([{ h: 'Building', k: 'name', w: 60, bold: true }, { h: 'Visis', k: 'visis', w: 18, r: 1 }, { h: 'Closed', k: 'closed', w: 18, r: 1 }, { h: 'In progress', k: 'inProgress', w: 22, r: 1 }, { h: 'Steps signed off', k: 'steps', w: 30, r: 1 }, { h: 'Complete', k: 'pct', w: 20, r: 1, color: pctColor }], o.buildingRows);

  // ---------------- inspection records ----------------
  newPage();
  sectionTitle('Inspection records', 'Each Visi with its checklist sign-offs and photo evidence, grouped by building and location.');
  const stepCols = [{ h: '#', k: 'n', w: 8 }, { h: 'Check item', k: 'label', w: 74 }, { h: 'Type', k: 'type', w: 18 }, { h: 'Result', k: 'result', w: 24, bold: true, color: (r) => (r.done ? GREEN : MUTED) }, { h: 'Signed off by', k: 'by', w: 38 }, { h: 'Date', k: 'date', w: 24 }];
  let lastBuilding = null;

  o.visis.forEach((v) => {
    if (v.building !== lastBuilding) {
      ensure(60);
      fill(DARK); doc.rect(M, y, CW, 8, 'F');
      text(v.building || 'Unassigned', M + 3, y + 2, { size: 10.5, bold: true, color: WHITE });
      y += 12; lastBuilding = v.building;
    }
    const kd = KIND[v.kind] || KIND.open;
    const meta = [['Location', v.location], ['Assignee', v.assignee], ['Reviewer', v.reviewer], ['Template', v.template], ['Created', v.created], ['Closed', v.closed]];
    const colW = CW / 3;
    const metaRows = [0, 1].map((row) => meta.slice(row * 3, row * 3 + 3).map(([l, val]) => ({ l, lines: wrap(val || '-', colW - 4, 8.5).slice(0, 2) })));
    const metaH = metaRows.reduce((a, r) => a + 3.4 + Math.max(...r.map((c) => c.lines.length)) * lh(8.5) + 1.2, 0);
    const overrideH = v.override ? wrap(`${v.override.label}${v.override.comment ? ': ' + v.override.comment : ''}`, CW - 6, 8.5, true).length * lh(8.5) + 5 : 0;
    const stepsH = v.steps.length ? tableHeight(stepCols, v.steps) : lh(8.5);
    const photoRows = Math.ceil(v.photos.length / PCOLS);
    const photosH = v.photos.length ? 4 + lh(8) + 1.5 + photoRows * (PH_ + CAP_H) : 0;
    const blockH = 11 + metaH + overrideH + 1 + stepsH + photosH + 9;
    // keep the whole Visi (header, checklist and photos) on one page whenever it fits on one page
    if (blockH <= BOTTOM - TOP) ensure(blockH); else ensure(10 + metaH + 6.5 + 8);

    fill(kd.tint); doc.rect(M, y, CW, 9, 'F'); fill(kd.color); doc.rect(M, y, 1.4, 9, 'F');
    text(v.code || '-', M + 4, y + 2.1, { size: 11, bold: true });
    const cw = width(v.code || '-', 11, true);
    text(fit(v.trade || '', CW - cw - 50, 9.5), M + 4 + cw + 3, y + 2.5, { size: 9.5, color: MUTED });
    text(v.statusLabel, PW - M - 3, y + 2.6, { size: 8.5, bold: true, color: kd.color, align: 'right' });
    y += 11;

    metaRows.forEach((r) => {
      const h = 3.4 + Math.max(...r.map((c) => c.lines.length)) * lh(8.5) + 1.2;
      r.forEach((c, i) => {
        const x = M + i * colW + 1;
        text(c.l.toUpperCase(), x, y, { size: 6.5, bold: true, color: MUTED });
        c.lines.forEach((t, li) => text(t, x, y + 3.2 + li * lh(8.5), { size: 8.5 }));
      });
      y += h;
    });
    if (v.override) {
      const ls = wrap(`${v.override.label}${v.override.comment ? ': ' + v.override.comment : ''}`, CW - 6, 8.5, true);
      ensure(ls.length * lh(8.5) + 4);
      fill([253, 244, 229]); doc.rect(M, y, CW, ls.length * lh(8.5) + 3, 'F');
      ls.forEach((t, i) => text(t, M + 3, y + 1.5 + i * lh(8.5), { size: 8.5, bold: true, color: AMBER }));
      y += ls.length * lh(8.5) + 5;
    }
    y += 1;
    if (v.steps.length) table(stepCols, v.steps);
    else { text('No checklist steps on this Visi.', M + 1, y, { size: 8.5, color: MUTED }); y += lh(8.5); }

    if (v.photos.length) {
      y += 4; ensure(lh(8) + 2 + PH_ + CAP_H);
      text(`PHOTO EVIDENCE (${v.photos.length}${v.photoTotal > v.photos.length ? ` of ${v.photoTotal}` : ''})`, M, y, { size: 7, bold: true, color: MUTED }); y += lh(8) + 1.5;
      for (let i = 0; i < v.photos.length; i += PCOLS) {
        if (i > 0) ensure(PH_ + CAP_H);
        v.photos.slice(i, i + PCOLS).forEach((p, j) => {
          const x = M + j * (PW_ + GAP);
          fill([241, 243, 246]); doc.rect(x, y, PW_, PH_, 'F');
          let w = PW_, h = PH_;
          try { const ip = doc.getImageProperties(p.data); const r = ip.width / ip.height; if (r >= PW_ / PH_) h = PW_ / r; else w = PH_ * r; } catch (_) { /* default box */ }
          doc.addImage(p.data, 'JPEG', x + (PW_ - w) / 2, y + (PH_ - h) / 2, w, h, undefined, 'FAST'); photoCount++;
          captionLines(p.caption).forEach((cl, ci) => text(cl, x, y + PH_ + 0.8 + ci * lh(6.5), { size: 6.5, color: MUTED }));
        });
        y += PH_ + CAP_H;
      }
    }
    y += 3; doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, y, PW - M, y); y += 6;
  });

  // ---------------- sign-off ----------------
  ensure(78);
  sectionTitle('Sign-off');
  wrap('The inspections in this report were carried out and recorded in Cranmore QA. Checklist sign-offs, dates and photos are shown exactly as captured on site.', CW, 9).forEach((t) => { text(t, M, y, { size: 9 }); y += lh(9); });
  y += 5;
  const bw = (CW - 6) / 2;
  [['Prepared by', 'Cranmore Carpenters'], ['Reviewed by', 'Builder / Client']].forEach(([t, s], i) => {
    const x = M + i * (bw + 6);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.roundedRect(x, y, bw, 50, 1.5, 1.5, 'S');
    text(t.toUpperCase(), x + 4, y + 4, { size: 7.5, bold: true, color: GREEN });
    text(s, x + 4, y + 8.5, { size: 9, bold: true });
    ['Name', 'Signature', 'Date'].forEach((f, fi) => {
      const ly = y + 22 + fi * 10;
      text(f, x + 4, ly - 3.2, { size: 7.5, color: MUTED });
      doc.setDrawColor(...LINE); doc.line(x + 22, ly, x + bw - 4, ly);
    });
  });
  y += 56;

  // ---------------- running header & footer ----------------
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (p > 1) {
      fill(GREEN); doc.rect(0, 0, PW, 2, 'F');
      text('ITP Report - ' + o.projectName, M, 6.5, { size: 7.5, bold: true, color: MUTED });
      text(o.scopeLabel, PW - M, 6.5, { size: 7.5, color: MUTED, align: 'right' });
      doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, 12, PW - M, 12);
    }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.2); doc.line(M, PH - 12, PW - M, PH - 12);
    text('Cranmore QA - ' + o.generatedLabel, M, PH - 9.5, { size: 7, color: MUTED });
    text('Page ' + p + ' of ' + pages, PW - M, PH - 9.5, { size: 7, color: MUTED, align: 'right' });
  }
  return { bytes: doc.output('arraybuffer'), pages, photosEmbedded: photoCount };
}