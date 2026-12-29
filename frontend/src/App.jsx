import { BrowserRouter, Routes, Route } from "react-router-dom";
import "./app.css";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/register";
import ForgotPassword from "./pages/ForgotPassword";
import ChangePassword from "./pages/changepassword";
import Dashboard, { DashboardHome } from "./pages/dashboard";
import {
  AdminGuard,
  ApprovalsPage,
  RosterPage,
  LecturersPage,
  ClassesPage,
  UnitsPage,
  ReportsPage,
} from "./pages/admin";
import {
  LecturerClasses,
  LecturerUnits,
  LecturerAssignments,
  LecturerAssessments,
} from "./pages/lecturer";
import { StudentAssignments, StudentTasks, StudentAssessments } from "./pages/student";
import Settings from "./pages/settings";
import Notifications from "./pages/notifications";

function ByRole({ lecturer, student }) {
  const user = JSON.parse(localStorage.getItem("user"));
  return user?.role === "lecturer" ? lecturer : student;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/change-password" element={<ChangePassword />} />

        <Route element={<Dashboard />}>
          <Route path="/dashboard" element={<DashboardHome />} />

          <Route
            path="/classes"
            element={<ByRole lecturer={<LecturerClasses />} student={<h1 className="page-title">Classes</h1>} />}
          />
          <Route
            path="/my-units"
            element={<ByRole lecturer={<LecturerUnits />} student={<h1 className="page-title">My Units</h1>} />}
          />
          <Route
            path="/assignments"
            element={<ByRole lecturer={<LecturerAssignments />} student={<StudentAssignments />} />}
          />
          <Route
            path="/assessments"
            element={<ByRole lecturer={<LecturerAssessments />} student={<StudentAssessments />} />}
          />
          <Route path="/tasks" element={<StudentTasks />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/settings" element={<Settings />} />

          <Route
            path="/student-performance"
            element={
              <>
                <h1 className="page-title">Student Performance</h1>
                <p className="page-subtitle">
                  Performance by class, unit and student will appear here once marks are recorded.
                </p>
              </>
            }
          />
          <Route
            path="/performance"
            element={
              <>
                <h1 className="page-title">Performance</h1>
                <p className="page-subtitle">
                  Your marks and progress in each unit will appear here once your lecturers record them.
                </p>
              </>
            }
          />

          <Route element={<AdminGuard />}>
            <Route path="/approvals" element={<ApprovalsPage />} />
            <Route path="/roster" element={<RosterPage />} />
            <Route path="/lecturers" element={<LecturersPage />} />
            <Route path="/manage-classes" element={<ClassesPage />} />
            <Route path="/manage-units" element={<UnitsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;