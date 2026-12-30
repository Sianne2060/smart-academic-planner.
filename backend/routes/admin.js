const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const pool = require('../config/db');
const transporter = require('../config/mailer');
const { requireAuth, requireAdmin } = require('../middleware/auth');

router.use(requireAuth, requireAdmin);

function generateTempPassword() {
  return crypto.randomBytes(6).toString('hex');
}

function removePhotoFile(photoUrl) {
  if (!photoUrl) return;
  fs.unlink(path.join(__dirname, '..', 'uploads', path.basename(photoUrl)), () => {});
}

/* Deletes lecturers and everything they posted, all or nothing */
async function removeLecturers(ids) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const found = await client.query(
      `SELECT id, photo_url FROM users WHERE id = ANY($1::int[]) AND role = 'lecturer'`,
      [ids]
    );
    const validIds = found.rows.map((r) => r.id);

    if (validIds.length > 0) {
      await client.query(
        `DELETE FROM task_completions
         WHERE task_id IN (SELECT id FROM tasks WHERE created_by = ANY($1::int[]))`,
        [validIds]
      );
      await client.query(
        `DELETE FROM notifications
         WHERE user_id = ANY($1::int[])
            OR task_id IN (SELECT id FROM tasks WHERE created_by = ANY($1::int[]))`,
        [validIds]
      );
      await client.query('DELETE FROM tasks WHERE created_by = ANY($1::int[])', [validIds]);
      await client.query('DELETE FROM users WHERE id = ANY($1::int[])', [validIds]);
    }

    await client.query('COMMIT');
    return found.rows;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/* ---------- Students: approval ---------- */

router.get('/pending-students', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, phone_number, student_id, class_group, created_at
       FROM users
       WHERE role = 'student' AND approval_status = 'pending'
       ORDER BY created_at ASC`
    );
    res.json({ students: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load pending students' });
  }
});

router.post('/students/:id/approve', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE users SET approval_status = 'approved'
       WHERE id = $1 AND role = 'student' AND approval_status = 'pending'
       RETURNING name, email`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Pending student not found' });
    }

    const student = result.rows[0];

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: student.email,
        subject: 'Your Smart Academic Planner Account Has Been Approved',
        text: `Hello ${student.name.split(' ')[0]},\n\nYour student account has been approved. You can now log in using the temporary password we emailed you when you registered.`,
      });
    } catch (mailErr) {
      console.error('Approval email failed:', mailErr);
    }

    res.json({ message: 'Student approved' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not approve student' });
  }
});

router.post('/students/:id/reject', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE users SET approval_status = 'rejected'
       WHERE id = $1 AND role = 'student' AND approval_status = 'pending'
       RETURNING id`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Pending student not found' });
    }

    res.json({ message: 'Student rejected' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not reject student' });
  }
});

/* ---------- Lecturers: created by the admin ---------- */

router.get('/lecturers', async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const like = `%${search}%`;
    const wantsPage = req.query.page !== undefined;
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 10, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const total = await pool.query(
      `SELECT COUNT(*)::int AS count FROM users
       WHERE role = 'lecturer' AND (name ILIKE $1 OR email ILIKE $1)`,
      [like]
    );

    const paging = wantsPage ? 'LIMIT $2 OFFSET $3' : '';
    const params = wantsPage ? [like, pageSize, (page - 1) * pageSize] : [like];

    const result = await pool.query(
      `SELECT u.id, u.name, u.email, u.phone_number, u.created_at,
              (SELECT COUNT(*)::int FROM tasks t WHERE t.created_by = u.id) AS tasks_posted,
              (SELECT COUNT(*)::int FROM class_units cu WHERE cu.lecturer_id = u.id) AS units_taught
       FROM users u
       WHERE u.role = 'lecturer' AND (u.name ILIKE $1 OR u.email ILIKE $1)
       ORDER BY u.name
       ${paging}`,
      params
    );

    res.json({
      lecturers: result.rows,
      total: total.rows[0].count,
      page,
      pageSize,
      totalPages: Math.max(Math.ceil(total.rows[0].count / pageSize), 1),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load lecturers' });
  }
});

router.post('/lecturers', async (req, res) => {
  const { firstName, lastName, email, phoneNumber } = req.body;

  if (!firstName || !lastName || !email || !phoneNumber) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  try {
    const tempPassword = generateTempPassword();
    const hashedPassword = await bcrypt.hash(tempPassword, 10);

    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, phone_number, must_change_password, approval_status)
       VALUES ($1, $2, $3, 'lecturer', $4, TRUE, 'approved')
       RETURNING id, name, email`,
      [`${firstName.trim()} ${lastName.trim()}`, email.trim(), hashedPassword, phoneNumber.trim()]
    );

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email.trim(),
      subject: 'Your Smart Academic Planner Lecturer Account',
      text: `Hello ${firstName.trim()},\n\nA lecturer account has been created for you.\n\nTemporary password: ${tempPassword}\n\nPlease log in and change this password immediately.`,
    });

    res.status(201).json({
      lecturer: result.rows[0],
      message: 'Lecturer account created and the temporary password was emailed.',
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not create the lecturer account' });
  }
});

router.delete('/lecturers/:id', async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Invalid lecturer' });
  }

  try {
    const removed = await removeLecturers([id]);

    if (removed.length === 0) {
      return res.status(404).json({ error: 'Lecturer not found' });
    }

    removed.forEach((r) => removePhotoFile(r.photo_url));
    res.json({ message: 'Lecturer deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete the lecturer' });
  }
});

router.post('/lecturers/delete', async (req, res) => {
  const { ids } = req.body;

  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(Number.isInteger)) {
    return res.status(400).json({ error: 'Choose at least one lecturer' });
  }

  if (ids.length > 100) {
    return res.status(400).json({ error: 'Please delete 100 lecturers or fewer at a time' });
  }

  try {
    const removed = await removeLecturers(ids);

    removed.forEach((r) => removePhotoFile(r.photo_url));
    res.json({
      deleted: removed.length,
      message: `${removed.length} lecturer(s) deleted`,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete the lecturers' });
  }
});

/* ---------- Student roster ---------- */

router.get('/roster', async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const like = `%${search}%`;
    const classFilter = (req.query.class || '').trim();
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 10, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const filters = `(r.student_id ILIKE $1 OR r.full_name ILIKE $1 OR r.class_group ILIKE $1)
                     AND ($2::text = '' OR r.class_group = $2::text)`;

    const total = await pool.query(
      `SELECT COUNT(*)::int AS count FROM student_roster r WHERE ${filters}`,
      [like, classFilter]
    );

    const result = await pool.query(
      `SELECT r.id, r.student_id, r.full_name, r.class_group,
              (u.id IS NOT NULL) AS registered
       FROM student_roster r
       LEFT JOIN users u ON u.student_id = r.student_id
       WHERE ${filters}
       ORDER BY r.class_group, r.full_name
       LIMIT $3 OFFSET $4`,
      [like, classFilter, pageSize, (page - 1) * pageSize]
    );

    res.json({
      students: result.rows,
      total: total.rows[0].count,
      page,
      pageSize,
      totalPages: Math.max(Math.ceil(total.rows[0].count / pageSize), 1),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load the roster' });
  }
});
router.post('/roster', async (req, res) => {
  const { studentId, fullName, classGroup } = req.body;

  if (!studentId || !fullName || !classGroup) {
    return res.status(400).json({ error: 'Student ID, name and class are required' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO student_roster (student_id, full_name, class_group)
       VALUES ($1, $2, $3)
       RETURNING id, student_id, full_name, class_group`,
      [studentId.trim().toUpperCase(), fullName.trim(), classGroup.trim()]
    );
    res.status(201).json({ student: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That student ID is already on the roster' });
    }
    if (err.code === '23503') {
      return res
        .status(400)
        .json({ error: 'That class does not exist. Create it under Classes first.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not add the student' });
  }
});

router.post('/roster/import', async (req, res) => {
  const { students } = req.body;

  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ error: 'No students to import' });
  }

  if (students.length > 500) {
    return res.status(400).json({ error: 'Please import 500 students or fewer at a time' });
  }

  let added = 0;
  let skipped = 0;
  const unknownClassNames = new Set();

  try {
    const classRows = await pool.query('SELECT name FROM classes');
    const validClasses = new Set(classRows.rows.map((c) => c.name));

    for (const s of students) {
      if (!s.studentId || !s.fullName || !s.classGroup) {
        skipped++;
        continue;
      }

      const classGroup = s.classGroup.trim();

      if (!validClasses.has(classGroup)) {
        unknownClassNames.add(classGroup);
        skipped++;
        continue;
      }

      const result = await pool.query(
        `INSERT INTO student_roster (student_id, full_name, class_group)
         VALUES ($1, $2, $3)
         ON CONFLICT (student_id) DO NOTHING`,
        [s.studentId.trim().toUpperCase(), s.fullName.trim(), classGroup]
      );

      if (result.rowCount === 1) added++;
      else skipped++;
    }

    res.json({ added, skipped, unknownClasses: [...unknownClassNames] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Import failed' });
  }
});

router.delete('/roster/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM student_roster WHERE id = $1 RETURNING id',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Student not found on the roster' });
    }

    res.json({ message: 'Removed from the roster' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not remove the student' });
  }
});

/* ---------- Classes ---------- */

router.get('/classes', async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const like = `%${search}%`;
    const wantsPage = req.query.page !== undefined;
    const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 10, 1), 100);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

    const total = await pool.query(
      `SELECT COUNT(*)::int AS count FROM classes
       WHERE name ILIKE $1 OR COALESCE(programme, '') ILIKE $1`,
      [like]
    );

    const paging = wantsPage ? 'LIMIT $2 OFFSET $3' : '';
    const params = wantsPage ? [like, pageSize, (page - 1) * pageSize] : [like];

    const result = await pool.query(
      `SELECT c.id, c.name, c.programme,
              (SELECT COUNT(*)::int FROM users u
                 WHERE u.class_group = c.name AND u.role = 'student'
                   AND u.approval_status = 'approved') AS students,
              (SELECT COUNT(*)::int FROM class_units cu
                 WHERE cu.class_name = c.name) AS units
       FROM classes c
       WHERE c.name ILIKE $1 OR COALESCE(c.programme, '') ILIKE $1
       ORDER BY c.name
       ${paging}`,
      params
    );

    res.json({
      classes: result.rows,
      total: total.rows[0].count,
      page,
      pageSize,
      totalPages: Math.max(Math.ceil(total.rows[0].count / pageSize), 1),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load classes' });
  }
});
router.post('/classes', async (req, res) => {
  const { name, programme } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Class name is required' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO classes (name, programme)
       VALUES ($1, $2)
       RETURNING id, name, programme`,
      [name.trim(), programme ? programme.trim() : null]
    );
    res.status(201).json({ class: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A class with that name already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not create the class' });
  }
});

router.put('/classes/:id', async (req, res) => {
  const { name, programme } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Class name is required' });
  }

  try {
    const result = await pool.query(
      `UPDATE classes SET name = $1, programme = $2
       WHERE id = $3
       RETURNING id, name, programme`,
      [name.trim(), programme ? programme.trim() : null, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }

    res.json({ class: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A class with that name already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not update the class' });
  }
});

router.delete('/classes/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM classes WHERE id = $1 RETURNING id', [
      req.params.id,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Class not found' });
    }

    res.json({ message: 'Class deleted' });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({
        error: 'This class still has students or roster entries. Move or remove them first.',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not delete the class' });
  }
});

/* ---------- Units ---------- */

router.get('/units', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT un.id, un.code, un.name,
              (SELECT COUNT(*)::int FROM class_units cu WHERE cu.unit_id = un.id) AS classes
       FROM units un
       ORDER BY un.code`
    );
    res.json({ units: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load units' });
  }
});

router.post('/units', async (req, res) => {
  const { code, name } = req.body;

  if (!code || !code.trim() || !name || !name.trim()) {
    return res.status(400).json({ error: 'Unit code and name are required' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO units (code, name)
       VALUES ($1, $2)
       RETURNING id, code, name`,
      [code.trim().toUpperCase(), name.trim()]
    );
    res.status(201).json({ unit: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A unit with that code already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not create the unit' });
  }
});

router.put('/units/:id', async (req, res) => {
  const { code, name } = req.body;

  if (!code || !code.trim() || !name || !name.trim()) {
    return res.status(400).json({ error: 'Unit code and name are required' });
  }

  try {
    const result = await pool.query(
      `UPDATE units SET code = $1, name = $2
       WHERE id = $3
       RETURNING id, code, name`,
      [code.trim().toUpperCase(), name.trim(), req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    res.json({ unit: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A unit with that code already exists' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not update the unit' });
  }
});

router.delete('/units/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM units WHERE id = $1 RETURNING id', [
      req.params.id,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    res.json({ message: 'Unit deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete the unit' });
  }
});

/* ---------- Units in classes, and the lecturer who teaches them ---------- */

router.get('/class-units', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT cu.id, cu.class_name, un.id AS unit_id, un.code, un.name AS unit_name,
              cu.lecturer_id, l.name AS lecturer_name
       FROM class_units cu
       JOIN units un ON un.id = cu.unit_id
       LEFT JOIN users l ON l.id = cu.lecturer_id
       ORDER BY cu.class_name, un.code`
    );
    res.json({ assignments: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load unit assignments' });
  }
});

router.post('/class-units', async (req, res) => {
  const { className, unitId, lecturerId } = req.body;

  if (!className || !unitId) {
    return res.status(400).json({ error: 'Class and unit are required' });
  }

  try {
    if (lecturerId) {
      const lecturer = await pool.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'lecturer'`,
        [lecturerId]
      );
      if (lecturer.rows.length === 0) {
        return res.status(400).json({ error: 'Lecturer not found' });
      }
    }

    const result = await pool.query(
      `INSERT INTO class_units (class_name, unit_id, lecturer_id)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [className, unitId, lecturerId || null]
    );

    res.status(201).json({ id: result.rows[0].id, message: 'Unit added to the class' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That unit is already assigned to this class' });
    }
    if (err.code === '23503') {
      return res.status(400).json({ error: 'Class or unit not found' });
    }
    console.error(err);
    res.status(500).json({ error: 'Could not assign the unit' });
  }
});

router.put('/class-units/:id', async (req, res) => {
  const { lecturerId } = req.body;

  try {
    if (lecturerId) {
      const lecturer = await pool.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'lecturer'`,
        [lecturerId]
      );
      if (lecturer.rows.length === 0) {
        return res.status(400).json({ error: 'Lecturer not found' });
      }
    }

    const result = await pool.query(
      `UPDATE class_units SET lecturer_id = $1 WHERE id = $2 RETURNING id`,
      [lecturerId || null, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    res.json({ message: 'Lecturer updated' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not update the lecturer' });
  }
});

router.delete('/class-units/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM class_units WHERE id = $1 RETURNING id', [
      req.params.id,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Assignment not found' });
    }

    res.json({ message: 'Unit removed from the class' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not remove the unit from the class' });
  }
});

/* ---------- Overview and reports ---------- */

router.get('/stats', async (req, res) => {
  try {
    const users = await pool.query(
      `SELECT role, COUNT(*)::int AS count FROM users GROUP BY role`
    );
    const pending = await pool.query(
      `SELECT COUNT(*)::int AS count FROM users
       WHERE role = 'student' AND approval_status = 'pending'`
    );
    const tasks = await pool.query(
      `SELECT type, COUNT(*)::int AS count FROM tasks GROUP BY type`
    );
    const classes = await pool.query(
      `SELECT class_group, COUNT(*)::int AS count FROM users
       WHERE role = 'student' AND approval_status = 'approved' AND class_group IS NOT NULL
       GROUP BY class_group ORDER BY class_group`
    );

    res.json({
      users: users.rows,
      pendingStudents: pending.rows[0].count,
      tasksByType: tasks.rows,
      studentsByClass: classes.rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load statistics' });
  }
});

module.exports = router;