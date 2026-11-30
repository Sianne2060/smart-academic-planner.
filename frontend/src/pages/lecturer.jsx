import { useState } from "react";
import { FaEdit, FaTrashAlt, FaUsers, FaChalkboardTeacher, FaBook, FaListUl } from "react-icons/fa";
import { api, errorMessage, useApiData } from "../api";

const TYPE_LABELS = { assignment: "Assignment", CAT: "CAT", exam: "Exam" };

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

/* ---------- Classes the lecturer teaches ---------- */

export function LecturerClasses() {
  const { data, error, loading } = useApiData("/lecturer/teaching");
  const rows = data?.teaching || [];

  const classes = Object.values(
    rows.reduce((acc, row) => {
      if (!acc[row.class_name]) {
        acc[row.class_name] = {
          name: row.class_name,
          programme: row.programme,
          students: row.students,
          units: [],
        };
      }
      acc[row.class_name].units.push(row);
      return acc;
    }, {})
  );

  return (
    <div className="panel-stack">
      <p className="page-subtitle">The classes you teach, as assigned by the administrator.</p>

      {error && <p className="auth-error">{error}</p>}
      {loading && <p className="hint">Loading...</p>}

      {!loading && !error && classes.length === 0 && (
        <div className="panel">
          <p className="panel-empty">
            You haven't been assigned to any classes yet. The administrator assigns units and classes
            to lecturers.
          </p>
        </div>
      )}

      <div className="card-grid">
        {classes.map((c) => (
          <div className="info-card" key={c.name}>
            <div className="info-card-top">
              <div className="stat-icon icon-purple">
                <FaChalkboardTeacher />
              </div>
              <div>
                <h3>{c.name}</h3>
                <p className="list-meta">{c.programme || "No programme set"}</p>
              </div>
            </div>

            <p className="info-line">
              <FaUsers /> {c.students} student(s)
            </p>

            <div className="chip-row">
              {c.units.map((u) => (
                <span className="chip" key={u.id}>
                  {u.code}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Units the lecturer teaches ---------- */

export function LecturerUnits() {
  const { data, error, loading } = useApiData("/lecturer/teaching");
  const rows = data?.teaching || [];

  const units = Object.values(
    rows.reduce((acc, row) => {
      if (!acc[row.unit_id]) {
        acc[row.unit_id] = { id: row.unit_id, code: row.code, name: row.unit_name, classes: [] };
      }
      acc[row.unit_id].classes.push(row);
      return acc;
    }, {})
  );

  return (
    <div className="panel-stack">
      <p className="page-subtitle">The units you teach, and the classes taking each one.</p>

      {error && <p className="auth-error">{error}</p>}
      {loading && <p className="hint">Loading...</p>}

      {!loading && !error && units.length === 0 && (
        <div className="panel">
          <p className="panel-empty">
            You haven't been assigned any units yet. The administrator assigns units to lecturers.
          </p>
        </div>
      )}

      <div className="card-grid">
        {units.map((u) => (
          <div className="info-card" key={u.id}>
            <div className="info-card-top">
              <div className="stat-icon icon-blue">
                <FaBook />
              </div>
              <div>
                <h3>{u.code}</h3>
                <p className="list-meta">{u.name}</p>
              </div>
            </div>

            <ul className="info-list">
              {u.classes.map((c) => (
                <li key={c.id}>
                  <span>{c.class_name}</span>
                  <span className="list-meta">{c.students} student(s)</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Assignments, and CATs and exams: one page, two modes ---------- */

function TaskManager({ kind }) {
  const isAssignment = kind === "assignment";
  const types = isAssignment ? "assignment" : "CAT,exam";

  const emptyForm = {
    classUnitId: "",
    type: isAssignment ? "assignment" : "CAT",
    title: "",
    description: "",
    dueDate: "",
    maxMarks: "",
  };

  const [refresh, setRefresh] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [completion, setCompletion] = useState(null);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const teaching = useApiData("/lecturer/teaching", refresh);
  const tasks = useApiData(`/lecturer/tasks?types=${types}`, refresh);

  const teachingList = teaching.data?.teaching || [];
  const taskList = tasks.data?.tasks || [];
  const loadError = teaching.error || tasks.error;

  const notDone = completion ? completion.students.filter((s) => !s.completed_at) : [];
  const done = completion ? completion.students.filter((s) => s.completed_at) : [];

  const reload = () => setRefresh((n) => n + 1);

  const run = async (action, successText) => {
    setMessage("");
    setActionError("");

    try {
      await action();
      if (successText) setMessage(successText);
      reload();
      return true;
    } catch (err) {
      setActionError(errorMessage(err));
      return false;
    }
  };

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const post = async (e) => {
    e.preventDefault();
    const ok = await run(
      () => api("post", "/lecturer/tasks", form),
      isAssignment ? "Assignment posted." : "Assessment created."
    );
    if (ok) setForm({ ...emptyForm, classUnitId: form.classUnitId, type: form.type });
  };

  const startEdit = (t) => {
    setEditing({
      id: t.id,
      title: t.title,
      description: t.description || "",
      dueDate: t.due_date.slice(0, 16),
      maxMarks: t.max_marks || "",
    });
  };

  const saveEdit = async () => {
    const ok = await run(
      () =>
        api("put", `/lecturer/tasks/${editing.id}`, {
          title: editing.title,
          description: editing.description,
          dueDate: editing.dueDate,
          maxMarks: editing.maxMarks,
        }),
      "Changes saved."
    );
    if (ok) setEditing(null);
  };

  const remove = async (t) => {
    if (!window.confirm(`Delete "${t.title}"? Students will no longer see it.`)) return;
    if (completion?.task.id === t.id) setCompletion(null);
    if (editing?.id === t.id) setEditing(null);
    await run(() => api("delete", `/lecturer/tasks/${t.id}`), "Deleted.");
  };

  const showCompletion = async (t) => {
    setMessage("");
    setActionError("");

    try {
      const res = await api("get", `/lecturer/tasks/${t.id}/completion`);
      setCompletion(res.data);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  return (
    <div className="panel-stack">
      <p className="page-subtitle">
        {isAssignment
          ? "Post assignments to the classes you teach and see who has finished them."
          : "Create CATs and exams for the classes you teach."}
      </p>

      {message && <p className="auth-success">{message}</p>}
      {(loadError || actionError) && <p className="auth-error">{loadError || actionError}</p>}

      <div className="panel">
        <h3>{isAssignment ? "Post an Assignment" : "Create a CAT or Exam"}</h3>

        {!teaching.loading && teachingList.length === 0 && (
          <p className="hint">
            You can't post yet because no units are assigned to you. Ask the administrator to assign
            you a unit and class.
          </p>
        )}

        <form onSubmit={post}>
          <div className="form-grid">
            <select
              name="classUnitId"
              value={form.classUnitId}
              onChange={handleChange}
              required
            >
              <option value="" disabled>
                Select unit and class
              </option>
              {teachingList.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} - {t.unit_name} ({t.class_name})
                </option>
              ))}
            </select>

            {!isAssignment && (
              <select name="type" value={form.type} onChange={handleChange}>
                <option value="CAT">CAT</option>
                <option value="exam">Exam</option>
              </select>
            )}

            <input
              name="title"
              placeholder={isAssignment ? "Assignment title" : "Title (e.g. CAT 1)"}
              value={form.title}
              onChange={handleChange}
              required
            />

            <label className="field">
              <span>Due date and time</span>
              <input
                name="dueDate"
                type="datetime-local"
                value={form.dueDate}
                onChange={handleChange}
                required
              />
            </label>

            <input
              name="maxMarks"
              type="number"
              min="1"
              placeholder={isAssignment ? "Total marks (optional)" : "Total marks"}
              value={form.maxMarks}
              onChange={handleChange}
              required={!isAssignment}
            />
          </div>

          <textarea
            name="description"
            className="form-textarea"
            rows="4"
            placeholder="Instructions"
            value={form.description}
            onChange={handleChange}
          />

          <button type="submit" className="btn btn-primary">
            {isAssignment ? "Post Assignment" : "Create Assessment"}
          </button>
        </form>
      </div>

      {editing && (
        <div className="panel">
          <h3>Edit</h3>
          <div className="form-grid">
            <input
              placeholder="Title"
              value={editing.title}
              onChange={(e) => setEditing({ ...editing, title: e.target.value })}
            />
            <label className="field">
              <span>Due date and time</span>
              <input
                type="datetime-local"
                value={editing.dueDate}
                onChange={(e) => setEditing({ ...editing, dueDate: e.target.value })}
              />
            </label>
            <input
              type="number"
              min="1"
              placeholder="Total marks"
              value={editing.maxMarks}
              onChange={(e) => setEditing({ ...editing, maxMarks: e.target.value })}
            />
          </div>
          <textarea
            className="form-textarea"
            rows="4"
            placeholder="Instructions"
            value={editing.description}
            onChange={(e) => setEditing({ ...editing, description: e.target.value })}
          />
          <div className="btn-row">
            <button className="btn btn-success" onClick={saveEdit}>
              Save Changes
            </button>
            <button className="btn btn-ghost" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {completion && (
        <div className="panel">
          <div className="toolbar">
            <h3>
              Completion: {completion.task.title} ({completion.task.class_group})
            </h3>
            <button className="btn btn-ghost" onClick={() => setCompletion(null)}>
              Close
            </button>
          </div>

          <div className="completion-cols">
            <div>
              <h4>Not yet done ({notDone.length})</h4>
              {notDone.length === 0 ? (
                <p className="panel-empty">Everyone has finished.</p>
              ) : (
                <ul className="name-list">
                  {notDone.map((s) => (
                    <li key={s.id}>
                      <span>{s.name}</span>
                      <span className="list-meta">{s.student_id}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4>Done ({done.length})</h4>
              {done.length === 0 ? (
                <p className="panel-empty">Nobody has finished yet.</p>
              ) : (
                <ul className="name-list">
                  {done.map((s) => (
                    <li key={s.id}>
                      <span>{s.name}</span>
                      <span className="list-meta">{s.student_id}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="panel">
        <h3>{isAssignment ? "Your Assignments" : "Your CATs and Exams"} ({taskList.length})</h3>

        {tasks.loading && <p className="hint">Loading...</p>}

        {!tasks.loading && taskList.length === 0 && (
          <p className="panel-empty">
            {isAssignment ? "You haven't posted any assignments yet." : "You haven't created any CATs or exams yet."}
          </p>
        )}

        {taskList.map((t) => {
          const percent = t.total_students ? (t.completed / t.total_students) * 100 : 0;
          const closed = new Date(t.due_date) < new Date();

          return (
            <div className="task-row" key={t.id}>
              <div className="task-row-main">
                <div className="task-row-head">
                  <p className="list-title">{t.title}</p>
                  <span className={`tag tag-${t.type.toLowerCase()}`}>{TYPE_LABELS[t.type]}</span>
                  {closed && <span className="badge badge-gray">Closed</span>}
                </div>

                <p className="list-meta">
                  {t.code ? `${t.code} - ${t.unit_name}` : "No unit"} · {t.class_group} · Due{" "}
                  {formatDue(t.due_date)}
                  {t.max_marks ? ` · ${t.max_marks} marks` : ""}
                </p>

                {t.description && <p className="task-desc">{t.description}</p>}

                {t.type === "assignment" && (
                  <div className="progress-item">
                    <div className="progress-top">
                      <span className="list-meta">Completed</span>
                      <span className="list-meta">
                        {t.completed}/{t.total_students} students
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                )}
              </div>

              <div className="btn-row">
                {t.type === "assignment" && (
                  <button className="btn btn-secondary" onClick={() => showCompletion(t)}>
                    <FaListUl /> Completion
                  </button>
                )}
                <button className="btn btn-secondary" onClick={() => startEdit(t)}>
                  <FaEdit /> Edit
                </button>
                <button className="btn btn-danger" onClick={() => remove(t)}>
                  <FaTrashAlt /> Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LecturerAssignments() {
  return <TaskManager kind="assignment" />;
}

export function LecturerAssessments() {
  return <TaskManager kind="assessment" />;
}