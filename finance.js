// Fee calculation engine. Mirrors the 2027 Excel workbook exactly:
//   item fee      = class fee for that term x fee_factor   (weekend tuition / accommodation only if flagged)
//   transport     = route fee for that term (not multiplied by fee_factor)
//   term due      = balance b/f + items + transport - discount
//   outstanding   = due - receipts (not voided)
//   next term b/f = this term's outstanding; Term 1 b/f = opening balance, or last year's closing if not set.
const db = require('../db');

const ITEM_KEYS = ['tuition', 'feeding', 'maintenance', 'education', 'exam', 'assessment_books', 'weekend_tuition', 'accommodation'];
const TERMS = [1, 2, 3];
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

function statusOf(due, paid, outstanding) {
  if (outstanding < -0.005) return 'Overpaid';
  if (Math.abs(outstanding) <= 0.005) return 'Cleared';
  return paid <= 0.005 ? 'Unpaid' : 'Partial';
}

function computeYear(year, depth = 0) {
  const profiles = db.prepare(`
    SELECT p.*, s.name, s.admission_no, s.parent_name, s.parent_phone, s.status,
           c.name AS class_name, COALESCE(c.sort_order, 9999) AS class_order, r.name AS route_name
    FROM student_fee_profiles p
    JOIN students s ON s.id = p.student_id
    LEFT JOIN classes c ON c.id = p.class_id
    LEFT JOIN transport_routes r ON r.id = p.route_id
    WHERE p.year = ?
    ORDER BY class_order, s.name
  `).all(year);

  const byStudent = new Map();
  if (!profiles.length) return { year, rows: [], byStudent };

  const structure = new Map();
  db.prepare('SELECT * FROM fee_structure WHERE year = ?').all(year)
    .forEach(r => structure.set(`${r.term}:${r.class_id}`, r));
  const routeFees = new Map();
  db.prepare('SELECT * FROM route_fees WHERE year = ?').all(year)
    .forEach(r => routeFees.set(`${r.route_id}:${r.term}`, r.amount));

  const paid = new Map();
  db.prepare('SELECT id, receipt_no, student_id, term, amount, paid_on, method FROM fee_receipts WHERE year = ? AND voided = 0 ORDER BY paid_on, id')
    .all(year).forEach(r => {
      const k = `${r.student_id}:${r.term}`;
      if (!paid.has(k)) paid.set(k, { total: 0, list: [] });
      const e = paid.get(k); e.total += r.amount; e.list.push(r);
    });

  let prev = null;
  if (depth < 8 && profiles.some(p => p.opening_balance == null)) prev = computeYear(year - 1, depth + 1);

  const rows = profiles.map(p => {
    let bf = p.opening_balance;
    if (bf == null) bf = prev && prev.byStudent.has(p.student_id) ? prev.byStudent.get(p.student_id).closing : 0;
    bf = r2(bf);
    const opening = bf;
    const f = p.fee_factor == null ? 1 : p.fee_factor;
    const terms = TERMS.map(t => {
      const st = structure.get(`${t}:${p.class_id}`) || {};
      const items = {
        tuition: r2((st.tuition || 0) * f),
        feeding: r2((st.feeding || 0) * f),
        maintenance: r2((st.maintenance || 0) * f),
        education: r2((st.education || 0) * f),
        exam: r2((st.exam || 0) * f),
        assessment_books: r2((st.assessment_books || 0) * f),
        weekend_tuition: p.weekend ? r2((st.weekend_tuition || 0) * f) : 0,
        accommodation: p.boarding ? r2((st.accommodation || 0) * f) : 0,
        transport: p.route_id ? r2(routeFees.get(`${p.route_id}:${t}`) || 0) : 0,
      };
      const charges = r2(Object.values(items).reduce((a, b) => a + b, 0));
      const discount = r2(p.discount || 0);
      const due = r2(bf + charges - discount);
      const pd = paid.get(`${p.student_id}:${t}`) || { total: 0, list: [] };
      const outstanding = r2(due - pd.total);
      const out = {
        term: t, bf, items, charges, discount, due, paid: r2(pd.total), outstanding,
        status: statusOf(due, pd.total, outstanding),
        pct: due > 0 ? Math.min(1, pd.total / due) : null,
        payments: pd.list,
      };
      bf = outstanding;
      return out;
    });
    const row = {
      student_id: p.student_id, admission_no: p.admission_no, name: p.name, class_id: p.class_id,
      class_name: p.class_name || '—', fee_factor: f, boarding: !!p.boarding, weekend: !!p.weekend,
      route_id: p.route_id, route_name: p.route_name || 'None', discount: p.discount || 0,
      opening_balance: p.opening_balance, opening, parent_name: p.parent_name, parent_phone: p.parent_phone,
      student_status: p.status || 'Active', terms,
      billed: r2(terms.reduce((a, t) => a + t.charges - t.discount, 0)),
      paid: r2(terms.reduce((a, t) => a + t.paid, 0)),
      closing: terms[2].outstanding,
    };
    byStudent.set(p.student_id, row);
    return row;
  });
  return { year, rows, byStudent };
}

module.exports = { computeYear, ITEM_KEYS, TERMS, r2, statusOf };
