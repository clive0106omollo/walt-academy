const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { canAccessStudent, visibleStudentIds } = require('../middleware/scope');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const ids = visibleStudentIds(req.user);
  if (!ids.length) return res.json({ students: [] });
  const placeholders = ids.map(() => '?').join(',');
  const students = db.prepare(`
    SELECT s.*, c.name AS class_name
    FROM students s LEFT JOIN classes c ON c.id = s.class_id
    WHERE s.id IN (${placeholders})
    ORDER BY COALESCE(c.sort_order, c.id), s.name
  `).all(...ids);
  res.json({ students });
});

router.get('/:id', (req, res) => {
  if (!canAccessStudent(req.user, req.params.id)) {
    return res.status(403).json({ error: "You don't have permission to view this student." });
  }
  const student = db.prepare(`
    SELECT s.*, c.name AS class_name FROM students s
    LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?
  `).get(req.params.id);
  res.json({ student });
});

// Admin: enrol a new student, optionally linking a parent account and/or a student login
router.post('/', requireRole('admin'), (req, res) => {
  const { name, admission_no, class_id, parent_user_id, user_id, parent_name, parent_phone } = req.body || {};
  if (!name || !admission_no) return res.status(400).json({ error: 'Name and admission number are required.' });
  try {
    const info = db.prepare(`
      INSERT INTO students (name, admission_no, class_id, parent_user_id, user_id, parent_name, parent_phone)
      VALUES (?,?,?,?,?,?,?)
    `).run(name, admission_no, class_id || null, parent_user_id || null, user_id || null, parent_name || null, parent_phone || null);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e) {
    res.status(409).json({ error: 'That admission number is already in use.' });
  }
});

router.put('/:id', requireRole('admin'), (req, res) => {
  const { name, class_id, parent_user_id, user_id } = req.body || {};
  const info = db.prepare(`
    UPDATE students SET name = COALESCE(?, name), class_id = COALESCE(?, class_id),
      parent_user_id = ?, user_id = ? WHERE id = ?
  `).run(name, class_id, parent_user_id || null, user_id || null, req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Student not found.' });
  res.json({ ok: true });
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM students WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
