const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const audienceForRole = {
  admin: ['all', 'teachers', 'parents', 'students'],
  teacher: ['all', 'teachers'],
  parent: ['all', 'parents'],
  student: ['all', 'students'],
};

router.get('/', (req, res) => {
  const allowed = audienceForRole[req.user.role] || ['all'];
  const placeholders = allowed.map(() => '?').join(',');
  const notices = db.prepare(`
    SELECT * FROM notices WHERE audience IN (${placeholders}) ORDER BY created_at DESC
  `).all(...allowed);
  res.json({ notices });
});

// Admin can post to anyone; teachers can post to parents/students only
router.post('/', requireRole('admin', 'teacher'), (req, res) => {
  const { title, body, audience } = req.body || {};
  if (!title || !body || !audience) {
    return res.status(400).json({ error: 'Title, body and audience are required.' });
  }
  if (req.user.role === 'teacher' && !['parents', 'students'].includes(audience)) {
    return res.status(403).json({ error: 'Teachers can only post notices to parents or students.' });
  }
  const info = db.prepare(`
    INSERT INTO notices (title, body, audience, created_by) VALUES (?,?,?,?)
  `).run(title, body, audience, req.user.id);
  res.status(201).json({ id: info.lastInsertRowid });
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
