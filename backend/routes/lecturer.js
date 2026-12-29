const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireLecturer } = require('../middleware/auth');
const { notifyNewTask } = require('../Services/notifications');

router.use(requireAuth, requireLecturer);

const GRADED_TYPES = ['assignment', 'CAT', 'exam'];

/* ---------- The classes and units this lecturer teaches ---------- */

router.get('/teaching', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT cu.id, cu.class_name, un.id AS unit_id, un.code, un.name AS unit_name,
              c.programme,
              (SELECT COUNT(*)::int FROM users s
                 WHERE s.class_group = cu.class_name AND s.role = 'student'
                   AND s.approval_status = 'approved') AS students
       FROM class_units cu
       JOIN units un ON un.id = cu.unit_id
       JOIN classes c ON c.name = cu.class_name
       WHERE cu.lecturer_id = $1
       ORDER BY un.code, cu.class_name`,
      [req.user.id]
    );
    res.json({ teaching: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load your classes and units' });
  }
});

/* ---------- Assignments, CATs and exams this lecturer has posted ---------- */

router.get('/tasks', async (req, res) => {
  const types = (req.query.types ? req.query.types.split(',') : GRADED_TYPES).filter((t) =>
    GRADED_TYPES.includes(t)
  );

  try {
    const result = await pool.query(
            `SELECT t.id, t.type, t.title, t.description,
              to_char(t.due_date, 'YYYY-MM-DD"T"HH24:MI:SS') AS due_date,
              t.max_marks, t.class_group,
              un.id AS unit_id, un.code, un.name AS unit_name,
              (SELECT COUNT(*)::int FROM task_completions tc WHERE tc.task_id = t.id) AS completed,
              (SELECT COUNT(*)::int FROM users s
                 WHERE s.class_group = t.class_group AND s.role = 'student'
                   AND s.approval_status = 'approved') AS total_students
       FROM tasks t
       LEFT JOIN units un ON un.id = t.unit_id
       WHERE t.created_by = $1 AND t.type = ANY($2::text[])
       ORDER BY t.due_date ASC`,
      [req.user.id, types]
    );
    res.json({ tasks: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load your tasks' });
  }
});

router.post('/tasks', async (req, res) => {
  const { classUnitId, type, title, description, dueDate, maxMarks } = req.body;

  if (!classUnitId || !type || !title || !title.trim() || !dueDate) {
    return res.status(400).json({ error: 'Class and unit, type, title and due date are required' });
  }

  if (!GRADED_TYPES.includes(type)) {
    return res.status(400).json({ error: 'Type must be assignment, CAT or exam' });
  }

  if (Number.isNaN(new Date(dueDate).getTime())) {
    return res.status(400).json({ error: 'Please enter a valid due date' });
  }

  if (type !== 'assignment' && !maxMarks) {
    return res.status(400).json({ error: 'Total marks are required for a CAT or exam' });
  }

  try {
    const teaching = await pool.query(
      `SELECT class_name, unit_id FROM class_units WHERE id = $1 AND lecturer_id = $2`,
      [classUnitId, req.user.id]
    );

    if (teaching.rows.length === 0) {
      return res
        .status(403)
        .json({ error: 'You are not assigned to teach that unit in that class' });
    }

    const { class_name, unit_id } = teaching.rows[0];

    const result = await pool.query(
      `INSERT INTO tasks (title, description, due_date, created_by, type, class_group, unit_id, max_marks)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        title.trim(),
        description ? description.trim() : null,
        dueDate,
        req.user.id,
        type,
        class_name,
        unit_id,
        maxMarks || null,
      ]
    );

        const taskId = result.rows[0].id;
    res.status(201).json({ id: taskId, message: 'Posted successfully' });

    notifyNewTask(taskId).catch((err) => console.error('Notification error:', err));
    
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not post this' });
  }
});

router.put('/tasks/:id', async (req, res) => {
  const { title, description, dueDate, maxMarks } = req.body;

  if (!title || !title.trim() || !dueDate) {
    return res.status(400).json({ error: 'Title and due date are required' });
  }

  if (Number.isNaN(new Date(dueDate).getTime())) {
    return res.status(400).json({ error: 'Please enter a valid due date' });
  }

  try {
    const result = await pool.query(
      `UPDATE tasks
       SET title = $1, description = $2, due_date = $3, max_marks = COALESCE($4, max_marks)
       WHERE id = $5 AND created_by = $6 AND type = ANY($7::text[])
       RETURNING id`,
      [
        title.trim(),
        description ? description.trim() : null,
        dueDate,
        maxMarks || null,
        req.params.id,
        req.user.id,
        GRADED_TYPES,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Not found, or it was not posted by you' });
    }

    res.json({ message: 'Updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not update this' });
  }
});

router.delete('/tasks/:id', async (req, res) => {
  try {
    const owned = await pool.query(
      `SELECT id FROM tasks WHERE id = $1 AND created_by = $2 AND type = ANY($3::text[])`,
      [req.params.id, req.user.id, GRADED_TYPES]
    );

    if (owned.rows.length === 0) {
      return res.status(404).json({ error: 'Not found, or it was not posted by you' });
    }

    await pool.query('DELETE FROM task_completions WHERE task_id = $1', [req.params.id]);
    await pool.query('DELETE FROM notifications WHERE task_id = $1', [req.params.id]);
    await pool.query('DELETE FROM tasks WHERE id = $1', [req.params.id]);

    res.json({ message: 'Deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete this' });
  }
});

/* ---------- Who has finished it, and who hasn't ---------- */

router.get('/tasks/:id/completion', async (req, res) => {
  try {
    const task = await pool.query(
      `SELECT id, title, class_group FROM tasks WHERE id = $1 AND created_by = $2`,
      [req.params.id, req.user.id]
    );

    if (task.rows.length === 0) {
      return res.status(404).json({ error: 'Not found, or it was not posted by you' });
    }

    const students = await pool.query(
      `SELECT s.id, s.name, s.student_id, tc.completed_at
       FROM users s
       LEFT JOIN task_completions tc ON tc.student_id = s.id AND tc.task_id = $1
       WHERE s.role = 'student' AND s.approval_status = 'approved' AND s.class_group = $2
       ORDER BY (tc.completed_at IS NULL) DESC, s.name`,
      [req.params.id, task.rows[0].class_group]
    );

    res.json({ task: task.rows[0], students: students.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load the completion list' });
  }
});

module.exports = router;