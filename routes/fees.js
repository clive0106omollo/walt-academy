const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent } = require('../middleware/scope');

const router = express.Router();
router.use(requireAuth);

const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const toId = v => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function summarize(invoice) {
  const payments = db
    .prepare('SELECT id, amount, method, recorded_by, paid_at FROM fee_payments WHERE invoice_id = ? ORDER BY id DESC')
    .all(invoice.id);

  const paid = r2(payments.reduce((sum, p) => sum + Number(p.amount || 0), 0));
  const due = r2(invoice.amount_due || 0);

  return {
    ...invoice,
    amount_due: due,
    amount_paid: paid,
    balance: r2(due - paid),
    payments,
  };
}

// List fee invoices visible to the current user (optional ?studentId= filter)
router.get('/', (req, res) => {
  const { studentId } = req.query || {};

  if (studentId !== undefined && studentId !== '') {
    const sid = toId(studentId);
    if (!sid) {
      return res.status(400).json({ error: 'Invalid student ID.' });
    }
    if (!canAccessStudent(req.user, sid)) {
      return res.status(403).json({ error: "You don't have permission to view these fees." });
    }
    const invoices = db
      .prepare('SELECT * FROM fee_invoices WHERE student_id = ? ORDER BY due_date IS NULL, due_date, id DESC')
      .all(sid)
      .map(summarize);
    return res.json({ invoices });
  }

  if (req.user.role === 'admin') {
    const invoices = db
      .prepare('SELECT * FROM fee_invoices ORDER BY id DESC')
      .all()
      .map(summarize);
    return res.json({ invoices });
  }

  // For non-admins, return invoices only for students they are allowed to access
  const allStudents = db.prepare('SELECT id FROM students').all();
  const allowedIds = allStudents
    .map(s => s.id)
    .filter(id => canAccessStudent(req.user, id));

  if (!allowedIds.length) {
    return res.json({ invoices: [] });
  }

  const placeholders = allowedIds.map(() => '?').join(',');
  const invoices = db
    .prepare(`SELECT * FROM fee_invoices WHERE student_id IN (${placeholders}) ORDER BY id DESC`)
    .all(...allowedIds)
    .map(summarize);

  return res.json({ invoices });
});

// Fee invoices + payment status for one student
router.get('/student/:studentId', (req, res) => {
  const sid = toId(req.params.studentId);
  if (!sid) {
    return res.status(400).json({ error: 'Invalid student ID.' });
  }
  if (!canAccessStudent(req.user, sid)) {
    return res.status(403).json({ error: "You don't have permission to view these fees." });
  }
  const invoices = db
    .prepare('SELECT * FROM fee_invoices WHERE student_id = ? ORDER BY due_date IS NULL, due_date, id DESC')
    .all(sid)
    .map(summarize);
  res.json({ invoices });
});

// Admin: create an invoice for a student
router.post('/', requireRole('admin'), (req, res) => {
  const { student_id, term, amount_due, due_date } = req.body || {};
  const sid = toId(student_id);
  const dueNum = r2(amount_due);

  if (!sid || !term || !String(term).trim() || !Number.isFinite(dueNum) || dueNum <= 0) {
    return res.status(400).json({ error: 'Valid student, term, and positive amount due are required.' });
  }

  const student = db.prepare('SELECT id FROM students WHERE id = ?').get(sid);
  if (!student) {
    return res.status(404).json({ error: 'Student not found.' });
  }

  const info = db
    .prepare('INSERT INTO fee_invoices (student_id, term, amount_due, due_date) VALUES (?,?,?,?)')
    .run(sid, String(term).trim(), dueNum, due_date || null);

  const created = db.prepare('SELECT * FROM fee_invoices WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ id: info.lastInsertRowid, invoice: summarize(created) });
});

// Admin: record a payment against an invoice
router.post('/:invoiceId/payments', requireRole('admin'), (req, res) => {
  const invoiceId = toId(req.params.invoiceId);
  if (!invoiceId) {
    return res.status(400).json({ error: 'Invalid invoice ID.' });
  }

  const { amount, method } = req.body || {};
  const payNum = r2(amount);

  if (!Number.isFinite(payNum) || payNum <= 0) {
    return res.status(400).json({ error: 'Valid positive payment amount is required.' });
  }

  const invoice = db.prepare('SELECT * FROM fee_invoices WHERE id = ?').get(invoiceId);
  if (!invoice) {
    return res.status(404).json({ error: 'Invoice not found.' });
  }

  db.prepare('INSERT INTO fee_payments (invoice_id, amount, method, recorded_by) VALUES (?,?,?,?)')
    .run(invoiceId, payNum, method || 'cash', req.user.id);

  const updatedInvoice = db.prepare('SELECT * FROM fee_invoices WHERE id = ?').get(invoiceId);
  res.status(201).json(summarize(updatedInvoice));
});

module.exports = router;
