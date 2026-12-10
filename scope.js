const db = require('../db');

// Returns true if req.user is allowed to view/manage this student's records.
function canAccessStudent(user, studentId) {
  const student = db.prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'parent') return student.parent_user_id === user.id;
  if (user.role === 'student') return student.user_id === user.id;
  if (user.role === 'teacher') {
    const row = db.prepare(
      'SELECT 1 FROM teacher_classes WHERE teacher_id = ? AND class_id = ?'
    ).get(user.id, student.class_id);
    return !!row;
  }
  return false;
}

// Student ids this user is allowed to see at all (used for list endpoints).
function visibleStudentIds(user) {
  if (user.role === 'admin') {
    return db.prepare('SELECT id FROM students').all().map(r => r.id);
  }
  if (user.role === 'parent') {
    return db.prepare('SELECT id FROM students WHERE parent_user_id = ?').all(user.id).map(r => r.id);
  }
  if (user.role === 'student') {
    return db.prepare('SELECT id FROM students WHERE user_id = ?').all(user.id).map(r => r.id);
  }
  if (user.role === 'teacher') {
    return db.prepare(`
      SELECT s.id FROM students s
      JOIN teacher_classes tc ON tc.class_id = s.class_id
      WHERE tc.teacher_id = ?
    `).all(user.id).map(r => r.id);
  }
  return [];
}

module.exports = { canAccessStudent, visibleStudentIds };
