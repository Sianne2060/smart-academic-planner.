import { useState } from "react";
import { FaBell, FaClipboardList, FaClock, FaUserCheck } from "react-icons/fa";
import { api, errorMessage, useApiData } from "../api";

const KINDS = {
  new_task: { icon: FaClipboardList, color: "purple" },
  reminder_1d: { icon: FaClock, color: "orange" },
  reminder_3d: { icon: FaClock, color: "orange" },
  admin: { icon: FaUserCheck, color: "blue" },
  info: { icon: FaBell, color: "purple" },
};

function ago(seconds) {
  if (seconds < 60) return "Just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;

  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function Notifications() {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("all");
  const [actionError, setActionError] = useState("");
  const { data, error, loading } = useApiData("/notifications", refresh);

  const items = data?.notifications || [];
  const unreadCount = items.filter((n) => !n.is_read).length;
  const visible = items.filter((n) => filter === "all" || !n.is_read);

  const markRead = async (n) => {
    if (n.is_read) return;
    setActionError("");

    try {
      await api("post", `/notifications/${n.id}/read`);
      setRefresh((x) => x + 1);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const markAllRead = async () => {
    setActionError("");

    try {
      await api("post", "/notifications/read-all");
      setRefresh((x) => x + 1);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  return (
    <div className="panel-stack">
      <p className="page-subtitle">New postings, reminders and updates, all in one place.</p>

      {(error || actionError) && <p className="auth-error">{error || actionError}</p>}

      <div className="panel">
        <div className="toolbar">
          <div className="tab-row">
            <button
              type="button"
              className={filter === "all" ? "tab active" : "tab"}
              onClick={() => setFilter("all")}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              className={filter === "unread" ? "tab active" : "tab"}
              onClick={() => setFilter("unread")}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button className="btn btn-secondary" onClick={markAllRead}>
              Mark all as read
            </button>
          )}
        </div>

        {loading && <p className="hint">Loading...</p>}

        {!loading && visible.length === 0 && (
          <p className="panel-empty">
            {filter === "unread" ? "You're all caught up." : "You have no notifications yet."}
          </p>
        )}

        {visible.map((n) => {
          const kind = KINDS[n.kind] || KINDS.info;
          const Icon = kind.icon;

          return (
            <button
              type="button"
              key={n.id}
              className={n.is_read ? "notification-card" : "notification-card unread"}
              onClick={() => markRead(n)}
            >
              <div className={`notif-icon icon-${kind.color}`}>
                <Icon />
              </div>

              <div className="notif-body">
                <p className="notif-text">{n.message}</p>
                <p className="list-meta">{ago(n.age_seconds)}</p>
              </div>

              {!n.is_read && <span className="unread-dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default Notifications;