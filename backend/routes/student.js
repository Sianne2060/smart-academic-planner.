const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireStudent } = require('../middleware/auth');

router.use(requireAuth, requireStudent);

const ALL_TYPES = ['assignment', 'CAT', 'exam', 'task'];

async function getClassGroup(userId) {
  const result = await pool.query('SELECT class_group FROM users WHERE id = $1', [userId]);
  return result.rows[0]?.class_group || null;
}

/* Only assignments and personal tasks can be ticked off as done */
async function canComplete(taskId, userId) {
  const classGroup = await getClassGroup(userId);
  const result = await pool.query(
    `SELECT id FROM tasks
     WHERE id = $1
       AND ( (type = 'assignment' AND class_group = $3)
          OR (type = 'task' AND created_by = $2) )`,
    [taskId, userId, classGroup]
  );
  return result.rows.length > 0;
}

/* ---------- Everything this student can see ---------- */

router.get('/tasks', async (req, res) => {
  const types = (req.query.types ? req.query.types.split(',') : ALL_TYPES).filter((t) =>
    ALL_TYPES.includes(t)
  );

  try {
    const classGroup = await getClassGroup(req.user.id);

    const result = await pool.query(
            `SELECT t.id, t.type, t.title, t.description,
              to_char(t.due_date, 'YYYY-MM-DD"T"HH24:MI:SS') AS due_date,
              t.max_marks, t.class_group,
              un.code, un.name AS unit_name, l.name AS lecturer_name,
              (tc.id IS NOT NULL) AS completed, tc.completed_at
       FROM tasks t
       LEFT JOIN units un ON un.id = t.unit_id
       LEFT JOIN users l ON l.id = t.created_by AND t.type <> 'task'
       LEFT JOIN task_completions tc ON tc.task_id = t.id AND tc.student_id = $1
       WHERE t.type = ANY($2::text[])
         AND ( (t.type <> 'task' AND t.class_group = $3)
            OR (t.type = 'task' AND t.created_by = $1) )
       ORDER BY t.due_date ASC`,
      [req.user.id, types, classGroup]
    );

    res.json({ tasks: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load your tasks' });
  }
});

/* ---------- Personal tasks ---------- */

router.post('/tasks', async (req, res) => {
  const { title, description, dueDate } = req.body;

  if (!title || !title.trim() || !dueDate) {
    return res.status(400).json({ error: 'Title and due date are required' });
  }

  if (Number.isNaN(new Date(dueDate).getTime())) {
    return res.status(400).json({ error: 'Please enter a valid due date' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO tasks (title, description, due_date, created_by, type)
       VALUES ($1, $2, $3, $4, 'task')
       RETURNING id`,
      [title.trim(), description ? description.trim() : null, dueDate, req.user.id]
    );

    res.status(201).json({ id: result.rows[0].id, message: 'Task added' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not add the task' });
  }
});

router.delete('/tasks/:id', async (req, res) => {
  try {
    const owned = await pool.query(
      `SELECT id FROM tasks WHERE id = $1 AND created_by = $2 AND type = 'task'`,
      [req.params.id, req.user.id]
    );

    if (owned.rows.length === 0) {
      return res.status(404).json({ error: 'Task not found' });
    }

       await pool.query('DELETE FROM task_completions WHERE task_id = $1', [req.params.id]);
    await pool.query('DELETE FROM notifications WHERE task_id = $1', [req.params.id]);
    await pool.query('DELETE FROM tasks WHERE id = $1', [req.params.id]);

    res.json({ message: 'Task deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not delete the task' });
  }
});

/* ---------- Mark as done / undo ---------- */

router.post('/tasks/:id/complete', async (req, res) => {
  try {
    if (!(await canComplete(req.params.id, req.user.id))) {
      return res.status(404).json({ error: 'Task not found' });
    }

    await pool.query(
      `INSERT INTO task_completions (task_id, student_id)
       VALUES ($1, $2)
       ON CONFLICT (task_id, student_id) DO NOTHING`,
      [req.params.id, req.user.id]
    );

    res.json({ message: 'Marked as done' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not mark this as done' });
  }
});

router.delete('/tasks/:id/complete', async (req, res) => {
  try {
    if (!(await canComplete(req.params.id, req.user.id))) {
      return res.status(404).json({ error: 'Task not found' });
    }

    await pool.query('DELETE FROM task_completions WHERE task_id = $1 AND student_id = $2', [
      req.params.id,
      req.user.id,
    ]);

    res.json({ message: 'Marked as not done' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not undo this' });
  }
});

module.exports = router;