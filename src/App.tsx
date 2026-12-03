import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { TSHIRT_SIZES, type Student, type Teacher, type TshirtSize } from "./types";

interface StoredData {
  students: Student[];
  teachers: Teacher[];
}

interface RegistrationJob {
  student: Student;
  teacher: Teacher;
  tshirtSize: TshirtSize;
}

interface SaveToast {
  message: string;
  kind: "success" | "error";
}

const WEB_APP_BASE = import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL?.trim() ?? "";

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (!WEB_APP_BASE) {
    throw new Error("Set VITE_GOOGLE_APPS_SCRIPT_URL in .env to the deployed Apps Script web-app URL, then restart.");
  }
  const url = new URL(WEB_APP_BASE);
  url.searchParams.set("path", path);
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "text/plain;charset=utf-8");
  }

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let payload: { error?: string };
  try {
    payload = JSON.parse(text) as { error?: string };
  } catch {
    throw new Error(`Google Apps Script returned an invalid response (HTTP ${response.status}).`);
  }
  if (!response.ok || payload.error) {
    throw new Error(payload.error || `Google Apps Script request failed (HTTP ${response.status}).`);
  }
  return payload as T;
}

function csvCell(value: string | number | undefined): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export default function App() {
  const [students, setStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [selectedSize, setSelectedSize] = useState<TshirtSize | "">("");
  const [reportTeacherId, setReportTeacherId] = useState("");
  const [page, setPage] = useState<"register" | "reports">("register");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingStudentIds, setPendingStudentIds] = useState<Set<string>>(() => new Set());
  const [saveToast, setSaveToast] = useState<SaveToast | null>(null);
  const registrationQueue = useRef<RegistrationJob[]>([]);
  const processingRegistrations = useRef(false);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    async function loadData() {
      try {
        const data = await apiRequest<StoredData>("students");
        if (active) {
          setStudents(data.students);
          setTeachers(data.teachers);
          setStorageReady(true);
        }
      } catch (loadError) {
        if (active) setError(`Could not load Google Sheets data: ${messageFromError(loadError)}`);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadData();
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);

  function showSaveToast(message: string, kind: SaveToast["kind"]) {
    setSaveToast({ message, kind });
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setSaveToast(null), 4500);
  }

  async function handleRefresh() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await apiRequest<StoredData>("students");
      setStudents(data.students);
      setTeachers(data.teachers);
      setNotice("Roster refreshed from Google Sheets.");
    } catch (refreshError) {
      setError(`Could not refresh Google Sheets data: ${messageFromError(refreshError)}`);
    } finally {
      setBusy(false);
    }
  }

  const teacherCounts = useMemo(() => {
    const counts = new Map<string, number>();
    students.forEach((student) => {
      if (student.teacherId) {
        counts.set(student.teacherId, (counts.get(student.teacherId) ?? 0) + 1);
      }
    });
    return counts;
  }, [students]);

  const filteredStudents = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return students
      .filter(
        (student) =>
          student.couponNo.toLowerCase().includes(term) ||
          student.name.toLowerCase().includes(term),
      )
      .sort((a, b) => a.couponNo.localeCompare(b.couponNo, undefined, { numeric: true }))
      .slice(0, 30);
  }, [search, students]);

  const selectedStudent = students.find((student) => student.id === selectedStudentId);
  const selectedTeacher = teachers.find((teacher) => teacher.id === selectedTeacherId);
  const reportTeacher = teachers.find((teacher) => teacher.id === reportTeacherId);
  const reportStudents = useMemo(
    () =>
      students
        .filter((student) => student.teacherId === reportTeacherId)
        .sort((a, b) => a.couponNo.localeCompare(b.couponNo, undefined, { numeric: true })),
    [reportTeacherId, students],
  );
  const sizeCounts = TSHIRT_SIZES.map((size) => ({
    size,
    count: reportStudents.filter((student) => student.tshirtSize === size).length,
  })).filter((item) => item.count > 0);

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || !selectedTeacher || !selectedSize || !storageReady) return;
    if (registrationQueue.current.some((job) => job.student.id === selectedStudent.id)) return;
    if (selectedStudent.teacherId) {
      setError("This student is already registered under a teacher.");
      return;
    }

    const job = {
      student: selectedStudent,
      teacher: selectedTeacher,
      tshirtSize: selectedSize,
    };
    const displayName = job.student.name || `Coupon ${job.student.couponNo}`;
    registrationQueue.current.push(job);
    setPendingStudentIds((current) => new Set(current).add(job.student.id));
    setError("");
    setNotice("");
    setSelectedStudentId("");
    setSelectedTeacherId("");
    setSelectedSize("");
    setSearch("");
    showSaveToast(`Saving ${displayName} in the background…`, "success");
    void processRegistrationQueue();
  }

  async function processRegistrationQueue() {
    if (processingRegistrations.current) return;
    processingRegistrations.current = true;
    try {
      while (registrationQueue.current.length > 0) {
        const job = registrationQueue.current[0];
        const displayName = job.student.name || `Coupon ${job.student.couponNo}`;
        try {
          const result = await apiRequest<{ student: Student }>("register", {
            method: "POST",
            body: JSON.stringify({
              rowIndex: job.student.rowIndex,
              couponNo: job.student.couponNo,
              teacherName: job.teacher.name,
              tshirtSize: job.tshirtSize,
            }),
          });
          setStudents((current) => current.map((item) => item.id === job.student.id ? result.student : item));
          setError("");
          showSaveToast(`${displayName} saved to Google Sheets.`, "success");
        } catch (registrationError) {
          const message = `Registration failed for ${displayName}: ${messageFromError(registrationError)}`;
          setError(message);
          showSaveToast(message, "error");
        } finally {
          setPendingStudentIds((current) => {
            const next = new Set(current);
            next.delete(job.student.id);
            return next;
          });
          registrationQueue.current.shift();
        }
      }
    } finally {
      processingRegistrations.current = false;
    }
  }

  function downloadTeacherCsv() {
    if (!reportTeacher) return;
    const rows = [
      ["Teacher", "Student name", "Coupon no", "Age", "Phone no", "Gender", "T-shirt size", "Received"],
      ...reportStudents.map((student) => [
        reportTeacher.name,
        student.name,
        student.couponNo,
        student.age,
        student.phoneNo,
        student.gender,
        student.tshirtSize ?? "",
        student.received,
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportTeacher.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-students.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <main className="centered-page">
        <div className="loading"><span className="spinner" /> Connecting to Google Sheets…</div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark small">R</div>
          <div><strong>ROLF</strong><span>CHRISTMAS EVENT</span></div>
        </div>
        <div className="user-area">
          <span className={storageReady ? "local-badge" : "setup-badge"}>
            {storageReady ? "GOOGLE SHEETS" : "NOT CONNECTED"}
          </span>
        </div>
      </header>

      <main className="workspace">
        <section className="welcome-row">
          <div>
            <p className="eyebrow">❄ CHRISTMAS EVENT WORKSPACE ❄</p>
            <h1>Student registration</h1>
            <p className="muted">Find a student by name or coupon number, assign a teacher, and record a T-shirt size.</p>
          </div>
          <div className="summary-card">
            <span>STUDENTS LOADED</span><strong>{students.length}</strong>
          </div>
        </section>

        {storageReady && (
          <div className="alert success">
            Connected to your Google Sheet through Apps Script. Teacher assignments and T-shirt sizes are saved in the student's row.
          </div>
        )}

        {!storageReady && (
          <div className="alert error" role="alert">
            {error || "Google Sheets is unavailable. The app cannot save registration changes."}
          </div>
        )}
        {storageReady && (error || notice) && (
          <div className={`alert ${error ? "error" : "success"}`} role="status">
            {error || notice}
            <button aria-label="Dismiss message" onClick={() => { setError(""); setNotice(""); }}>×</button>
          </div>
        )}

        <nav className="tabs" aria-label="Event tools">
          <button className={page === "register" ? "tab active" : "tab"} onClick={() => setPage("register")}>Register students</button>
          <button className={page === "reports" ? "tab active" : "tab"} onClick={() => setPage("reports")}>Teacher lists & T-shirts</button>
        </nav>

        {page === "register" ? (
          <div className="content-grid">
            <section className="panel roster-panel">
              <div className="panel-heading">
                <div><p className="eyebrow">STUDENT ROSTER</p><h2>Find a student</h2></div>
                <button className="button secondary" onClick={handleRefresh} disabled={busy || !storageReady}>
                  {busy ? "Refreshing…" : "Refresh Sheet"}
                </button>
              </div>
              <p className="muted small-text">Roster data loads directly from your Google Sheet. Search matches coupon number or name.</p>
              <label className="search-box">
                <span aria-hidden="true">⌕</span>
                <input
                  type="search"
                  placeholder="Search by coupon number or student name"
                  value={search}
                  onChange={(event) => { setSearch(event.target.value); setSelectedStudentId(""); }}
                />
              </label>
              {search.trim() ? (
                filteredStudents.length ? (
                  <div className="results-list">
                    {filteredStudents.map((student) => {
                      const saving = pendingStudentIds.has(student.id);
                      return (
                        <button
                          key={student.id}
                          className={`student-result ${selectedStudentId === student.id ? "selected" : ""} ${student.teacherId ? "registered" : ""}`}
                          disabled={saving}
                          onClick={() => { setSelectedStudentId(student.id); setSelectedTeacherId(""); setSelectedSize(""); }}
                        >
                          <span className="student-avatar">{(student.name || "#").slice(0, 1).toUpperCase()}</span>
                          <span className="student-main">
                            <strong>{student.name || "Name not listed"}</strong>
                            <span>Coupon {student.couponNo}{student.age ? ` · Age ${student.age}` : ""}</span>
                          </span>
                          <span className={`status-pill ${saving ? "saving" : student.teacherId ? "complete" : "pending"}`}>
                            {saving ? "Saving…" : student.teacherId ? "Registered" : "Not registered"}
                          </span>
                        </button>
                      );
                    })}
                    {filteredStudents.length === 30 && <p className="muted small-text">Showing first 30 matches. Refine your search.</p>}
                  </div>
                ) : <div className="empty-state">No student matches that name or coupon number.</div>
              ) : (
                <div className="empty-state">Start typing a coupon number or student name.</div>
              )}
            </section>

            <section className="panel registration-panel">
              <p className="eyebrow">REGISTRATION</p>
              <h2>Assign to a teacher</h2>
              {!selectedStudent ? (
                <div className="empty-state compact">Choose a student from the search results to continue.</div>
              ) : selectedStudent.teacherId ? (
                <div className="already-registered">
                  <span className="checkmark">✓</span>
                  <h3>Already registered</h3>
                  <p>{selectedStudent.name || `Coupon ${selectedStudent.couponNo}`} is with <strong>{selectedStudent.teacherName}</strong>.</p>
                  <p className="muted">T-shirt size: {selectedStudent.tshirtSize || "Not recorded"}</p>
                </div>
              ) : (
                <>
                  <div className="selected-student">
                    <span className="student-avatar large">{(selectedStudent.name || "#").slice(0, 1).toUpperCase()}</span>
                    <div><strong>{selectedStudent.name || "Name not listed"}</strong><span>Coupon {selectedStudent.couponNo}</span></div>
                  </div>
                  <form onSubmit={handleRegister} className="stacked-form">
                    <label className="field">
                      <span>Teacher</span>
                      <select value={selectedTeacherId} onChange={(event) => setSelectedTeacherId(event.target.value)} required>
                        <option value="">Select a teacher</option>
                        {teachers.map((teacher) => {
                          const count = teacherCounts.get(teacher.id) ?? 0;
                          return <option key={teacher.id} value={teacher.id}>{teacher.name} · {count} students</option>;
                        })}
                      </select>
                    </label>
                    {selectedTeacher && (teacherCounts.get(selectedTeacher.id) ?? 0) >= 15 && (
                      <div className="alert warning compact-alert">
                        {selectedTeacher.name} already has {teacherCounts.get(selectedTeacher.id)} students. The 10–15 range is a target; you can still continue.
                      </div>
                    )}
                    <fieldset className="size-field">
                      <legend>T-shirt size</legend>
                      <div className="size-options">
                        {TSHIRT_SIZES.map((size) => (
                          <button
                            type="button"
                            key={size}
                            className={selectedSize === size ? "size-option selected" : "size-option"}
                            onClick={() => setSelectedSize(size)}
                            aria-pressed={selectedSize === size}
                          >{size}</button>
                        ))}
                      </div>
                    </fieldset>
                    <button className="button primary wide" type="submit" disabled={busy || !storageReady || !selectedTeacherId || !selectedSize}>
                      Register student
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        ) : (
          <section className="panel reports-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">TEACHER REPORTS</p><h2>Students and T-shirt totals</h2></div>
              <button className="button secondary" onClick={downloadTeacherCsv} disabled={!reportTeacher || reportStudents.length === 0}>
                Download CSV
              </button>
            </div>
            <label className="field report-select">
              <span>Select teacher</span>
              <select value={reportTeacherId} onChange={(event) => setReportTeacherId(event.target.value)}>
                <option value="">Choose a teacher</option>
                {teachers.map((teacher) => {
                  const count = teacherCounts.get(teacher.id) ?? 0;
                  return <option key={teacher.id} value={teacher.id}>{teacher.name} · {count} students</option>;
                })}
              </select>
            </label>
            {reportTeacher ? (
              <>
                <div className="report-summary">
                  <div className="report-count"><strong>{reportStudents.length}</strong><span>students assigned</span></div>
                  <div className="size-summary">
                    <span className="eyebrow">T-SHIRT BREAKDOWN</span>
                    {sizeCounts.length ? sizeCounts.map(({ size, count }) => (
                      <span className="size-count" key={size}><strong>{count}</strong> {size}</span>
                    )) : <span className="muted">No sizes recorded yet</span>}
                  </div>
                </div>
                {(reportStudents.length < 10 || reportStudents.length > 15) && (
                  <p className="muted small-text">Target range: 10–15 students per teacher. This is a guide, not a registration limit.</p>
                )}
                {reportStudents.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead><tr><th>Student</th><th>Coupon</th><th>Age</th><th>Phone</th><th>Gender</th><th>T-shirt</th></tr></thead>
                      <tbody>
                        {reportStudents.map((student) => (
                          <tr key={student.id}>
                            <td>{student.name || "—"}</td><td>{student.couponNo}</td><td>{student.age || "—"}</td>
                            <td>{student.phoneNo || "—"}</td><td>{student.gender || "—"}</td><td><span className="size-tag">{student.tshirtSize || "—"}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <div className="empty-state">No students are assigned to this teacher yet.</div>}
              </>
            ) : <div className="empty-state">Choose a teacher to view their roster and T-shirt totals.</div>}
          </section>
        )}
        <footer className="footer-note">
          {storageReady
            ? "Teacher assignments and T-shirt sizes are saved to the student's row in Google Sheets."
            : "Deploy the Apps Script web app and set its URL in .env to load or update student rows."}
        </footer>
      </main>
      {saveToast && (
        <div className={`save-toast ${saveToast.kind}`} role={saveToast.kind === "error" ? "alert" : "status"}>
          {saveToast.message}
        </div>
      )}
    </div>
  );
}
