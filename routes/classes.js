const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  res.json({ classes: db.prepare('SELECT * FROM classes ORDER BY COALESCE(sort_order, id)').all() });
});

router.post('/', requireRole('admin'), (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Class name is required.' });
  const info = db.prepare('INSERT OR IGNORE INTO classes (name) VALUES (?)').run(name);
  res.status(201).json({ id: info.lastInsertRowid || null });
});

module.exports = router;
