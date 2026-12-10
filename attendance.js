const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent } = require('../middleware/scope');

const router = express.Router();
router.use(requireAuth);

router.get('/student/:studentId', (req, res) => {
  if (!canAccessStudent(req.user, req.params.studentId)) {
    return res.status(403).json({ error: "You don't have permission to view this attendance." });
  }
  const records = db.prepare('SELECT * FROM attendance WHERE student_id = ? ORDER BY date DESC')
    .all(req.params.studentId);
  res.json({ records });
});

// Teacher/admin: mark attendance for one student on a date (upsert)
router.post('/', requireRole('teacher', 'admin'), (req, res) => {
  const { student_id, date, status } = req.body || {};
  if (!student_id || !date || !status) {
    return res.status(400).json({ error: 'Student, date and status are required.' });
  }
  if (!canAccessStudent(req.user, student_id)) {
    return res.status(403).json({ error: 'This student is not in your assigned class.' });
  }
  db.prepare(`
    INSERT INTO attendance (student_id, date, status, recorded_by) VALUES (?,?,?,?)
    ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status, recorded_by = excluded.recorded_by
  `).run(student_id, date, status, req.user.id);
  res.status(201).json({ ok: true });
});

module.exports = router;
