const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent } = require('../middleware/scope');
const { computeYear, ITEM_KEYS, TERMS, r2 } = require('../lib/finance');

const router = express.Router();
router.use(requireAuth);
const admin = requireRole('admin');

const METHODS = ['Cash', 'M-Pesa', 'Bank', 'Cheque', 'Other', 'Imported'];
const toYear = v => { const y = parseInt(v, 10); return y >= 2000 && y <= 2100 ? y : null; };
const toTerm = v => { const t = parseInt(v, 10); return TERMS.includes(t) ? t : null; };
const toId = v => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : null; };
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const flag = v => (v === true || v === 1 || v === '1' || /^(y|yes|true)$/i.test(String(v || ''))) ? 1 : 0;
const today = () => new Date().toISOString().slice(0, 10);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

function getYearRow(year, studentId) {
  const computed = computeYear(year);
  if (!computed) return null;
  if (computed.byStudent && typeof computed.byStudent.get === 'function') {
    return computed.byStudent.get(Number(studentId)) || null;
  }
  if (Array.isArray(computed.rows)) {
    return computed.rows.find(r => Number(r.student_id) === Number(studentId)) || null;
  }
  return null;
}

// ---------- Settings (readable by all logged-in users: needed for printed statements) ----------
function getSettings() {
  const o = {};
  db.prepare('SELECT key, value FROM school_settings').all().forEach(r => { o[r.key] = r.value; });
  return {
    school_name: o.school_name || 'Walt Academy of Excellence',
    paybill: o.paybill || '',
    bank: o.bank || '',
    phone: o.phone || '',
    email: o.email || '',
    bursar: o.bursar || '',
  };
}

router.get('/settings', (req, res) => {
  const year = toYear(req.query.year);
  const terms = year ? db.prepare('SELECT * FROM fee_terms WHERE year = ? ORDER BY term').all(year) : [];
  res.json({ settings: getSettings(), terms });
});

router.put('/settings', admin, (req, res) => {
  const { settings = {}, terms = [] } = req.body || {};
  const up = db.prepare(`INSERT INTO school_settings (key,value) VALUES (?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  const tup = db.prepare(`INSERT INTO fee_terms (year,term,opens,closes,due_by) VALUES (?,?,?,?,?)
    ON CONFLICT(year,term) DO UPDATE SET opens=excluded.opens, closes=excluded.closes, due_by=excluded.due_by`);
  db.transaction(() => {
    ['school_name', 'paybill', 'bank', 'phone', 'email', 'bursar'].forEach(k => {
      if (k in settings) up.run(k, String(settings[k] || ''));
    });
    if (Array.isArray(terms)) {
      terms.forEach(t => {
        const y = toYear(t.year);
        const tm = toTerm(t.term);
        if (y && tm) tup.run(y, tm, t.opens || null, t.closes || null, t.due_by || null);
      });
    }
  })();
  res.json({ ok: true });
});

// ---------- Years ----------
router.get('/years', admin, (req, res) => {
  const set = new Set([2026, 2027]);
  ['student_fee_profiles', 'fee_structure', 'fee_receipts'].forEach(t =>
    db.prepare(`SELECT DISTINCT year FROM ${t}`).all().forEach(r => {
      const y = toYear(r.year);
      if (y) set.add(y);
    })
  );
  res.json({ years: [...set].sort((a, b) => a - b) });
});

// ---------- Fee structure ----------
router.get('/structure', admin, (req, res) => {
  const year = toYear(req.query.year), term = toTerm(req.query.term);
  if (!year || !term) return bad(res, 'Year and term are required.');
  const rows = db.prepare(`
    SELECT c.id AS class_id, c.name AS class_name,
      COALESCE(f.tuition,0) tuition, COALESCE(f.feeding,0) feeding, COALESCE(f.maintenance,0) maintenance,
      COALESCE(f.education,0) education, COALESCE(f.exam,0) exam, COALESCE(f.assessment_books,0) assessment_books,
      COALESCE(f.weekend_tuition,0) weekend_tuition, COALESCE(f.accommodation,0) accommodation
    FROM classes c LEFT JOIN fee_structure f ON f.class_id = c.id AND f.year = ? AND f.term = ?
    ORDER BY COALESCE(c.sort_order, c.id)`).all(year, term);
  res.json({ rows });
});

router.put('/structure', admin, (req, res) => {
  const year = toYear(req.body.year), term = toTerm(req.body.term), rows = req.body.rows || [];
  if (!year || !term) return bad(res, 'Year and term are required.');
  const up = db.prepare(`INSERT INTO fee_structure (year,term,class_id,${ITEM_KEYS.join(',')})
    VALUES (?,?,?,${ITEM_KEYS.map(() => '?').join(',')})
    ON CONFLICT(year,term,class_id) DO UPDATE SET ${ITEM_KEYS.map(k => `${k}=excluded.${k}`).join(',')}`);
  db.transaction(() => rows.forEach(r => {
    const cid = toId(r.class_id);
    if (!cid) return;
    up.run(year, term, cid, ...ITEM_KEYS.map(k => Math.max(0, num(r[k]))));
  }))();
  res.json({ ok: true });
});

router.post('/structure/copy', admin, (req, res) => {
  const fy = toYear(req.body.from_year), ft = toTerm(req.body.from_term), to = req.body.to || [];
  if (!fy || !ft || !Array.isArray(to) || !to.length) return bad(res, 'Choose what to copy from and where to.');
  const src = db.prepare('SELECT * FROM fee_structure WHERE year=? AND term=?').all(fy, ft);
  if (!src.length) return bad(res, 'The source term has no fees saved yet.');
  const up = db.prepare(`INSERT INTO fee_structure (year,term,class_id,${ITEM_KEYS.join(',')})
    VALUES (?,?,?,${ITEM_KEYS.map(() => '?').join(',')})
    ON CONFLICT(year,term,class_id) DO UPDATE SET ${ITEM_KEYS.map(k => `${k}=excluded.${k}`).join(',')}`);
  let n = 0;
  db.transaction(() => to.forEach(t => {
    const y = toYear(t.year), tm = toTerm(t.term);
    if (!y || !tm || (y === fy && tm === ft)) return;
    src.forEach(r => { up.run(y, tm, r.class_id, ...ITEM_KEYS.map(k => r[k])); n++; });
  }))();
  res.json({ ok: true, copied: n });
});

// ---------- Transport ----------
router.get('/routes', admin, (req, res) => {
  const year = toYear(req.query.year) || 2027;
  const routes = db.prepare('SELECT * FROM transport_routes ORDER BY name').all();
  const fees = db.prepare('SELECT * FROM route_fees WHERE year = ?').all(year);
  const counts = db.prepare('SELECT route_id, COUNT(*) n FROM student_fee_profiles WHERE year=? AND route_id IS NOT NULL GROUP BY route_id').all(year);
  res.json({
    routes: routes.map(r => ({
      ...r,
      t1: (fees.find(f => f.route_id === r.id && f.term === 1) || {}).amount || 0,
      t2: (fees.find(f => f.route_id === r.id && f.term === 2) || {}).amount || 0,
      t3: (fees.find(f => f.route_id === r.id && f.term === 3) || {}).amount || 0,
      assigned: (counts.find(c => c.route_id === r.id) || {}).n || 0,
    })),
  });
});

router.post('/routes', admin, (req, res) => {
  const { name, vehicle_reg, driver, seats } = req.body || {};
  if (!name || !String(name).trim()) return bad(res, 'Route name is required.');
  try {
    const info = db.prepare('INSERT INTO transport_routes (name,vehicle_reg,driver,seats) VALUES (?,?,?,?)')
      .run(String(name).trim(), vehicle_reg || null, driver || null, seats ? Math.max(1, num(seats)) : null);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch {
    bad(res, 'A route with that name already exists.', 409);
  }
});

router.put('/routes/:id', admin, (req, res) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, 'Invalid route ID.');
  const { name, vehicle_reg, driver, seats, active } = req.body || {};
  const info = db.prepare(`UPDATE transport_routes SET name=COALESCE(?,name), vehicle_reg=?, driver=?, seats=?, active=COALESCE(?,active) WHERE id=?`)
    .run(name ? String(name).trim() : null, vehicle_reg || null, driver || null, seats ? Math.max(1, num(seats)) : null, active == null ? null : (active ? 1 : 0), id);
  if (!info.changes) return bad(res, 'Route not found.', 404);
  res.json({ ok: true });
});

router.put('/routes/:id/fees', admin, (req, res) => {
  const id = toId(req.params.id);
  const year = toYear(req.body.year);
  if (!id) return bad(res, 'Invalid route ID.');
  if (!year) return bad(res, 'Year is required.');
  const up = db.prepare(`INSERT INTO route_fees (route_id,year,term,amount) VALUES (?,?,?,?)
    ON CONFLICT(route_id,year,term) DO UPDATE SET amount=excluded.amount`);
  db.transaction(() => [1, 2, 3].forEach(t => up.run(id, year, t, Math.max(0, num(req.body['t' + t])))))();
  res.json({ ok: true });
});

router.delete('/routes/:id', admin, (req, res) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, 'Invalid route ID.');
  const used = db.prepare('SELECT COUNT(*) n FROM student_fee_profiles WHERE route_id=?').get(id).n;
  if (used) {
    db.prepare('UPDATE transport_routes SET active=0 WHERE id=?').run(id);
    return res.json({ ok: true, deactivated: true, message: `Route is used by ${used} learner record(s), so it was deactivated instead of deleted.` });
  }
  db.prepare('DELETE FROM transport_routes WHERE id=?').run(id);
  res.json({ ok: true });
});

// ---------- Learner fee profiles (per year) ----------
router.get('/profiles', admin, (req, res) => {
  const year = toYear(req.query.year);
  if (!year) return bad(res, 'Year is required.');
  const profiles = db.prepare(`
    SELECT p.*, s.name, s.admission_no, s.parent_name, s.parent_phone, s.status
    FROM student_fee_profiles p JOIN students s ON s.id = p.student_id
    LEFT JOIN classes c ON c.id = p.class_id
    WHERE p.year = ? ORDER BY COALESCE(c.sort_order,9999), s.name`).all(year);
  const missing = db.prepare(`
    SELECT s.id, s.name, s.admission_no, c.name AS class_name, s.status FROM students s
    LEFT JOIN classes c ON c.id = s.class_id
    WHERE s.id NOT IN (SELECT student_id FROM student_fee_profiles WHERE year = ?)
    ORDER BY COALESCE(c.sort_order,9999), s.name`).all(year);
  const routes = db.prepare('SELECT id, name FROM transport_routes WHERE active=1 ORDER BY name').all();
  res.json({ profiles, missing, routes });
});

router.put('/profiles/bulk', admin, (req, res) => {
  const year = toYear(req.body.year), rows = req.body.rows || [];
  if (!year) return bad(res, 'Year is required.');
  const up = db.prepare(`INSERT INTO student_fee_profiles (student_id,year,class_id,fee_factor,boarding,weekend,route_id,discount,opening_balance)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(student_id,year) DO UPDATE SET class_id=excluded.class_id, fee_factor=excluded.fee_factor, boarding=excluded.boarding,
      weekend=excluded.weekend, route_id=excluded.route_id, discount=excluded.discount, opening_balance=excluded.opening_balance`);
  const us = db.prepare('UPDATE students SET parent_name=?, parent_phone=?, status=? WHERE id=?');
  let saved = 0;
  db.transaction(() => rows.forEach(r => {
    const sid = toId(r.student_id);
    if (!sid) return;
    const ob = r.opening_balance === '' || r.opening_balance == null ? null : num(r.opening_balance);
    up.run(
      sid,
      year,
      toId(r.class_id) || null,
      Math.max(0, num(r.fee_factor, 1)),
      flag(r.boarding),
      flag(r.weekend),
      toId(r.route_id) || null,
      Math.max(0, num(r.discount)),
      ob
    );
    us.run(r.parent_name || null, r.parent_phone || null, r.status || 'Active', sid);
    saved++;
  }))();
  res.json({ ok: true, saved });
});

router.post('/profiles/init', admin, (req, res) => {
  const year = toYear(req.body.year), mode = req.body.mode;
  if (!year) return bad(res, 'Year is required.');
  const ins = db.prepare(`INSERT OR IGNORE INTO student_fee_profiles (student_id,year,class_id,fee_factor,boarding,weekend,route_id,discount,opening_balance)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  let created = 0, graduated = 0, skipped = 0;
  if (mode === 'current') {
    db.transaction(() => db.prepare(`SELECT id, class_id FROM students WHERE COALESCE(status,'Active') = 'Active'`).all()
      .forEach(s => { if (ins.run(s.id, year, s.class_id, 1, 0, 0, null, 0, null).changes) created++; }))();
    return res.json({ ok: true, created });
  }
  if (mode === 'promote') {
    const from = toYear(req.body.from_year);
    if (!from || from >= year) return bad(res, 'Pick an earlier year to copy from.');
    const classes = db.prepare('SELECT id FROM classes ORDER BY COALESCE(sort_order,id)').all().map(c => c.id);
    const move = !!req.body.update_register;
    const prof = db.prepare(`SELECT p.*, s.status FROM student_fee_profiles p JOIN students s ON s.id=p.student_id WHERE p.year=?`).all(from);
    if (!prof.length) return bad(res, `No learners are set up for ${from} yet.`);
    db.transaction(() => prof.forEach(p => {
      if (!['Active', null, ''].includes(p.status)) { skipped++; return; }
      const i = classes.indexOf(p.class_id);
      const next = req.body.promote === false ? p.class_id : classes[i + 1];
      if (!next) { graduated++; if (move) db.prepare(`UPDATE students SET status='Completed' WHERE id=?`).run(p.student_id); return; }
      if (ins.run(p.student_id, year, next, p.fee_factor, p.boarding, p.weekend, p.route_id, p.discount, null).changes) {
        created++;
        if (move) db.prepare('UPDATE students SET class_id=? WHERE id=?').run(next, p.student_id);
      }
    }))();
    return res.json({ ok: true, created, graduated, skipped });
  }
  bad(res, 'Choose how to set up the year.');
});

router.delete('/profiles/:studentId/:year', admin, (req, res) => {
  const sid = toId(req.params.studentId);
  const year = toYear(req.params.year);
  if (!sid || !year) return bad(res, 'Invalid learner ID or year.');
  const n = db.prepare('SELECT COUNT(*) n FROM fee_receipts WHERE student_id=? AND year=? AND voided=0').get(sid, year).n;
  if (n) return bad(res, 'This learner already has receipts for that year. Void them first.', 409);
  db.prepare('DELETE FROM student_fee_profiles WHERE student_id=? AND year=?').run(sid, year);
  res.json({ ok: true });
});

// ---------- Collection sheet ----------
function slimTerm(row, t) {
  const tm = row.terms[t - 1];
  return {
    student_id: row.student_id,
    admission_no: row.admission_no,
    name: row.name,
    class_name: row.class_name,
    class_id: row.class_id,
    fee_factor: row.fee_factor,
    boarding: row.boarding,
    weekend: row.weekend,
    route_name: row.route_name,
    parent_name: row.parent_name,
    parent_phone: row.parent_phone,
    student_status: row.student_status,
    ...tm,
    payments: (tm.payments || []).map(p => ({ id: p.id, receipt_no: p.receipt_no, amount: p.amount, paid_on: p.paid_on, method: p.method })),
  };
}

router.get('/collection', admin, (req, res) => {
  const year = toYear(req.query.year), term = toTerm(req.query.term);
  if (!year || !term) return bad(res, 'Year and term are required.');
  const { rows } = computeYear(year);
  const out = rows.map(r => slimTerm(r, term));
  const sum = k => r2(out.reduce((a, r) => a + (r[k] || 0), 0));
  const items = {};
  [...ITEM_KEYS, 'transport'].forEach(k => { items[k] = r2(out.reduce((a, r) => a + (r.items?.[k] || 0), 0)); });
  res.json({
    rows: out,
    totals: {
      bf: sum('bf'),
      charges: sum('charges'),
      discount: sum('discount'),
      due: sum('due'),
      paid: sum('paid'),
      outstanding: sum('outstanding'),
      items,
    },
  });
});

// ---------- Balances (full year) ----------
router.get('/balance', admin, (req, res) => {
  const year = toYear(req.query.year);
  if (!year) return bad(res, 'Year is required.');
  const { rows } = computeYear(year);
  res.json({
    rows: rows.map(r => ({
      student_id: r.student_id,
      admission_no: r.admission_no,
      name: r.name,
      class_name: r.class_name,
      parent_name: r.parent_name,
      parent_phone: r.parent_phone,
      student_status: r.student_status,
      opening: r.opening,
      billed: r.terms.map(t => r2(t.charges - t.discount)),
      paid_by_term: r.terms.map(t => t.paid),
      total_billed: r.billed,
      total_paid: r.paid,
      balance: r.closing,
      status: r.closing < -0.005 ? 'Credit' : Math.abs(r.closing) <= 0.005 ? 'Cleared' : (r.paid <= 0 ? 'Unpaid' : 'Owing'),
    })),
  });
});

// ---------- Dashboard ----------
router.get('/dashboard', admin, (req, res) => {
  const year = toYear(req.query.year);
  if (!year) return bad(res, 'Year is required.');
  const { rows } = computeYear(year);
  const terms = TERMS.map(t => {
    const s = { term: t, bf: 0, charges: 0, due: 0, paid: 0, outstanding: 0, Cleared: 0, Partial: 0, Unpaid: 0, Overpaid: 0 };
    rows.forEach(r => {
      const x = r.terms[t - 1];
      s.bf += x.bf;
      s.charges += x.charges - x.discount;
      s.due += x.due;
      s.paid += x.paid;
      s.outstanding += x.outstanding;
      if (s[x.status] !== undefined) s[x.status]++;
    });
    ['bf', 'charges', 'due', 'paid', 'outstanding'].forEach(k => { s[k] = r2(s[k]); });
    s.rate = s.due > 0 ? s.paid / s.due : 0;
    return s;
  });
  const classes = {};
  rows.forEach(r => {
    const c = classes[r.class_name] || (classes[r.class_name] = { class_name: r.class_name, learners: 0, billed: 0, paid: 0, balance: 0, order: 0 });
    c.learners++;
    c.billed += r.billed + r.opening;
    c.paid += r.paid;
    c.balance += r.closing;
  });
  const classList = Object.values(classes).map(c => ({
    ...c,
    billed: r2(c.billed),
    paid: r2(c.paid),
    balance: r2(c.balance),
    rate: c.billed > 0 ? c.paid / c.billed : 0,
  }));
  const top = rows.filter(r => r.closing > 0).sort((a, b) => b.closing - a.closing).slice(0, 10)
    .map(r => ({ name: r.name, admission_no: r.admission_no, class_name: r.class_name, balance: r.closing, parent_phone: r.parent_phone }));
  const opening = r2(rows.reduce((a, r) => a + r.opening, 0));
  const counts = {
    learners: rows.length,
    boarders: rows.filter(r => r.boarding).length,
    sponsored: rows.filter(r => r.fee_factor < 1).length,
    transport: rows.filter(r => r.route_id).length,
    on_discount: rows.filter(r => r.discount > 0).length,
  };
  const yr = {
    opening,
    billed: r2(rows.reduce((a, r) => a + r.billed, 0)),
    paid: r2(rows.reduce((a, r) => a + r.paid, 0)),
    balance: r2(rows.reduce((a, r) => a + r.closing, 0)),
  };
  res.json({ terms, classes: classList, top, counts, year: yr });
});

// ---------- Receipts ----------
function nextReceiptNo(year) {
  const row = db.prepare(`SELECT receipt_no FROM fee_receipts WHERE year=? ORDER BY id DESC LIMIT 1`).get(year);
  let n = 0;
  if (row) n = parseInt(String(row.receipt_no).split('-').pop(), 10) || 0;
  let no;
  do {
    n++;
    no = `R${year}-${String(n).padStart(4, '0')}`;
  } while (db.prepare('SELECT 1 FROM fee_receipts WHERE receipt_no=?').get(no));
  return no;
}

function addReceipt({ student_id, year, term, amount, method, reference, paid_on, user_id }) {
  const no = nextReceiptNo(year);
  const info = db.prepare(`INSERT INTO fee_receipts (receipt_no,student_id,year,term,amount,method,reference,paid_on,recorded_by)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(no, student_id, year, term, amount, method, reference || null, paid_on || today(), user_id);
  return { id: info.lastInsertRowid, receipt_no: no };
}

router.get('/receipts', admin, (req, res) => {
  const where = ['1=1'], args = [];
  const year = toYear(req.query.year), term = toTerm(req.query.term);
  const sid = toId(req.query.student_id);
  if (year) { where.push('r.year=?'); args.push(year); }
  if (term) { where.push('r.term=?'); args.push(term); }
  if (sid) { where.push('r.student_id=?'); args.push(sid); }
  if (req.query.q) {
    where.push('(s.name LIKE ? OR s.admission_no LIKE ? OR r.receipt_no LIKE ? OR r.reference LIKE ?)');
    const q = `%${String(req.query.q).trim()}%`;
    args.push(q, q, q, q);
  }
  const receipts = db.prepare(`
    SELECT r.*, s.name AS student_name, s.admission_no, u.name AS recorded_by_name
    FROM fee_receipts r JOIN students s ON s.id=r.student_id LEFT JOIN users u ON u.id=r.recorded_by
    WHERE ${where.join(' AND ')} ORDER BY r.paid_on DESC, r.id DESC LIMIT 500`).all(...args);
  res.json({ receipts });
});

router.post('/receipts', admin, (req, res) => {
  const sid = toId(req.body.student_id);
  const { method, reference, paid_on } = req.body || {};
  const year = toYear(req.body.year), term = toTerm(req.body.term), amount = r2(req.body.amount);
  if (!sid || !year || !term) return bad(res, 'Learner, year and term are required.');
  if (!(amount > 0)) return bad(res, 'Enter an amount greater than zero.');
  if (!METHODS.includes(method || 'Cash')) return bad(res, 'Unknown payment method.');
  if (!db.prepare('SELECT 1 FROM student_fee_profiles WHERE student_id=? AND year=?').get(sid, year)) {
    return bad(res, `This learner is not set up for ${year} yet. Add them under Learner Profiles / Year Setup first.`);
  }
  const rec = addReceipt({ student_id: sid, year, term, amount, method: method || 'Cash', reference, paid_on, user_id: req.user.id });
  res.status(201).json(rec);
});

router.get('/receipts/:id', (req, res) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, 'Invalid receipt ID.');
  const r = db.prepare(`SELECT r.*, s.name AS student_name, s.admission_no, u.name AS recorded_by_name, c.name AS class_name
    FROM fee_receipts r JOIN students s ON s.id=r.student_id LEFT JOIN users u ON u.id=r.recorded_by
    LEFT JOIN student_fee_profiles p ON p.student_id=r.student_id AND p.year=r.year LEFT JOIN classes c ON c.id=p.class_id
    WHERE r.id=?`).get(id);
  if (!r) return bad(res, 'Receipt not found.', 404);
  if (!canAccessStudent(req.user, r.student_id)) return bad(res, "You don't have permission to view this receipt.", 403);
  const row = getYearRow(r.year, r.student_id);
  res.json({
    receipt: r,
    balance_after_term: row && row.terms?.[r.term - 1] ? row.terms[r.term - 1].outstanding : null,
    settings: getSettings(),
  });
});

router.post('/receipts/:id/void', admin, (req, res) => {
  const id = toId(req.params.id);
  if (!id) return bad(res, 'Invalid receipt ID.');
  const reason = String((req.body || {}).reason || '').trim();
  if (!reason) return bad(res, 'Give a reason for voiding this receipt.');
  const info = db.prepare(`UPDATE fee_receipts SET voided=1, void_reason=?, voided_by=?, voided_at=datetime('now') WHERE id=? AND voided=0`)
    .run(reason, req.user.id, id);
  if (!info.changes) return bad(res, 'Receipt not found or already voided.', 404);
  res.json({ ok: true });
});

// ---------- Statement (admin, parent, student) ----------
router.get('/statement/:studentId', (req, res) => {
  const sid = toId(req.params.studentId);
  if (!sid) return bad(res, 'Invalid learner ID.');
  if (!canAccessStudent(req.user, sid)) return bad(res, "You don't have permission to view these fees.", 403);
  const years = db.prepare('SELECT year FROM student_fee_profiles WHERE student_id=? ORDER BY year').all(sid).map(r => r.year);
  const student = db.prepare(`SELECT s.name, s.admission_no, s.parent_name, s.parent_phone, c.name AS class_name
    FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?`).get(sid);
  const year = toYear(req.query.year) || years[years.length - 1];
  if (!year || !years.includes(year)) return res.json({ years, student, year: year || null, statement: null, settings: getSettings() });
  const row = getYearRow(year, sid);
  const dues = db.prepare('SELECT * FROM fee_terms WHERE year=?').all(year);
  const receipts = db.prepare(`SELECT id, receipt_no, term, amount, method, reference, paid_on, voided FROM fee_receipts
    WHERE student_id=? AND year=? ORDER BY paid_on, id`).all(sid, year);
  res.json({
    years,
    student,
    year,
    settings: getSettings(),
    receipts,
    statement: row ? {
      class_name: row.class_name,
      route_name: row.route_name,
      boarding: row.boarding,
      fee_factor: row.fee_factor,
      opening: row.opening,
      closing: row.closing,
      terms: row.terms.map(t => ({ ...t, payments: undefined, due_by: (dues.find(d => d.term === t.term) || {}).due_by || null })),
    } : null,
  });
});

// ---------- Imports (CSV rows parsed in the browser) ----------
router.post('/import/students', admin, (req, res) => {
  const year = toYear(req.body.year), rows = req.body.rows || [];
  if (!year || !Array.isArray(rows) || !rows.length) return bad(res, 'Choose a year and upload a file with at least one row.');
  const classByName = new Map(db.prepare('SELECT id, name FROM classes').all().map(c => [c.name.toLowerCase(), c.id]));
  const result = { created: 0, updated: 0, errors: [] };
  const getRoute = db.prepare('SELECT id FROM transport_routes WHERE lower(name)=lower(?)');
  const addRoute = db.prepare('INSERT INTO transport_routes (name) VALUES (?)');
  db.transaction(() => rows.forEach((r, i) => {
    const line = i + 2;
    const adm = String(r.admission_no || '').trim(), name = String(r.name || '').trim();
    if (!adm) return result.errors.push(`Row ${line}: missing admission_no`);
    const cid = classByName.get(String(r.class || '').trim().toLowerCase());
    let st = db.prepare('SELECT id FROM students WHERE admission_no=?').get(adm);
    if (!st) {
      if (!name) return result.errors.push(`Row ${line}: ${adm} is new but has no name`);
      if (!cid) return result.errors.push(`Row ${line}: unknown class "${r.class}"`);
      const info = db.prepare('INSERT INTO students (name, admission_no, class_id, parent_name, parent_phone) VALUES (?,?,?,?,?)')
        .run(name, adm, cid, r.parent_name || null, r.parent_phone || null);
      st = { id: info.lastInsertRowid };
      result.created++;
    } else {
      db.prepare(`UPDATE students SET name=COALESCE(NULLIF(?,''),name), parent_name=COALESCE(NULLIF(?,''),parent_name), parent_phone=COALESCE(NULLIF(?,''),parent_phone) WHERE id=?`)
        .run(name, r.parent_name || '', r.parent_phone || '', st.id);
      result.updated++;
    }
    if (!cid) return result.errors.push(`Row ${line}: unknown class "${r.class}" (learner saved, year profile skipped)`);
    let rid = null;
    const rn = String(r.route || '').trim();
    if (rn && rn.toLowerCase() !== 'none') {
      const ex = getRoute.get(rn);
      rid = ex ? ex.id : addRoute.run(rn).lastInsertRowid;
    }
    const ob = r.opening_balance === '' || r.opening_balance == null ? null : num(r.opening_balance);
    db.prepare(`INSERT INTO student_fee_profiles (student_id,year,class_id,fee_factor,boarding,weekend,route_id,discount,opening_balance)
      VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(student_id,year) DO UPDATE SET class_id=excluded.class_id, fee_factor=excluded.fee_factor,
      boarding=excluded.boarding, weekend=excluded.weekend, route_id=excluded.route_id, discount=excluded.discount, opening_balance=excluded.opening_balance`)
      .run(
        st.id,
        year,
        cid,
        r.fee_factor === '' || r.fee_factor == null ? 1 : Math.max(0, num(r.fee_factor, 1)),
        flag(r.boarding),
        flag(r.weekend),
        rid,
        Math.max(0, num(r.discount)),
        ob
      );
  }))();
  res.json({ ok: true, ...result });
});

router.post('/import/payments', admin, (req, res) => {
  const year = toYear(req.body.year), term = toTerm(req.body.term), rows = req.body.rows || [];
  if (!year || !term || !Array.isArray(rows) || !rows.length) return bad(res, 'Choose a year, a term and upload a file with at least one row.');
  const ref = `IMPORT-${year}-T${term}`;
  const result = { receipts: 0, total: 0, skipped: [], errors: [] };
  db.transaction(() => rows.forEach((r, i) => {
    const line = i + 2, adm = String(r.admission_no || '').trim();
    const st = db.prepare('SELECT id FROM students WHERE admission_no=?').get(adm);
    if (!st) return result.errors.push(`Row ${line}: no learner with admission_no "${adm}"`);
    if (!db.prepare('SELECT 1 FROM student_fee_profiles WHERE student_id=? AND year=?').get(st.id, year))
      return result.errors.push(`Row ${line}: ${adm} is not set up for ${year}`);
    if (db.prepare('SELECT 1 FROM fee_receipts WHERE student_id=? AND year=? AND term=? AND reference=?').get(st.id, year, term, ref))
      return result.skipped.push(adm);
    const amounts = (Array.isArray(r.payments) ? r.payments : []).map(a => r2(a)).filter(a => a > 0);
    amounts.forEach(a => {
      addReceipt({ student_id: st.id, year, term, amount: a, method: 'Imported', reference: ref, paid_on: r.paid_on || `${year}-01-01`, user_id: req.user.id });
      result.receipts++;
      result.total += a;
    });
  }))();
  result.total = r2(result.total);
  res.json({ ok: true, ...result });
});

module.exports = router;
