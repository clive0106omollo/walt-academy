const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Admin: list all accounts
router.get('/', requireRole('admin'), (req, res) => {
  const users = db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY role, name').all();
  res.json({ users });
});

// Admin: create a teacher / parent / student / admin login
router.post('/', requireRole('admin'), (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password || !role) {
    return res.status(400).json({ error: 'Name, email, password and role are all required.' });
  }
  if (!['admin', 'teacher', 'parent', 'student'].includes(role)) {
    return res.status(400).json({ error: 'Role must be admin, teacher, parent or student.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase().trim());
  if (existing) return res.status(409).json({ error: 'An account with that email already exists.' });

  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase().trim(), hash, role);
  res.status(201).json({ id: info.lastInsertRowid, name, email, role });
});

// Admin: assign a teacher to a class
router.post('/:id/classes/:classId', requireRole('admin'), (req, res) => {
  const teacher = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'teacher'").get(req.params.id);
  if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });
  db.prepare('INSERT OR IGNORE INTO teacher_classes (teacher_id, class_id) VALUES (?,?)')
    .run(req.params.id, req.params.classId);
  res.json({ ok: true });
});

// Admin: reset any user's password
router.put('/:id/password', requireRole('admin'), (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'New password is required.' });
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, req.params.id);
  if (!info.changes) return res.status(404).json({ error: 'Account not found.' });
  res.json({ ok: true });
});

// Any logged-in user: change their own password
router.put('/me/password', (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(currentPassword || '', user.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, req.user.id);
  res.json({ ok: true });
});

router.delete('/:id', requireRole('admin'), (req, res) => {
  if (Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: "You can't delete your own account." });
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
