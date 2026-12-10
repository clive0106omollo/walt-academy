const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent } = require('../middleware/scope');

const router = express.Router();
router.use(requireAuth);

function summarize(invoice) {
  const paid = db.prepare('SELECT COALESCE(SUM(amount),0) AS total FROM fee_payments WHERE invoice_id = ?')
    .get(invoice.id).total;
  return { ...invoice, amount_paid: paid, balance: invoice.amount_due - paid };
}

// Fee invoices + payment status for one student
router.get('/student/:studentId', (req, res) => {
  if (!canAccessStudent(req.user, req.params.studentId)) {
    return res.status(403).json({ error: "You don't have permission to view these fees." });
  }
  const invoices = db.prepare('SELECT * FROM fee_invoices WHERE student_id = ? ORDER BY due_date')
    .all(req.params.studentId).map(summarize);
  res.json({ invoices });
});

// Admin: create an invoice for a student
router.post('/', requireRole('admin'), (req, res) => {
  const { student_id, term, amount_due, due_date } = req.body || {};
  if (!student_id || !term || !amount_due) {
    return res.status(400).json({ error: 'Student, term and amount due are required.' });
  }
  const info = db.prepare(`
    INSERT INTO fee_invoices (student_id, term, amount_due, due_date) VALUES (?,?,?,?)
  `).run(student_id, term, amount_due, due_date || null);
  res.status(201).json({ id: info.lastInsertRowid });
});

// Admin: record a payment against an invoice
router.post('/:invoiceId/payments', requireRole('admin'), (req, res) => {
  const { amount, method } = req.body || {};
  if (!amount) return res.status(400).json({ error: 'Payment amount is required.' });
  const invoice = db.prepare('SELECT * FROM fee_invoices WHERE id = ?').get(req.params.invoiceId);
  if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
  db.prepare('INSERT INTO fee_payments (invoice_id, amount, method, recorded_by) VALUES (?,?,?,?)')
    .run(req.params.invoiceId, amount, method || 'cash', req.user.id);
  res.status(201).json(summarize(invoice));
});

module.exports = router;
