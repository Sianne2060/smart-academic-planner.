import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaCamera, FaTrashAlt, FaSignOutAlt } from "react-icons/fa";
import { api, errorMessage, useApiData } from "../api";

const BASE_URL = "http://localhost:5000";

function saveToLocal(changes) {
  const user = JSON.parse(localStorage.getItem("user"));
  localStorage.setItem("user", JSON.stringify({ ...user, ...changes }));
}

function SettingsContent({ profile }) {
  const navigate = useNavigate();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone_number || "");
  const [photoUrl, setPhotoUrl] = useState(profile.photo_url);
  const [passwords, setPasswords] = useState({ current: "", next: "", confirm: "" });
  const [showPasswords, setShowPasswords] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const initials = name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const clearMessages = () => {
    setMessage("");
    setError("");
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    clearMessages();

    try {
      const res = await api("put", "/profile", { name, phoneNumber: phone });
      saveToLocal({ name: res.data.name });
      setName(res.data.name);
      setPhone(res.data.phoneNumber);
      setMessage("Profile saved.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const uploadPhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;

    clearMessages();

    const body = new FormData();
    body.append("photo", file);

    try {
      const res = await api("post", "/profile/photo", body);
      saveToLocal({ photoUrl: res.data.photoUrl });
      setPhotoUrl(res.data.photoUrl);
      setMessage("Profile photo updated.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const removePhoto = async () => {
    clearMessages();

    try {
      await api("delete", "/profile/photo");
      saveToLocal({ photoUrl: null });
      setPhotoUrl(null);
      setMessage("Profile photo removed.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    clearMessages();

    if (passwords.next !== passwords.confirm) {
      setError("The new passwords do not match.");
      return;
    }

    try {
      await api("post", "/profile/password", {
        currentPassword: passwords.current,
        newPassword: passwords.next,
      });
      setPasswords({ current: "", next: "", confirm: "" });
      setMessage("Password changed. Use it the next time you log in.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const logout = () => {
    localStorage.removeItem("user");
    navigate("/login");
  };

  const passwordType = showPasswords ? "text" : "password";

  return (
    <div>
      <p className="page-subtitle">Manage your profile, photo and password.</p>

      {message && <p className="auth-success page-notice">{message}</p>}
      {error && <p className="auth-error page-notice">{error}</p>}

      <div className="settings-layout">
        <div className="panel">
          <h3>Profile</h3>

          <div className="profile-top">
            <div className="avatar-large">
              {photoUrl ? <img src={`${BASE_URL}${photoUrl}`} alt="Your profile" /> : initials}
            </div>

            <div className="profile-actions">
              <label className="btn btn-secondary file-label">
                <FaCamera /> {photoUrl ? "Change photo" : "Upload photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={uploadPhoto}
                />
              </label>

              {photoUrl && (
                <button className="btn btn-danger" onClick={removePhoto}>
                  <FaTrashAlt /> Remove
                </button>
              )}
            </div>
          </div>
          <p className="hint">JPG, PNG or WebP, up to 2 MB.</p>

          <form onSubmit={saveProfile}>
            <div className="form-grid">
              <label className="field">
                <span>Full name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} required />
              </label>
              <label className="field">
                <span>Phone number</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </label>
            </div>
            <button type="submit" className="btn btn-primary">
              Save Profile
            </button>
          </form>

          <ul className="info-list readonly-list">
            <li>
              <span>Email</span>
              <span className="list-meta">{profile.email}</span>
            </li>
            <li>
              <span>Role</span>
              <span className="list-meta capitalize">{profile.role}</span>
            </li>
            {profile.role === "student" && (
              <>
                <li>
                  <span>Student ID</span>
                  <span className="list-meta">{profile.student_id}</span>
                </li>
                <li>
                  <span>Class</span>
                  <span className="list-meta">{profile.class_group}</span>
                </li>
              </>
            )}
          </ul>
        </div>

        <div className="panel-stack">
          <div className="panel">
            <h3>Change Password</h3>
            <form onSubmit={changePassword}>
              <div className="form-grid">
                <label className="field">
                  <span>Current password</span>
                  <input
                    type={passwordType}
                    value={passwords.current}
                    onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
                    required
                  />
                </label>
                <label className="field">
                  <span>New password</span>
                  <input
                    type={passwordType}
                    value={passwords.next}
                    onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
                    required
                  />
                </label>
                <label className="field">
                  <span>Confirm new password</span>
                  <input
                    type={passwordType}
                    value={passwords.confirm}
                    onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                    required
                  />
                </label>
              </div>

              <label className="check-row">
                <input
                  type="checkbox"
                  checked={showPasswords}
                  onChange={(e) => setShowPasswords(e.target.checked)}
                />
                Show passwords
              </label>

              <button type="submit" className="btn btn-primary">
                Change Password
              </button>
            </form>
          </div>

          <div className="panel">
            <h3>Account</h3>
            <p className="hint">Log out of Smart Academic Planner on this device.</p>
            <button className="btn btn-danger logout-inline" onClick={logout}>
              <FaSignOutAlt /> Log Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Settings() {
  const { data, error, loading } = useApiData("/profile");

  if (loading) return <p className="hint">Loading your profile...</p>;
  if (error || !data) return <p className="auth-error">{error || "Could not load your profile"}</p>;

  return <SettingsContent profile={data.profile} />;
}

export default Settings;