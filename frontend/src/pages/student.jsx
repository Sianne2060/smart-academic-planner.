import { useState } from "react";
import { FaCheckCircle, FaRegCircle, FaTrashAlt } from "react-icons/fa";
import { api, errorMessage, useApiData } from "../api";

function formatDue(due) {
  return new Date(due).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeLeft(due) {
  const ms = new Date(due) - new Date();

  if (ms < 0) return { text: "Past due", tone: "late" };

  const days = Math.ceil(ms / 86400000);

  if (days <= 1) return { text: "Due within a day", tone: "soon" };
  if (days <= 3) return { text: `${days} days left`, tone: "soon" };
  return { text: `${days} days left`, tone: "ok" };
}

function buildMeta(task) {
  return [
    task.code ? `${task.code} - ${task.unit_name}` : null,
    task.lecturer_name,
    `Due ${formatDue(task.due_date)}`,
    task.max_marks ? `${task.max_marks} marks` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function FilterTabs({ value, onChange, counts }) {
  const tabs = [
    ["all", "All"],
    ["pending", "Pending"],
    ["done", "Completed"],
  ];

  return (
    <div className="tab-row">
      {tabs.map(([key, label]) => (
        <button
          type="button"
          key={key}
          className={value === key ? "tab active" : "tab"}
          onClick={() => onChange(key)}
        >
          {label} ({counts[key]})
        </button>
      ))}
    </div>
  );
}

function TaskItem({ task, onToggle, onDelete }) {
  const left = timeLeft(task.due_date);

  return (
    <div className={task.completed ? "task-row with-check task-done" : "task-row with-check"}>
      <button
        type="button"
        className={task.completed ? "check-button done" : "check-button"}
        onClick={() => onToggle(task)}
        aria-label={task.completed ? "Mark as not done" : "Mark as done"}
      >
        {task.completed ? <FaCheckCircle /> : <FaRegCircle />}
      </button>

      <div className="task-row-main">
        <div className="task-row-head">
          <p className={task.completed ? "list-title struck" : "list-title"}>{task.title}</p>
          {task.completed ? (
            <span className="badge badge-green">Done</span>
          ) : (
            <span className={`badge badge-${left.tone}`}>{left.text}</span>
          )}
        </div>

        <p className="list-meta">{buildMeta(task)}</p>
        {task.description && <p className="task-desc">{task.description}</p>}
      </div>

      {onDelete && (
        <button className="btn btn-danger" onClick={() => onDelete(task)}>
          <FaTrashAlt /> Delete
        </button>
      )}
    </div>
  );
}

/* ---------- Assignments from lecturers, and personal tasks: one list, two modes ---------- */

function StudentTaskList({ personal }) {
  const type = personal ? "task" : "assignment";

  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("all");
  const [form, setForm] = useState({ title: "", description: "", dueDate: "" });
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const { data, error, loading } = useApiData(`/student/tasks?types=${type}`, refresh);

  const tasks = data?.tasks || [];
  const counts = {
    all: tasks.length,
    pending: tasks.filter((t) => !t.completed).length,
    done: tasks.filter((t) => t.completed).length,
  };
  const visible = tasks.filter(
    (t) => filter === "all" || (filter === "done" ? t.completed : !t.completed)
  );

  const run = async (action, successText) => {
    setMessage("");
    setActionError("");

    try {
      await action();
      if (successText) setMessage(successText);
      setRefresh((n) => n + 1);
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    }
  };

  const toggleDone = (task) =>
    run(() => api(task.completed ? "delete" : "post", `/student/tasks/${task.id}/complete`));

  const addTask = async (e) => {
    e.preventDefault();
    const ok = await run(() => api("post", "/student/tasks", form), "Task added.");
    if (ok) setForm({ title: "", description: "", dueDate: "" });
  };

  const removeTask = async (task) => {
    if (!window.confirm(`Delete "${task.title}"?`)) return;
    await run(() => api("delete", `/student/tasks/${task.id}`), "Task deleted.");
  };

  const emptyText = {
    all: personal ? "You haven't added any tasks yet." : "No assignments have been posted to your class yet.",
    pending: "Nothing pending. You're all caught up.",
    done: "Nothing completed yet.",
  };

  return (
    <div className="panel-stack">
      <p className="page-subtitle">
        {personal
          ? "Your own to-do list. Only you can see these."
          : "Assignments your lecturers have posted to your class. Tick one off when you've finished it."}
      </p>

      {message && <p className="auth-success">{message}</p>}
      {(error || actionError) && <p className="auth-error">{error || actionError}</p>}

      {personal && (
        <div className="panel">
          <h3>Add a Task</h3>
          <form onSubmit={addTask}>
            <div className="form-grid">
              <input
                placeholder="What do you need to do?"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
              />
              <label className="field">
                <span>Due date and time</span>
                <input
                  type="datetime-local"
                  value={form.dueDate}
                  onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                  required
                />
              </label>
            </div>
            <textarea
              className="form-textarea"
              rows="3"
              placeholder="Notes (optional)"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            <button type="submit" className="btn btn-primary">
              Add Task
            </button>
          </form>
        </div>
      )}

      <div className="panel">
        <h3>{personal ? "My Tasks" : "My Assignments"}</h3>

        <FilterTabs value={filter} onChange={setFilter} counts={counts} />

        {loading && <p className="hint">Loading...</p>}
        {!loading && visible.length === 0 && <p className="panel-empty">{emptyText[filter]}</p>}

        {visible.map((task) => (
          <TaskItem
            key={task.id}
            task={task}
            onToggle={toggleDone}
            onDelete={personal ? removeTask : null}
          />
        ))}
      </div>
    </div>
  );
}

export function StudentAssignments() {
  return <StudentTaskList personal={false} />;
}

export function StudentTasks() {
  return <StudentTaskList personal />;
}

/* ---------- CATs and exams ---------- */

function AssessmentItem({ task, showCountdown }) {
  const left = timeLeft(task.due_date);

  return (
    <div className="task-row">
      <div className="task-row-main">
        <div className="task-row-head">
          <p className="list-title">{task.title}</p>
          <span className={`tag tag-${task.type.toLowerCase()}`}>
            {task.type === "exam" ? "Exam" : "CAT"}
          </span>
          {showCountdown && <span className={`badge badge-${left.tone}`}>{left.text}</span>}
        </div>

        <p className="list-meta">{buildMeta(task)}</p>
        {task.description && <p className="task-desc">{task.description}</p>}
      </div>
    </div>
  );
}

export function StudentAssessments() {
  const { data, error, loading } = useApiData("/student/tasks?types=CAT,exam");

  const items = data?.tasks || [];
  const now = new Date();
  const upcoming = items.filter((t) => new Date(t.due_date) >= now);
  const past = items.filter((t) => new Date(t.due_date) < now).reverse();

  return (
    <div className="panel-stack">
      <p className="page-subtitle">
        The CATs and exams your lecturers have scheduled for your class.
      </p>

      {error && <p className="auth-error">{error}</p>}
      {loading && <p className="hint">Loading...</p>}

      <div className="panel">
        <h3>Upcoming ({upcoming.length})</h3>

        {!loading && upcoming.length === 0 && (
          <p className="panel-empty">No CATs or exams are scheduled for your class.</p>
        )}

        {upcoming.map((task) => (
          <AssessmentItem key={task.id} task={task} showCountdown />
        ))}
      </div>

      {past.length > 0 && (
        <div className="panel">
          <h3>Past ({past.length})</h3>

          {past.map((task) => (
            <AssessmentItem key={task.id} task={task} />
          ))}
        </div>
      )}
    </div>
  );
}