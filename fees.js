// Fee management screens (admin) + statements (parents / students).
// Loaded before app.js; uses api(), state, $, msg(), myStudents() from app.js at call time.

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n === null || n === undefined || n === '') ? '' : (Math.abs(Number(n)) < 0.005 ? '-' : Number(n).toLocaleString('en-KE', { maximumFractionDigits: 2 }));
const pct = n => n === null || n === undefined ? '' : Math.round(n * 100) + '%';
const fdate = d => d ? new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const ITEM_LABELS = { tuition: 'Tuition', feeding: 'Feeding', maintenance: 'Maintenance', education: 'Education', exam: 'Exam', assessment_books: 'Assessment Books', weekend_tuition: 'Weekend Tuition', accommodation: 'Accommodation' };
const ITEM_KEYS = Object.keys(ITEM_LABELS);
const FIN = { year: 2027, term: 1, tab: 'Dashboard', years: [2026, 2027] };

function badge(status) { return `<span class="badge st-${esc(status)}">${esc(status)}</span>`; }
function waLink(phone, text) {
  let p = String(phone || '').replace(/[^\d+]/g, '');
  if (!p) return '';
  if (p.startsWith('+')) p = p.slice(1); else if (p.startsWith('0')) p = '254' + p.slice(1); else if (p.length === 9) p = '254' + p;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
function downloadCSV(name, rows) {
  const csv = rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
function printDoc(title, body) {
  const w = window.open('', '_blank');
  if (!w) { alert('Please allow pop-ups to print.'); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:28px;font-size:13px}
    .hd{text-align:center;border-bottom:3px solid #6b1a2a;padding-bottom:10px;margin-bottom:14px}
    .hd h1{margin:0;font-size:22px;color:#6b1a2a;letter-spacing:.04em;text-transform:uppercase}
    .hd p{margin:2px 0;color:#555}
    h2{font-size:16px;margin:10px 0;text-align:center;text-transform:uppercase;letter-spacing:.06em}
    table{width:100%;border-collapse:collapse;margin:8px 0}
    th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}
    th{background:#f1e9df;font-size:12px}
    td.n,th.n{text-align:right}
    .kv td{border:0;padding:3px 6px}.kv td:first-child{width:170px;color:#555}
    .big{font-size:18px;font-weight:bold}
    .sig{margin-top:40px;display:flex;justify-content:space-between}
    .sig div{border-top:1px solid #333;width:40%;padding-top:4px;text-align:center;font-size:12px}
    .note{margin-top:14px;font-size:12px;color:#444}
    .void{color:#b00;font-weight:bold;text-align:center;font-size:20px}
    @media print{body{margin:10mm}}
  </style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>`);
  w.document.close();
}
function schoolHeader(s) {
  return `<div class="hd"><h1>${esc(s.school_name)}</h1><p>${esc([s.phone, s.email].filter(Boolean).join('  |  '))}</p></div>`;
}
function modal(title, html, onMount) {
  const m = document.createElement('div');
  m.className = 'modal-bg';
  m.innerHTML = `<div class="modal"><h2>${esc(title)}</h2>${html}</div>`;
  m.addEventListener('mousedown', e => { if (e.target === m) m.remove(); });
  document.body.appendChild(m);
  onMount && onMount(m);
  return m;
}

// ---------------------------------------------------------------- entry point
async function renderFinance(main) {
  if (state.user.role !== 'admin') return renderFamilyFees(main);
  try { FIN.years = (await api('/finance/years')).years; } catch { }
  if (!FIN.years.includes(FIN.year)) FIN.year = FIN.years[FIN.years.length - 1];
  main.innerHTML = `<h1>Fees</h1>
    <div class="card toolbar">
      <label>Year<select id="finYear">${FIN.years.map(y => `<option ${y === FIN.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      <button class="btn outline" id="finAddYear" type="button">+ Add year</button>
      <div class="tabs" id="finTabs">${['Dashboard', 'Collection', 'Receipts', 'Balances', 'Fee Structure', 'Transport', 'Learner Profiles', 'Year Setup', 'Import', 'Settings']
        .map(t => `<button type="button" data-tab="${t}" class="${t === FIN.tab ? 'active' : ''}">${t}</button>`).join('')}</div>
    </div>
    <div id="finBody"></div>`;
  $('#finYear').onchange = e => { FIN.year = Number(e.target.value); loadTab(); };
  $('#finAddYear').onclick = () => {
    const y = parseInt(prompt('Add which year? (e.g. 2028)'), 10);
    if (y >= 2000 && y <= 2100) { if (!FIN.years.includes(y)) FIN.years.push(y); FIN.years.sort(); FIN.year = y; renderFinance(main); }
  };
  document.querySelectorAll('#finTabs button').forEach(b => b.onclick = () => {
    FIN.tab = b.dataset.tab;
    document.querySelectorAll('#finTabs button').forEach(x => x.classList.toggle('active', x === b));
    loadTab();
  });
  loadTab();
}
async function loadTab() {
  const body = $('#finBody');
  body.innerHTML = '<p>Loading…</p>';
  const map = { Dashboard: tabDashboard, Collection: tabCollection, Receipts: tabReceipts, Balances: tabBalances, 'Fee Structure': tabStructure, Transport: tabTransport, 'Learner Profiles': tabProfiles, 'Year Setup': tabYearSetup, Import: tabImport, Settings: tabSettings };
  try { await map[FIN.tab](body); } catch (err) { body.innerHTML = msg(esc(err.message), false); }
}
function termSelect(id = 'finTerm') {
  return `<label>Term<select id="${id}">${[1, 2, 3].map(t => `<option value="${t}" ${t === FIN.term ? 'selected' : ''}>Term ${t}</option>`).join('')}</select></label>`;
}

// ---------------------------------------------------------------- Dashboard
async function tabDashboard(body) {
  const d = await api(`/finance/dashboard?year=${FIN.year}`);
  if (!d.counts.learners) {
    body.innerHTML = `<div class="card"><h2>No learners are set up for ${FIN.year} yet</h2><p>Go to <strong>Year Setup</strong> to add this year's learners, then enter the <strong>Fee Structure</strong> for each term.</p></div>`;
    return;
  }
  const maxDue = Math.max(...d.terms.map(t => t.due), 1);
  body.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Learners</span><b>${d.counts.learners}</b></div>
      <div class="stat"><span>Opening balances (b/f)</span><b>${money(d.year.opening) || '0'}</b></div>
      <div class="stat"><span>Billed ${FIN.year}</span><b>${money(d.year.billed) || '0'}</b></div>
      <div class="stat"><span>Collected ${FIN.year}</span><b>${money(d.year.paid) || '0'}</b></div>
      <div class="stat warn"><span>Outstanding now</span><b>${money(d.year.balance) || '0'}</b></div>
    </div>
    <div class="card"><h2>Collection by term (KES)</h2>
      <table><tr><th>Term</th><th class="num">Balance b/f</th><th class="num">Term charges (net)</th><th class="num">Total due</th><th class="num">Collected</th><th class="num">Outstanding</th><th>Rate</th><th>Cleared</th><th>Partial</th><th>Unpaid</th><th>Overpaid</th></tr>
      ${d.terms.map(t => `<tr><td><strong>Term ${t.term}</strong></td><td class="num">${money(t.bf)}</td><td class="num">${money(t.charges)}</td><td class="num">${money(t.due)}</td><td class="num">${money(t.paid)}</td><td class="num">${money(t.outstanding)}</td>
        <td style="min-width:130px"><div class="bar"><i style="width:${Math.round(Math.min(1, t.rate) * 100)}%"></i></div>${pct(t.rate)}</td>
        <td>${t.Cleared}</td><td>${t.Partial}</td><td>${t.Unpaid}</td><td>${t.Overpaid}</td></tr>`).join('')}
      </table>
      <p class="hint">Term 2 and Term 3 start with whatever was left unpaid in the previous term, so "Total due" includes carried-forward balances.</p>
    </div>
    <div class="two">
      <div class="card"><h2>By class</h2><div class="tablewrap sm"><table><tr><th>Class</th><th class="num">Learners</th><th class="num">Billed (incl. b/f)</th><th class="num">Paid</th><th class="num">Balance</th><th>Rate</th></tr>
        ${d.classes.map(c => `<tr><td>${esc(c.class_name)}</td><td class="num">${c.learners}</td><td class="num">${money(c.billed)}</td><td class="num">${money(c.paid)}</td><td class="num">${money(c.balance)}</td><td>${pct(c.rate)}</td></tr>`).join('')}</table></div></div>
      <div class="card"><h2>Largest balances</h2><table><tr><th>Learner</th><th>Class</th><th class="num">Balance</th></tr>
        ${d.top.map(t => `<tr><td>${esc(t.name)}<br><small>${esc(t.admission_no)}</small></td><td>${esc(t.class_name)}</td><td class="num">${money(t.balance)}</td></tr>`).join('') || '<tr><td colspan="3">Nobody owes anything 🎉</td></tr>'}</table>
        <p class="hint">Boarders: ${d.counts.boarders} · Part-fee/sponsored: ${d.counts.sponsored} · On transport: ${d.counts.transport} · With discount: ${d.counts.on_discount}</p></div>
    </div>`;
}

// ---------------------------------------------------------------- Collection sheet
async function tabCollection(body) {
  body.innerHTML = `<div class="card toolbar">${termSelect()}
    <label>Class<select id="cfClass"><option value="">All</option></select></label>
    <label>Status<select id="cfStatus"><option value="">All</option><option>Unpaid</option><option>Partial</option><option>Cleared</option><option>Overpaid</option></select></label>
    <label>Search<input id="cfQ" placeholder="Name or ID"></label>
    <button class="btn outline" id="cfCsv" type="button">Export CSV</button></div><div id="cfOut"></div>`;
  let data;
  const draw = () => {
    const cls = $('#cfClass').value, st = $('#cfStatus').value, q = $('#cfQ').value.toLowerCase();
    const rows = data.rows.filter(r => (!cls || r.class_name === cls) && (!st || r.status === st) && (!q || (r.name + ' ' + r.admission_no).toLowerCase().includes(q)));
    const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0), sumI = k => rows.reduce((a, r) => a + (r.items[k] || 0), 0);
    $('#cfOut').innerHTML = `<div class="card"><div class="tablewrap sm"><table class="sheet">
      <tr><th>ID</th><th>Class</th><th>Name</th><th>Factor</th><th>Route</th>${ITEM_KEYS.map(k => `<th class="num">${ITEM_LABELS[k]}</th>`).join('')}<th class="num">Transport</th><th class="num">Discount</th><th class="num">Balance b/f</th><th class="num">Fee amount</th><th>Payments</th><th class="num">Paid</th><th class="num">Outstanding</th><th>Status</th><th>%</th><th></th></tr>
      <tr class="tot"><td colspan="5">TOTALS (${rows.length} learners)</td>${ITEM_KEYS.map(k => `<td class="num">${money(sumI(k))}</td>`).join('')}<td class="num">${money(sumI('transport'))}</td><td class="num">${money(sum('discount'))}</td><td class="num">${money(sum('bf'))}</td><td class="num">${money(sum('due'))}</td><td></td><td class="num">${money(sum('paid'))}</td><td class="num">${money(sum('outstanding'))}</td><td></td><td>${sum('due') > 0 ? pct(sum('paid') / sum('due')) : ''}</td><td></td></tr>
      ${rows.map(r => `<tr><td>${esc(r.admission_no)}</td><td>${esc(r.class_name)}</td><td>${esc(r.name)}</td><td>${r.fee_factor}</td><td>${esc(r.route_name)}</td>
        ${ITEM_KEYS.map(k => `<td class="num">${money(r.items[k])}</td>`).join('')}<td class="num">${money(r.items.transport)}</td><td class="num">${money(r.discount)}</td><td class="num">${money(r.bf)}</td><td class="num"><strong>${money(r.due)}</strong></td>
        <td class="pays">${r.payments.map(p => `<a href="#" data-rc="${p.id}" title="${esc(p.receipt_no)} · ${fdate(p.paid_on)} · ${esc(p.method)}">${money(p.amount)}</a>`).join(' + ')}</td>
        <td class="num">${money(r.paid)}</td><td class="num ${r.outstanding > 0 ? 'owe' : ''}">${money(r.outstanding)}</td><td>${badge(r.status)}</td><td>${pct(r.pct)}</td>
        <td><button class="btn outline sm" data-pay="${r.student_id}">+ Pay</button></td></tr>`).join('') || `<tr><td colspan="${ITEM_KEYS.length + 14}">No learners match.</td></tr>`}
    </table></div></div>`;
    document.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => payDialog(Number(b.dataset.pay), FIN.year, FIN.term, load));
    document.querySelectorAll('[data-rc]').forEach(a => a.onclick = e => { e.preventDefault(); printReceipt(a.dataset.rc); });
  };
  const load = async () => {
    FIN.term = Number($('#finTerm').value);
    data = await api(`/finance/collection?year=${FIN.year}&term=${FIN.term}`);
    const keep = $('#cfClass').value;
    $('#cfClass').innerHTML = '<option value="">All</option>' + [...new Set(data.rows.map(r => r.class_name))].map(c => `<option ${c === keep ? 'selected' : ''}>${esc(c)}</option>`).join('');
    draw();
  };
  $('#finTerm').onchange = load;
  ['cfClass', 'cfStatus'].forEach(i => $('#' + i).onchange = () => draw());
  $('#cfQ').oninput = () => draw();
  $('#cfCsv').onclick = () => {
    const rows = data.rows;
    downloadCSV(`collection-${FIN.year}-term${FIN.term}.csv`, [['Student ID', 'Class', 'Name', 'Fee factor', 'Route', ...ITEM_KEYS.map(k => ITEM_LABELS[k]), 'Transport', 'Discount', 'Balance b/f', 'Fee amount', 'Total paid', 'Outstanding', 'Status', 'Parent phone'],
      ...rows.map(r => [r.admission_no, r.class_name, r.name, r.fee_factor, r.route_name, ...ITEM_KEYS.map(k => r.items[k]), r.items.transport, r.discount, r.bf, r.due, r.paid, r.outstanding, r.status, r.parent_phone || ''])]);
  };
  await load();
}
function payDialog(studentId, year, term, done) {
  api(`/finance/statement/${studentId}?year=${year}`).then(({ student, statement }) => {
    const t = statement.terms[term - 1];
    modal('Record payment', `
      <p><strong>${esc(student.name)}</strong> (${esc(student.admission_no)}) — ${esc(statement.class_name)}<br>
      Term ${term} ${year}: due ${money(t.due)} · paid ${money(t.paid)} · <strong>outstanding ${money(t.outstanding)}</strong></p>
      <form id="payF"><div class="row">
        <div><label>Term<select name="term">${[1, 2, 3].map(x => `<option ${x === term ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
        <div><label>Amount (KES)<input name="amount" type="number" step="0.01" min="0.01" required autofocus value="${t.outstanding > 0 ? t.outstanding : ''}"></label></div>
        <div><label>Method<select name="method">${['Cash', 'M-Pesa', 'Bank', 'Cheque', 'Other'].map(m => `<option>${m}</option>`).join('')}</select></label></div>
        <div><label>Reference (M-Pesa code / slip)<input name="reference"></label></div>
        <div><label>Date<input type="date" name="paid_on" value="${new Date().toISOString().slice(0, 10)}"></label></div>
      </div><div id="payMsg"></div><button class="btn" type="submit">Save &amp; print receipt</button> <button class="btn outline" type="button" id="payCancel">Cancel</button></form>`, m => {
      m.querySelector('#payCancel').onclick = () => m.remove();
      m.querySelector('#payF').onsubmit = async e => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        try {
          const rec = await api('/finance/receipts', { method: 'POST', body: { ...f, student_id: studentId, year, term: Number(f.term), amount: Number(f.amount) } });
          m.remove(); done && done(); printReceipt(rec.id);
        } catch (err) { m.querySelector('#payMsg').innerHTML = msg(esc(err.message), false); }
      };
    });
  }).catch(err => alert(err.message));
}
async function printReceipt(id) {
  const { receipt: r, balance_after_term, settings: s } = await api('/finance/receipts/' + id);
  printDoc('Receipt ' + r.receipt_no, `${schoolHeader(s)}<h2>Official Fee Receipt</h2>
    ${r.voided ? `<p class="void">VOIDED — ${esc(r.void_reason)}</p>` : ''}
    <table class="kv"><tr><td>Receipt No.</td><td><strong>${esc(r.receipt_no)}</strong></td><td>Date</td><td>${fdate(r.paid_on)}</td></tr>
    <tr><td>Received from / for</td><td><strong>${esc(r.student_name)}</strong></td><td>Admission No.</td><td>${esc(r.admission_no)}</td></tr>
    <tr><td>Class</td><td>${esc(r.class_name || '')}</td><td>Fees for</td><td>Term ${r.term}, ${r.year}</td></tr>
    <tr><td>Amount received</td><td class="big">KES ${money(r.amount)}</td><td>Method</td><td>${esc(r.method)}${r.reference ? ' — ' + esc(r.reference) : ''}</td></tr>
    <tr><td>Balance after Term ${r.term}</td><td colspan="3"><strong>KES ${balance_after_term === null ? '—' : (balance_after_term < 0 ? money(-balance_after_term) + ' (credit)' : money(balance_after_term) || '0')}</strong></td></tr></table>
    <div class="sig"><div>Received by: ${esc(r.recorded_by_name || '')}</div><div>Signature / stamp</div></div>
    <p class="note">Thank you. Fees once paid are not refundable.</p>`);
}

// ---------------------------------------------------------------- Receipts
async function tabReceipts(body) {
  const { profiles } = await api(`/finance/profiles?year=${FIN.year}`);
  body.innerHTML = `<div class="card"><h2>Record a payment</h2>
    <form id="rcF" class="row">
      <div style="min-width:260px"><label>Learner (type name or ID)<input list="rcList" id="rcLearner" required autocomplete="off"></label>
        <datalist id="rcList">${profiles.map(p => `<option value="${esc(p.name)} — ${esc(p.admission_no)}"></option>`).join('')}</datalist></div>
      <div><label>Term<select name="term">${[1, 2, 3].map(t => `<option ${t === FIN.term ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <div><label>Amount (KES)<input name="amount" type="number" step="0.01" min="0.01" required></label></div>
      <div><label>Method<select name="method">${['Cash', 'M-Pesa', 'Bank', 'Cheque', 'Other'].map(m => `<option>${m}</option>`).join('')}</select></label></div>
      <div><label>Reference<input name="reference" placeholder="M-Pesa code / slip no."></label></div>
      <div><label>Date<input type="date" name="paid_on" value="${new Date().toISOString().slice(0, 10)}"></label></div>
      <div><button class="btn" type="submit">Save &amp; print</button></div>
    </form><div id="rcMsg"></div></div>
    <div class="card"><div class="toolbar"><h2 style="margin-right:auto">Receipts ${FIN.year}</h2>
      <label>Term<select id="rlTerm"><option value="">All</option>${[1, 2, 3].map(t => `<option>${t}</option>`).join('')}</select></label>
      <label>Search<input id="rlQ" placeholder="Name, ID, receipt no, reference"></label>
      <button class="btn outline" id="rlCsv" type="button">Export CSV</button></div><div id="rlOut"></div></div>`;
  $('#rcF').onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const p = profiles.find(x => `${x.name} — ${x.admission_no}` === $('#rcLearner').value);
    if (!p) return $('#rcMsg').innerHTML = msg('Pick the learner from the list that appears as you type.', false);
    try {
      const rec = await api('/finance/receipts', { method: 'POST', body: { ...f, student_id: p.student_id, year: FIN.year, term: Number(f.term), amount: Number(f.amount) } });
      $('#rcMsg').innerHTML = msg(`Saved as ${esc(rec.receipt_no)}.`); e.target.reset(); $('#rcLearner').value = ''; loadList(); printReceipt(rec.id);
    } catch (err) { $('#rcMsg').innerHTML = msg(esc(err.message), false); }
  };
  let list = [];
  const draw = () => {
    $('#rlOut').innerHTML = `<div class="tablewrap sm"><table><tr><th>Date</th><th>Receipt</th><th>Learner</th><th>Term</th><th class="num">Amount</th><th>Method</th><th>Reference</th><th>By</th><th></th></tr>
      ${list.map(r => `<tr class="${r.voided ? 'voided' : ''}"><td>${fdate(r.paid_on)}</td><td>${esc(r.receipt_no)}</td><td>${esc(r.student_name)}<br><small>${esc(r.admission_no)}</small></td><td>${r.term}</td><td class="num">${money(r.amount)}</td><td>${esc(r.method)}</td><td>${esc(r.reference || '')}</td><td>${esc(r.recorded_by_name || '')}</td>
      <td>${r.voided ? `<small>Voided: ${esc(r.void_reason)}</small>` : `<button class="btn outline sm" data-print="${r.id}">Print</button> <button class="btn outline sm" data-void="${r.id}">Void</button>`}</td></tr>`).join('') || '<tr><td colspan="9">No receipts yet.</td></tr>'}</table></div>`;
    document.querySelectorAll('[data-print]').forEach(b => b.onclick = () => printReceipt(b.dataset.print));
    document.querySelectorAll('[data-void]').forEach(b => b.onclick = async () => {
      const reason = prompt('Reason for voiding this receipt? (it stays on record, but stops counting)');
      if (!reason) return;
      try { await api(`/finance/receipts/${b.dataset.void}/void`, { method: 'POST', body: { reason } }); loadList(); } catch (err) { alert(err.message); }
    });
  };
  const loadList = async () => {
    const term = $('#rlTerm').value, q = $('#rlQ').value;
    list = (await api(`/finance/receipts?year=${FIN.year}${term ? '&term=' + term : ''}${q ? '&q=' + encodeURIComponent(q) : ''}`)).receipts; draw();
  };
  $('#rlTerm').onchange = loadList; $('#rlQ').oninput = (() => { let t; return () => { clearTimeout(t); t = setTimeout(loadList, 250); }; })();
  $('#rlCsv').onclick = () => downloadCSV(`receipts-${FIN.year}.csv`, [['Receipt', 'Date', 'Admission No', 'Learner', 'Term', 'Amount', 'Method', 'Reference', 'Recorded by', 'Voided', 'Void reason'],
    ...list.map(r => [r.receipt_no, r.paid_on, r.admission_no, r.student_name, r.term, r.amount, r.method, r.reference || '', r.recorded_by_name || '', r.voided ? 'Yes' : '', r.void_reason || ''])]);
  await loadList();
}

// ---------------------------------------------------------------- Balances
async function tabBalances(body) {
  const { rows } = await api(`/finance/balance?year=${FIN.year}`);
  const { settings } = await api('/finance/settings');
  body.innerHTML = `<div class="card toolbar">
    <label>Show<select id="bfS"><option value="owing">Owing only</option><option value="">Everyone</option><option>Cleared</option><option>Credit</option></select></label>
    <label>Class<select id="bfC"><option value="">All</option>${[...new Set(rows.map(r => r.class_name))].map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
    <label>Search<input id="bfQ" placeholder="Name or ID"></label>
    <button class="btn outline" id="bfCsv" type="button">Export CSV</button></div><div id="bfOut"></div>`;
  let shown = [];
  const draw = () => {
    const s = $('#bfS').value, c = $('#bfC').value, q = $('#bfQ').value.toLowerCase();
    shown = rows.filter(r => (!s || (s === 'owing' ? r.balance > 0.005 : r.status === s)) && (!c || r.class_name === c) && (!q || (r.name + r.admission_no).toLowerCase().includes(q)))
      .sort((a, b) => b.balance - a.balance);
    const tot = k => shown.reduce((a, r) => a + r[k], 0);
    $('#bfOut').innerHTML = `<div class="card"><div class="tablewrap sm"><table><tr><th>ID</th><th>Name</th><th>Class</th><th>Parent</th><th class="num">Opening b/f</th><th class="num">Billed T1</th><th class="num">T2</th><th class="num">T3</th><th class="num">Total billed</th><th class="num">Total paid</th><th class="num">Balance</th><th>Status</th><th>Remind</th></tr>
      <tr class="tot"><td colspan="4">TOTALS (${shown.length})</td><td class="num">${money(tot('opening'))}</td><td colspan="3"></td><td class="num">${money(tot('total_billed'))}</td><td class="num">${money(tot('total_paid'))}</td><td class="num">${money(tot('balance'))}</td><td colspan="2"></td></tr>
      ${shown.map(r => {
        const text = `Dear ${r.parent_name || 'Parent/Guardian'}, this is a gentle reminder from ${settings.school_name}: ${r.name} (${r.admission_no}) has a fee balance of KES ${r.balance.toLocaleString('en-KE')} for ${FIN.year}.` + (settings.paybill ? ` Pay via ${settings.paybill}, account ${r.admission_no}.` : '') + ' Thank you.';
        const wa = r.balance > 0 ? waLink(r.parent_phone, text) : '';
        return `<tr><td>${esc(r.admission_no)}</td><td>${esc(r.name)}</td><td>${esc(r.class_name)}</td><td>${esc(r.parent_name || '')}<br><small>${esc(r.parent_phone || '')}</small></td><td class="num">${money(r.opening)}</td>${r.billed.map(b => `<td class="num">${money(b)}</td>`).join('')}<td class="num">${money(r.total_billed)}</td><td class="num">${money(r.total_paid)}</td><td class="num ${r.balance > 0 ? 'owe' : ''}">${money(r.balance)}</td><td>${badge(r.status)}</td>
        <td>${wa ? `<a class="btn outline sm" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="13">Nothing to show.</td></tr>'}</table></div></div>`;
  };
  ['bfS', 'bfC'].forEach(i => $('#' + i).onchange = draw); $('#bfQ').oninput = draw;
  $('#bfCsv').onclick = () => downloadCSV(`fee-balances-${FIN.year}.csv`, [['ID', 'Name', 'Class', 'Parent', 'Phone', 'Opening b/f', 'Billed T1', 'Billed T2', 'Billed T3', 'Total billed', 'Paid T1', 'Paid T2', 'Paid T3', 'Total paid', 'Balance', 'Status'],
    ...shown.map(r => [r.admission_no, r.name, r.class_name, r.parent_name || '', r.parent_phone || '', r.opening, ...r.billed, r.total_billed, ...r.paid_by_term, r.total_paid, r.balance, r.status])]);
  draw();
}

// ---------------------------------------------------------------- Fee structure
async function tabStructure(body) {
  body.innerHTML = `<div class="card toolbar">${termSelect()}<span class="hint" style="margin:0">Fees per learner for the selected term. Each term and year has its own table.</span></div><div id="fsOut"></div>`;
  const load = async () => {
    FIN.term = Number($('#finTerm').value);
    const { rows } = await api(`/finance/structure?year=${FIN.year}&term=${FIN.term}`);
    $('#fsOut').innerHTML = `<div class="card"><h2>Term ${FIN.term} ${FIN.year} fees (KES)</h2><div class="tablewrap sm"><table class="edit"><tr><th>Class</th>${ITEM_KEYS.map(k => `<th>${ITEM_LABELS[k]}</th>`).join('')}<th class="num">Day-scholar total</th></tr>
      ${rows.map(r => `<tr data-c="${r.class_id}"><td><strong>${esc(r.class_name)}</strong></td>${ITEM_KEYS.map(k => `<td><input type="number" min="0" step="1" data-k="${k}" value="${r[k]}"></td>`).join('')}<td class="num tot-cell"></td></tr>`).join('')}</table></div>
      <p class="hint">Day-scholar total = Tuition + Feeding + Maintenance + Education + Exam + Assessment Books. Weekend tuition and accommodation are charged only to learners flagged for them. Transport comes from the Transport tab.</p>
      <div class="row"><div><button class="btn" id="fsSave" type="button">Save Term ${FIN.term}</button></div>
      <div><button class="btn outline" id="fsCopy" type="button">Copy to other terms / year…</button></div></div><div id="fsMsg"></div></div>`;
    const recalc = tr => { tr.querySelector('.tot-cell').textContent = money(['tuition', 'feeding', 'maintenance', 'education', 'exam', 'assessment_books'].reduce((a, k) => a + Number(tr.querySelector(`[data-k=${k}]`).value || 0), 0)); };
    document.querySelectorAll('#fsOut tr[data-c]').forEach(tr => { recalc(tr); tr.oninput = () => recalc(tr); });
    $('#fsSave').onclick = async () => {
      const out = [...document.querySelectorAll('#fsOut tr[data-c]')].map(tr => ({ class_id: Number(tr.dataset.c), ...Object.fromEntries(ITEM_KEYS.map(k => [k, Number(tr.querySelector(`[data-k=${k}]`).value || 0)])) }));
      try { await api('/finance/structure', { method: 'PUT', body: { year: FIN.year, term: FIN.term, rows: out } }); $('#fsMsg').innerHTML = msg('Saved.'); } catch (err) { $('#fsMsg').innerHTML = msg(esc(err.message), false); }
    };
    $('#fsCopy').onclick = () => {
      const targets = [];
      FIN.years.forEach(y => [1, 2, 3].forEach(t => { if (!(y === FIN.year && t === FIN.term)) targets.push([y, t]); }));
      modal('Copy fees', `<p>Copy the <strong>saved</strong> Term ${FIN.term} ${FIN.year} fees to:</p><form id="cpF"><div class="checks">${targets.map(([y, t]) => `<label><input type="checkbox" value="${y}-${t}" ${y === FIN.year ? 'checked' : ''}> Term ${t} ${y}</label>`).join('')}</div>
        <p class="hint">This overwrites the fees already saved for those terms. Save this table first if you just edited it.</p><div id="cpMsg"></div><button class="btn" type="submit">Copy</button> <button class="btn outline" type="button" id="cpX">Cancel</button></form>`, m => {
        m.querySelector('#cpX').onclick = () => m.remove();
        m.querySelector('#cpF').onsubmit = async e => {
          e.preventDefault();
          const to = [...m.querySelectorAll('input:checked')].map(i => { const [y, t] = i.value.split('-').map(Number); return { year: y, term: t }; });
          try { const r = await api('/finance/structure/copy', { method: 'POST', body: { from_year: FIN.year, from_term: FIN.term, to } }); m.remove(); $('#fsMsg').innerHTML = msg(`Copied (${r.copied} class rows).`); } catch (err) { m.querySelector('#cpMsg').innerHTML = msg(esc(err.message), false); }
        };
      });
    };
  };
  $('#finTerm').onchange = load; await load();
}

// ---------------------------------------------------------------- Transport
async function tabTransport(body) {
  const { routes } = await api(`/finance/routes?year=${FIN.year}`);
  body.innerHTML = `<div class="card"><h2>Transport routes &amp; ${FIN.year} fees (KES per term)</h2><div class="tablewrap sm"><table class="edit"><tr><th>Route</th><th>Vehicle reg.</th><th>Driver</th><th>Seats</th><th>Term 1</th><th>Term 2</th><th>Term 3</th><th class="num">Learners</th><th class="num">Seats left</th><th></th></tr>
    ${routes.map(r => `<tr data-id="${r.id}" class="${r.active ? '' : 'voided'}"><td><input data-k="name" value="${esc(r.name)}"></td><td><input data-k="vehicle_reg" value="${esc(r.vehicle_reg || '')}"></td><td><input data-k="driver" value="${esc(r.driver || '')}"></td><td><input data-k="seats" type="number" min="0" value="${r.seats ?? ''}" style="width:70px"></td>
      ${[1, 2, 3].map(t => `<td><input data-k="t${t}" type="number" min="0" value="${r['t' + t]}" style="width:90px"></td>`).join('')}
      <td class="num">${r.assigned}</td><td class="num ${r.seats && r.seats - r.assigned < 0 ? 'owe' : ''}">${r.seats ? r.seats - r.assigned : ''}</td>
      <td><button class="btn outline sm" data-save="${r.id}">Save</button> <button class="btn outline sm" data-del="${r.id}">${r.active ? 'Remove' : 'Inactive'}</button></td></tr>`).join('') || '<tr><td colspan="10">No routes yet — add one below.</td></tr>'}</table></div></div>
    <div class="card"><h2>Add a route</h2><form id="rtF" class="row"><div><label>Route name<input name="name" required></label></div><div><label>Vehicle reg.<input name="vehicle_reg"></label></div><div><label>Driver<input name="driver"></label></div><div><label>Seats<input name="seats" type="number" min="0"></label></div><div><button class="btn" type="submit">Add route</button></div></form><div id="rtMsg"></div>
    <p class="hint">After adding, set its Term 1–3 fees in the table above and press Save. Fees are per year, so ${FIN.year} fees don't change earlier years.</p></div>`;
  document.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'), v = k => tr.querySelector(`[data-k=${k}]`).value, id = b.dataset.save;
    try {
      await api(`/finance/routes/${id}`, { method: 'PUT', body: { name: v('name'), vehicle_reg: v('vehicle_reg'), driver: v('driver'), seats: v('seats'), active: 1 } });
      await api(`/finance/routes/${id}/fees`, { method: 'PUT', body: { year: FIN.year, t1: v('t1'), t2: v('t2'), t3: v('t3') } });
      $('#rtMsg').innerHTML = msg('Saved.'); loadTab();
    } catch (err) { $('#rtMsg').innerHTML = msg(esc(err.message), false); }
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Remove this route? If learners already use it, it will just be hidden from new selections.')) return;
    try { const r = await api(`/finance/routes/${b.dataset.del}`, { method: 'DELETE' }); if (r.message) alert(r.message); loadTab(); } catch (err) { alert(err.message); }
  });
  $('#rtF').onsubmit = async e => { e.preventDefault(); try { await api('/finance/routes', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); loadTab(); } catch (err) { $('#rtMsg').innerHTML = msg(esc(err.message), false); } };
}

// ---------------------------------------------------------------- Learner profiles
async function tabProfiles(body) {
  const [{ profiles, missing, routes }, { classes }] = await Promise.all([api(`/finance/profiles?year=${FIN.year}`), api('/classes')]);
  const dirty = new Map();
  body.innerHTML = `${missing.length ? `<div class="card warnbox"><strong>${missing.length} learner(s) in the register are not set up for ${FIN.year}.</strong>
      <button class="btn outline sm" id="pfAdd" type="button">Add all active learners to ${FIN.year}</button>
      <details><summary>Show who</summary><p>${missing.map(m => `${esc(m.name)} (${esc(m.admission_no)}, ${esc(m.class_name || '—')}${m.status && m.status !== 'Active' ? ', ' + esc(m.status) : ''})`).join('; ')}</p></details></div>` : ''}
    <div class="card"><div class="toolbar"><h2 style="margin-right:auto">Learner fee profiles ${FIN.year} (${profiles.length})</h2>
      <label>Search<input id="pfQ" placeholder="Name or ID"></label><button class="btn" id="pfSave" type="button" disabled>Save changes</button></div>
      <p class="hint"><strong>Fee factor</strong>: 1 = full fee, 0.5 = pays half, 0 = fully sponsored (applies to every fee item except transport). <strong>Opening balance</strong>: leave empty to carry forward last year's closing balance automatically; type a number to override it.</p>
      <div class="tablewrap sm"><table class="edit" id="pfT"><tr><th>ID</th><th>Name</th><th>Class</th><th>Factor</th><th>Boarding</th><th>Weekend</th><th>Route</th><th>Discount / term</th><th>Opening b/f</th><th>Parent</th><th>Phone</th><th>Status</th></tr>
      ${profiles.map(p => `<tr data-s="${p.student_id}"><td>${esc(p.admission_no)}</td><td>${esc(p.name)}</td>
        <td><select data-k="class_id">${classes.map(c => `<option value="${c.id}" ${c.id === p.class_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></td>
        <td><input data-k="fee_factor" type="number" step="0.05" min="0" value="${p.fee_factor}" style="width:70px"></td>
        <td><input data-k="boarding" type="checkbox" ${p.boarding ? 'checked' : ''}></td><td><input data-k="weekend" type="checkbox" ${p.weekend ? 'checked' : ''}></td>
        <td><select data-k="route_id"><option value="">None</option>${routes.map(r => `<option value="${r.id}" ${r.id === p.route_id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></td>
        <td><input data-k="discount" type="number" min="0" value="${p.discount}" style="width:90px"></td>
        <td><input data-k="opening_balance" type="number" value="${p.opening_balance ?? ''}" placeholder="carry" style="width:100px"></td>
        <td><input data-k="parent_name" value="${esc(p.parent_name || '')}"></td><td><input data-k="parent_phone" value="${esc(p.parent_phone || '')}" style="width:120px"></td>
        <td><select data-k="status">${['Active', 'Withdrawn', 'Transferred', 'Completed'].map(s => `<option ${s === (p.status || 'Active') ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('')}</table></div><div id="pfMsg"></div></div>`;
  $('#pfAdd') && ($('#pfAdd').onclick = async () => { const r = await api('/finance/profiles/init', { method: 'POST', body: { year: FIN.year, mode: 'current' } }); alert(`${r.created} learner(s) added.`); loadTab(); });
  const read = tr => { const o = { student_id: Number(tr.dataset.s) }; tr.querySelectorAll('[data-k]').forEach(el => { o[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; }); return o; };
  $('#pfT').addEventListener('input', e => { const tr = e.target.closest('tr[data-s]'); if (tr) { dirty.set(tr.dataset.s, tr); tr.classList.add('dirty'); $('#pfSave').disabled = false; } });
  $('#pfSave').onclick = async () => {
    try { const r = await api('/finance/profiles/bulk', { method: 'PUT', body: { year: FIN.year, rows: [...dirty.values()].map(read) } }); $('#pfMsg').innerHTML = msg(`${r.saved} learner(s) saved.`); dirty.forEach(tr => tr.classList.remove('dirty')); dirty.clear(); $('#pfSave').disabled = true; }
    catch (err) { $('#pfMsg').innerHTML = msg(esc(err.message), false); }
  };
  $('#pfQ').oninput = e => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#pfT tr[data-s]').forEach(tr => { tr.style.display = tr.textContent.toLowerCase().includes(q) || tr.querySelector('[data-k=parent_name]').value.toLowerCase().includes(q) ? '' : 'none'; }); };
}

// ---------------------------------------------------------------- Year setup
async function tabYearSetup(body) {
  const [prof, ...st] = await Promise.all([api(`/finance/profiles?year=${FIN.year}`), ...[1, 2, 3].map(t => api(`/finance/structure?year=${FIN.year}&term=${t}`))]);
  const routes = await api(`/finance/routes?year=${FIN.year}`);
  const hasFees = st.map(s => s.rows.some(r => ITEM_KEYS.some(k => r[k] > 0)));
  const tick = ok => ok ? '✅' : '⬜';
  const prev = FIN.years.filter(y => y < FIN.year);
  body.innerHTML = `<div class="card"><h2>${FIN.year} setup checklist</h2><ul class="check">
      <li>${tick(prof.profiles.length)} Learners set up for ${FIN.year}: <strong>${prof.profiles.length}</strong>${prof.missing.length ? ` (${prof.missing.length} in the register not yet added)` : ''}</li>
      ${[1, 2, 3].map(t => `<li>${tick(hasFees[t - 1])} Term ${t} fee structure entered</li>`).join('')}
      <li>${tick(routes.routes.some(r => r.t1 + r.t2 + r.t3 > 0))} Transport fees entered for ${FIN.year}</li></ul></div>
    <div class="card"><h2>Option A — Add current learners to ${FIN.year}</h2>
      <p>Use this for the <strong>first year you use the system</strong> (e.g. 2026). Every active learner in the register is added to ${FIN.year} in their current class, at full fee. Then fine-tune boarding, sponsorship, transport and opening balances under <strong>Learner Profiles</strong>.</p>
      <button class="btn" id="yoA" type="button">Add all active learners to ${FIN.year}</button></div>
    <div class="card"><h2>Option B — Start ${FIN.year} from a previous year</h2>
      ${prev.length ? `<p>Copies each learner's fee settings (sponsorship, boarding, route, discount) and moves them up one class. <strong>Any unpaid balance at the end of the previous year carries forward automatically</strong> as their ${FIN.year} Term 1 balance b/f (unless you type an override in Learner Profiles).</p>
      <form id="yoB"><div class="row"><div><label>Copy from<select name="from_year">${prev.map(y => `<option ${y === prev[prev.length - 1] ? 'selected' : ''}>${y}</option>`).join('')}</select></label></div></div>
      <label class="inline"><input type="checkbox" name="promote" checked> Promote each learner to the next class (untick to keep the same class)</label>
      <label class="inline"><input type="checkbox" name="update_register"> Also move learners to the new class in the school register (affects attendance &amp; teacher views — tick only when the new year really starts). Grade 9 learners are marked Completed.</label>
      <button class="btn" type="submit">Set up ${FIN.year}</button></form>` : '<p>There is no earlier year to copy from.</p>'}</div><div id="yoMsg"></div>`;
  $('#yoA').onclick = async () => { try { const r = await api('/finance/profiles/init', { method: 'POST', body: { year: FIN.year, mode: 'current' } }); $('#yoMsg').innerHTML = msg(`${r.created} learner(s) added to ${FIN.year}.`); setTimeout(loadTab, 900); } catch (err) { $('#yoMsg').innerHTML = msg(esc(err.message), false); } };
  const f = $('#yoB');
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target), upd = fd.get('update_register') === 'on';
    if (upd && !confirm('This changes every learner’s class in the school register. Continue?')) return;
    try { const r = await api('/finance/profiles/init', { method: 'POST', body: { year: FIN.year, mode: 'promote', from_year: Number(fd.get('from_year')), promote: fd.get('promote') === 'on', update_register: upd } });
      $('#yoMsg').innerHTML = msg(`${r.created} learner(s) added; ${r.graduated} finished Grade 9; ${r.skipped} skipped (withdrawn/transferred).`); setTimeout(loadTab, 1200); } catch (err) { $('#yoMsg').innerHTML = msg(esc(err.message), false); }
  };
}

// ---------------------------------------------------------------- Import
async function tabImport(body) {
  body.innerHTML = `<div class="card"><h2>Import learners &amp; fee profiles into ${FIN.year}</h2>
    <p>Upload a CSV (in Excel: <em>File → Save As → CSV</em>) with these column headings: <code>admission_no, name, class, fee_factor, boarding, weekend, route, discount, opening_balance, parent_name, parent_phone</code>. New learners are created; existing ones (matched by admission_no) are updated.</p>
    <div class="row"><div><button class="btn outline" id="tplS" type="button">Download template</button></div><div><input type="file" id="fileS" accept=".csv"></div><div><button class="btn" id="goS" type="button" disabled>Import</button></div></div><div id="msgS"></div></div>
    <div class="card"><h2>Import payments already collected (${FIN.year})</h2>
    <p>Upload a CSV with <code>admission_no</code> and one or more columns named <code>payment1</code>, <code>payment2</code>… — exactly like the Payment 1–6 columns of your Excel collection sheet. Each amount becomes a receipt (method “Imported”). Importing the same term twice is safe: learners already imported are skipped.</p>
    <div class="row"><div>${termSelect('impTerm')}</div><div><button class="btn outline" id="tplP" type="button">Download template</button></div><div><input type="file" id="fileP" accept=".csv"></div><div><button class="btn" id="goP" type="button" disabled>Import</button></div></div><div id="msgP"></div></div>`;
  $('#tplS').onclick = () => downloadCSV('learners-template.csv', [['admission_no', 'name', 'class', 'fee_factor', 'boarding', 'weekend', 'route', 'discount', 'opening_balance', 'parent_name', 'parent_phone'], ['1900', 'Example Learner', 'Grade 5', '1', 'No', 'No', 'Masinde A', '0', '0', 'Example Parent', '0700000000']]);
  $('#tplP').onclick = () => downloadCSV('payments-template.csv', [['admission_no', 'payment1', 'payment2', 'payment3', 'payment4', 'payment5', 'payment6'], ['1900', '6000', '2000', '', '', '', '']]);
  let rowsS = [], rowsP = [];
  const read = (input, cb) => { const f = input.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => cb(parseCSV(String(rd.result))); rd.readAsText(f); };
  $('#fileS').onchange = e => read(e.target, r => { rowsS = r; $('#msgS').innerHTML = msg(`${r.length} row(s) read. Press Import to continue.`); $('#goS').disabled = !r.length; });
  $('#fileP').onchange = e => read(e.target, r => { rowsP = r.map(x => ({ admission_no: x.admission_no, paid_on: x.paid_on || x.date || undefined, payments: Object.keys(x).filter(k => /^payment/.test(k)).map(k => x[k]).filter(v => v !== '') })); $('#msgP').innerHTML = msg(`${r.length} row(s) read. Press Import to continue.`); $('#goP').disabled = !r.length; });
  const report = (r, extra) => `<p>${extra}</p>${r.errors && r.errors.length ? `<details open><summary>${r.errors.length} problem(s)</summary><ul>${r.errors.slice(0, 50).map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}`;
  $('#goS').onclick = async () => { try { const r = await api('/finance/import/students', { method: 'POST', body: { year: FIN.year, rows: rowsS } }); $('#msgS').innerHTML = msg(report(r, `Done: ${r.created} new, ${r.updated} updated.`), !r.errors.length); } catch (err) { $('#msgS').innerHTML = msg(esc(err.message), false); } };
  $('#goP').onclick = async () => { try { const r = await api('/finance/import/payments', { method: 'POST', body: { year: FIN.year, term: Number($('#impTerm').value), rows: rowsP } }); $('#msgP').innerHTML = msg(report(r, `Done: ${r.receipts} receipt(s), KES ${money(r.total)}${r.skipped.length ? `; ${r.skipped.length} learner(s) already imported and skipped` : ''}.`), !r.errors.length); } catch (err) { $('#msgP').innerHTML = msg(esc(err.message), false); } };
}

// ---------------------------------------------------------------- Settings
async function tabSettings(body) {
  const { settings, terms } = await api(`/finance/settings?year=${FIN.year}`);
  const T = n => terms.find(t => t.term === n) || {};
  body.innerHTML = `<div class="card"><h2>School &amp; payment details (printed on receipts and statements)</h2><form id="stF">
    <div class="row">${[['school_name', 'School name'], ['paybill', 'Paybill / Till number'], ['bank', 'Bank & account details'], ['phone', 'Phone'], ['email', 'Email'], ['bursar', 'Bursar / signatory']].map(([k, l]) => `<div><label>${l}<input name="${k}" value="${esc(settings[k])}"></label></div>`).join('')}</div>
    <h2>${FIN.year} term calendar</h2><table class="edit"><tr><th>Term</th><th>Opens</th><th>Closes</th><th>Fees due by</th></tr>
    ${[1, 2, 3].map(n => `<tr><td>Term ${n}</td>${['opens', 'closes', 'due_by'].map(k => `<td><input type="date" data-t="${n}" data-k="${k}" value="${esc(T(n)[k] || '')}"></td>`).join('')}</tr>`).join('')}</table>
    <button class="btn" type="submit">Save settings</button></form><div id="stMsg"></div></div>`;
  $('#stF').onsubmit = async e => {
    e.preventDefault();
    const s = Object.fromEntries(new FormData(e.target));
    const ts = [1, 2, 3].map(n => ({ year: FIN.year, term: n, ...Object.fromEntries(['opens', 'closes', 'due_by'].map(k => [k, document.querySelector(`[data-t="${n}"][data-k="${k}"]`).value])) }));
    try { await api('/finance/settings', { method: 'PUT', body: { settings: s, terms: ts } }); $('#stMsg').innerHTML = msg('Saved.'); } catch (err) { $('#stMsg').innerHTML = msg(esc(err.message), false); }
  };
}

// ---------------------------------------------------------------- Parent / student view
async function renderFamilyFees(main) {
  const students = await myStudents();
  main.innerHTML = `<h1>Fees</h1><div class="card toolbar"><label>Learner${studentPicker(students, 'famPick')}</label>
    <label>Year<select id="famYear"></select></label></div><div id="famOut"><p>Select a learner to see the fee statement.</p></div>`;
  if (students.length === 1) $('#famPick').value = students[0].id;
  const show = async () => {
    const id = $('#famPick').value; if (!id) return;
    const yr = $('#famYear').value;
    const d = await api(`/finance/statement/${id}${yr ? '?year=' + yr : ''}`);
    $('#famYear').innerHTML = d.years.map(y => `<option ${y === d.year ? 'selected' : ''}>${y}</option>`).join('');
    if (!d.statement) { $('#famOut').innerHTML = '<div class="card"><p>No fee records for this learner yet. Please contact the school office.</p></div>'; return; }
    const s = d.statement;
    $('#famOut').innerHTML = `<div class="card"><div class="toolbar"><h2 style="margin-right:auto">${esc(d.student.name)} — ${esc(s.class_name)} · ${d.year}</h2><button class="btn outline" id="famPrint" type="button">Print statement</button></div>
      <table><tr><th>Term</th><th class="num">Balance b/f</th><th class="num">Term fees</th><th class="num">Discount</th><th class="num">Total due</th><th class="num">Paid</th><th class="num">Outstanding</th><th>Due by</th></tr>
      ${s.terms.map(t => `<tr><td>Term ${t.term}</td><td class="num">${money(t.bf)}</td><td class="num">${money(t.charges)}</td><td class="num">${money(t.discount)}</td><td class="num">${money(t.due)}</td><td class="num">${money(t.paid)}</td><td class="num ${t.outstanding > 0 ? 'owe' : ''}">${money(t.outstanding)}</td><td>${fdate(t.due_by)}</td></tr>`).join('')}</table>
      <p style="margin-top:12px"><strong>Current balance: KES ${s.closing < 0 ? money(-s.closing) + ' (credit)' : (money(s.closing) || '0')}</strong></p>
      ${d.settings.paybill ? `<p class="hint">Pay via Paybill/Till <strong>${esc(d.settings.paybill)}</strong>, account <strong>${esc(d.student.admission_no)}</strong>.</p>` : ''}</div>
      <div class="card"><h2>Payments received</h2><table><tr><th>Date</th><th>Receipt</th><th>Term</th><th class="num">Amount</th><th>Method</th><th></th></tr>
      ${d.receipts.filter(r => !r.voided).map(r => `<tr><td>${fdate(r.paid_on)}</td><td>${esc(r.receipt_no)}</td><td>${r.term}</td><td class="num">${money(r.amount)}</td><td>${esc(r.method)}</td><td><button class="btn outline sm" data-rc="${r.id}">Print</button></td></tr>`).join('') || '<tr><td colspan="6">No payments recorded.</td></tr>'}</table></div>`;
    document.querySelectorAll('[data-rc]').forEach(b => b.onclick = () => printReceipt(b.dataset.rc));
    $('#famPrint').onclick = () => printDoc('Fee statement', `${schoolHeader(d.settings)}<h2>Fee Statement ${d.year}</h2>
      <table class="kv"><tr><td>Learner</td><td><strong>${esc(d.student.name)}</strong></td><td>Admission No.</td><td>${esc(d.student.admission_no)}</td></tr><tr><td>Class</td><td>${esc(s.class_name)}</td><td>Printed</td><td>${fdate(new Date().toISOString().slice(0, 10))}</td></tr></table>
      <table><tr><th>Term</th><th class="n">Balance b/f</th><th class="n">Term fees</th><th class="n">Discount</th><th class="n">Total due</th><th class="n">Paid</th><th class="n">Outstanding</th><th>Due by</th></tr>
      ${s.terms.map(t => `<tr><td>Term ${t.term}</td><td class="n">${money(t.bf)}</td><td class="n">${money(t.charges)}</td><td class="n">${money(t.discount)}</td><td class="n">${money(t.due)}</td><td class="n">${money(t.paid)}</td><td class="n">${money(t.outstanding)}</td><td>${fdate(t.due_by)}</td></tr>`).join('')}</table>
      <p class="big">Balance: KES ${s.closing < 0 ? money(-s.closing) + ' (credit)' : (money(s.closing) || '0')}</p>
      <table><tr><th>Date</th><th>Receipt</th><th>Term</th><th class="n">Amount</th><th>Method</th></tr>${d.receipts.filter(r => !r.voided).map(r => `<tr><td>${fdate(r.paid_on)}</td><td>${esc(r.receipt_no)}</td><td>${r.term}</td><td class="n">${money(r.amount)}</td><td>${esc(r.method)}</td></tr>`).join('') || '<tr><td colspan="5">No payments recorded.</td></tr>'}</table>
      <p class="note">${d.settings.paybill ? `Pay via Paybill/Till ${esc(d.settings.paybill)}, account ${esc(d.student.admission_no)}. ` : ''}${d.settings.bank ? esc(d.settings.bank) + '. ' : ''}Please quote the admission number when paying.</p>`);
  };
  $('#famPick').onchange = () => { $('#famYear').innerHTML = ''; show(); };
  $('#famYear').onchange = show;
  if (students.length === 1) show();
}
