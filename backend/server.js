const express = require('express');
const cors = require('cors');
const pool = require('./config/db');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const lecturerRoutes = require('./routes/lecturer');
const studentRoutes = require('./routes/student');
const path = require('path');
const profileRoutes = require('./routes/profile');
const cron = require('node-cron');
const notificationRoutes = require('./routes/notifications');
const { sendReminders } = require('./Services/notifications');

const app = express();
app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/lecturer', lecturerRoutes);
app.use('/api/student', studentRoutes);
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/api/profile', profileRoutes);
app.use('/api/notifications', notificationRoutes);

app.get('/api/test', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');
    res.json({ message: 'Database connected!', time: result.rows[0].now });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database connection failed' });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

cron.schedule(
  '0 * * * *',
  () => {
    sendReminders().catch((err) => console.error('Reminder job failed:', err));
  },
  { timezone: 'Africa/Nairobi' }
);

setTimeout(() => {
  sendReminders().catch((err) => console.error('Reminder job failed:', err));
}, 5000);