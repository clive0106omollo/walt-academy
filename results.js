const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent } = require('../middleware/scope');

const router = express.Router();
router.use(requireAuth);

router.get('/student/:studentId', (req, res) => {
  if (!canAccessStudent(req.user, req.params.studentId)) {
    return res.status(403).json({ error: "You don't have permission to view these results." });
  }
  const results = db.prepare('SELECT * FROM results WHERE student_id = ? ORDER BY created_at DESC')
    .all(req.params.studentId);
  res.json({ results });
});

// Teacher/admin: record a result for a student
router.post('/', requireRole('teacher', 'admin'), (req, res) => {
  const { student_id, term, subject, score, grade, remarks } = req.body || {};
  if (!student_id || !term || !subject) {
    return res.status(400).json({ error: 'Student, term and subject are required.' });
  }
  if (!canAccessStudent(req.user, student_id)) {
    return res.status(403).json({ error: 'This student is not in your assigned class.' });
  }
  const info = db.prepare(`
    INSERT INTO results (student_id, term, subject, score, grade, remarks, recorded_by)
    VALUES (?,?,?,?,?,?,?)
  `).run(student_id, term, subject, score ?? null, grade || null, remarks || null, req.user.id);
  res.status(201).json({ id: info.lastInsertRowid });
});

module.exports = router;
