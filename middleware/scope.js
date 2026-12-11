function canAccessStudent(user, studentId) {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'teacher') return true;
  if (user.role === 'student') return Number(user.id) === Number(studentId);
  return false;
}

module.exports = { canAccessStudent };
