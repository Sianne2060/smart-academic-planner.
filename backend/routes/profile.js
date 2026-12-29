const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const multer = require('multer');
const pool = require('../config/db');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);

const uploadDir = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const random = crypto.randomBytes(8).toString('hex');
      cb(null, `${req.user.id}-${random}${ALLOWED_TYPES[file.mimetype]}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TYPES[file.mimetype]) cb(null, true);
    else cb(new Error('Only JPG, PNG or WebP images are allowed'));
  },
});

function removeFile(photoUrl) {
  if (!photoUrl) return;
  fs.unlink(path.join(uploadDir, path.basename(photoUrl)), () => {});
}

/* ---------- Read my profile ---------- */

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
            `SELECT id, name, email, phone_number, role, student_id, class_group, photo_url, email_reminders
       FROM users WHERE id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found' });
    }

    res.json({ profile: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not load your profile' });
  }
});

/* ---------- Edit name and phone ---------- */

router.put('/', async (req, res) => {
  const { name, phoneNumber } = req.body;

  if (!name || !name.trim() || !phoneNumber || !phoneNumber.trim()) {
    return res.status(400).json({ error: 'Name and phone number are required' });
  }

  if (name.trim().length > 100) {
    return res.status(400).json({ error: 'Name must be 100 characters or fewer' });
  }

  if (phoneNumber.trim().length > 20) {
    return res.status(400).json({ error: 'Phone number must be 20 characters or fewer' });
  }

  try {
    const result = await pool.query(
      `UPDATE users SET name = $1, phone_number = $2
       WHERE id = $3
       RETURNING name, phone_number`,
      [name.trim(), phoneNumber.trim(), req.user.id]
    );

    res.json({ name: result.rows[0].name, phoneNumber: result.rows[0].phone_number });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not save your profile' });
  }
});

/* ---------- Change password (needs the current one) ---------- */

router.post('/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current and new password are required' });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }

  if (newPassword === currentPassword) {
    return res.status(400).json({ error: 'Your new password must be different from the current one' });
  }

  try {
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
      req.user.id,
    ]);

    const matches = await bcrypt.compare(currentPassword, result.rows[0].password_hash);

    if (!matches) {
      return res.status(400).json({ error: 'Your current password is incorrect' });
    }

    const hashed = await bcrypt.hash(newPassword, 10);

    await pool.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2',
      [hashed, req.user.id]
    );

    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not change your password' });
  }
});

router.put('/preferences', async (req, res) => {
  const { emailReminders } = req.body;

  if (typeof emailReminders !== 'boolean') {
    return res.status(400).json({ error: 'Invalid preference' });
  }

  try {
    await pool.query('UPDATE users SET email_reminders = $1 WHERE id = $2', [
      emailReminders,
      req.user.id,
    ]);
    res.json({ emailReminders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not save your preference' });
  }
});

/* ---------- Profile photo ---------- */

router.post('/photo', (req, res) => {
  upload.single('photo')(req, res, async (uploadError) => {
    if (uploadError) {
      const message =
        uploadError.code === 'LIMIT_FILE_SIZE'
          ? 'The image must be 2 MB or smaller'
          : uploadError.message;
      return res.status(400).json({ error: message });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Please choose an image' });
    }

    try {
      const old = await pool.query('SELECT photo_url FROM users WHERE id = $1', [req.user.id]);
      const photoUrl = `/uploads/${req.file.filename}`;

      await pool.query('UPDATE users SET photo_url = $1 WHERE id = $2', [photoUrl, req.user.id]);
      removeFile(old.rows[0]?.photo_url);

      res.json({ photoUrl });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Could not save the photo' });
    }
  });
});

router.delete('/photo', async (req, res) => {
  try {
    const old = await pool.query('SELECT photo_url FROM users WHERE id = $1', [req.user.id]);
    await pool.query('UPDATE users SET photo_url = NULL WHERE id = $1', [req.user.id]);
    removeFile(old.rows[0]?.photo_url);

    res.json({ message: 'Photo removed' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not remove the photo' });
  }
});

module.exports = router;