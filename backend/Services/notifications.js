const pool = require('../config/db');
const transporter = require('../config/mailer');

const LABELS = { assignment: 'assignment', CAT: 'CAT', exam: 'exam', task: 'task' };

const DUE = `to_char(t.due_date, 'YYYY-MM-DD"T"HH24:MI:SS')`;

const WINDOWS = [
  { kind: 'reminder_1d', from: 0, to: 24, text: 'within a day' },
  { kind: 'reminder_3d', from: 24, to: 72, text: 'in less than 3 days' },
];

const TIMING = `t.due_date > NOW() + make_interval(hours => $1)
                AND t.due_date <= NOW() + make_interval(hours => $2)`;

function formatDue(due) {
  return new Date(due).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* Saves the notification, and emails it if this is the first time and the person wants emails */
async function deliver(row, kind, message, subject) {
  const inserted = await pool.query(
    `INSERT INTO notifications (task_id, user_id, kind, message)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [row.task_id, row.user_id, kind, message.slice(0, 255)]
  );

  if (inserted.rows.length === 0 || !row.email_reminders) return;

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: row.email,
      subject,
      text: `Hello ${row.name.split(' ')[0]},\n\n${message}\n\nLog in to Smart Academic Planner for the details.`,
    });
    await pool.query('UPDATE notifications SET sent_at = NOW() WHERE id = $1', [
      inserted.rows[0].id,
    ]);
  } catch (err) {
    console.error('Notification email failed:', err.message);
  }
}

/* A lecturer just posted something: tell every approved student in that class */
async function notifyNewTask(taskId) {
  const result = await pool.query(
    `SELECT t.id AS task_id, t.title, t.type, ${DUE} AS due, un.code,
            s.id AS user_id, s.email, s.name, s.email_reminders
     FROM tasks t
     LEFT JOIN units un ON un.id = t.unit_id
     JOIN users s ON s.role = 'student' AND s.approval_status = 'approved'
                  AND s.class_group = t.class_group
     WHERE t.id = $1 AND t.type IN ('assignment', 'CAT', 'exam')`,
    [taskId]
  );

  for (const row of result.rows) {
    const label = LABELS[row.type];
    const unit = row.code ? ` (${row.code})` : '';

    await deliver(
      row,
      'new_task',
      `New ${label} posted: "${row.title}"${unit}. Due ${formatDue(row.due)}.`,
      `New ${label}: ${row.title}`
    );
  }
}

/* A new student registered: tell every admin (in the app only) */
async function notifyAdmins(message) {
  await pool.query(
    `INSERT INTO notifications (user_id, kind, message)
     SELECT id, 'admin', $1 FROM users WHERE role = 'admin'`,
    [message.slice(0, 255)]
  );
}

/* Runs every hour: finds things that are coming due and reminds the right people once */
async function sendReminders() {
  for (const w of WINDOWS) {
    const params = [w.from, w.to, w.kind];

    const students = await pool.query(
      `SELECT t.id AS task_id, t.title, t.type, ${DUE} AS due, un.code,
              s.id AS user_id, s.email, s.name, s.email_reminders
       FROM tasks t
       LEFT JOIN units un ON un.id = t.unit_id
       JOIN users s ON s.role = 'student' AND s.approval_status = 'approved'
                    AND s.class_group = t.class_group
       WHERE t.type IN ('assignment', 'CAT', 'exam')
         AND ${TIMING}
         AND NOT EXISTS (SELECT 1 FROM task_completions tc
                         WHERE tc.task_id = t.id AND tc.student_id = s.id)
         AND NOT EXISTS (SELECT 1 FROM notifications n
                         WHERE n.task_id = t.id AND n.user_id = s.id AND n.kind = $3)`,
      params
    );

    for (const row of students.rows) {
      const label = LABELS[row.type];
      const unit = row.code ? ` (${row.code})` : '';

      await deliver(
        row,
        w.kind,
        `Reminder: ${label} "${row.title}"${unit} is due ${w.text} (${formatDue(row.due)}).`,
        `Reminder: ${row.title} is due ${w.text}`
      );
    }

    const personal = await pool.query(
      `SELECT t.id AS task_id, t.title, t.type, ${DUE} AS due,
              u.id AS user_id, u.email, u.name, u.email_reminders
       FROM tasks t
       JOIN users u ON u.id = t.created_by AND u.role = 'student'
       WHERE t.type = 'task'
         AND ${TIMING}
         AND NOT EXISTS (SELECT 1 FROM task_completions tc
                         WHERE tc.task_id = t.id AND tc.student_id = u.id)
         AND NOT EXISTS (SELECT 1 FROM notifications n
                         WHERE n.task_id = t.id AND n.user_id = u.id AND n.kind = $3)`,
      params
    );

    for (const row of personal.rows) {
      await deliver(
        row,
        w.kind,
        `Reminder: your task "${row.title}" is due ${w.text} (${formatDue(row.due)}).`,
        `Reminder: ${row.title} is due ${w.text}`
      );
    }

    if (w.kind === 'reminder_1d') {
      const lecturers = await pool.query(
        `SELECT t.id AS task_id, t.title, t.type, t.class_group, ${DUE} AS due, un.code,
                l.id AS user_id, l.email, l.name, l.email_reminders
         FROM tasks t
         LEFT JOIN units un ON un.id = t.unit_id
         JOIN users l ON l.id = t.created_by AND l.role = 'lecturer'
         WHERE t.type IN ('assignment', 'CAT', 'exam')
           AND ${TIMING}
           AND NOT EXISTS (SELECT 1 FROM notifications n
                           WHERE n.task_id = t.id AND n.user_id = l.id AND n.kind = $3)`,
        params
      );

      for (const row of lecturers.rows) {
        const label = LABELS[row.type];
        const unit = row.code ? ` (${row.code})` : '';

        await deliver(
          row,
          w.kind,
          `Your ${label} "${row.title}"${unit} for ${row.class_group} is due ${w.text} (${formatDue(row.due)}).`,
          `Your ${label} is due ${w.text}: ${row.title}`
        );
      }
    }
  }
}

module.exports = { notifyNewTask, notifyAdmins, sendReminders };