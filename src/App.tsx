import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { parseStudentCsv, parseStudentExcel } from "./csv";
import { TSHIRT_SIZES, type Student, type StudentImportRow, type Teacher, type TshirtSize } from "./types";

const STORAGE_KEY = "rolf-event-registration-v1";
const STARTER_TEACHERS = ["Angel", "Shakina", "Dixcy", "Ruth", "Vidya"];

interface StoredData {
  students: Student[];
  teachers: Teacher[];
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function csvCell(value: string | number | undefined): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function starterTeachers(): Teacher[] {
  return STARTER_TEACHERS.map((name) => ({ id: name.toLowerCase(), name }));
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
  const [teacherName, setTeacherName] = useState("");
  const [reportTeacherId, setReportTeacherId] = useState("");
  const [page, setPage] = useState<"register" | "reports">("register");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const data = JSON.parse(saved) as StoredData;
        if (!Array.isArray(data.students) || !Array.isArray(data.teachers)) {
          throw new Error("Saved roster data has an invalid format.");
        }
        setStudents(data.students);
        setTeachers(data.teachers);
      } else {
        const initialTeachers = starterTeachers();
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ students: [], teachers: initialTeachers }));
        setTeachers(initialTeachers);
      }
      setStorageReady(true);
    } catch (loadError) {
      setError(`Could not load this browser's saved data: ${messageFromError(loadError)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  function saveData(nextStudents: Student[], nextTeachers: Teacher[], successMessage: string): boolean {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        students: nextStudents,
        teachers: nextTeachers,
      }));
      setStudents(nextStudents);
      setTeachers(nextTeachers);
      setNotice(successMessage);
      setError("");
      return true;
    } catch (saveError) {
      setError(`Could not save data on this device: ${messageFromError(saveError)}`);
      return false;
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

  function handleAddTeacher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = teacherName.trim();
    if (!name || !storageReady) return;
    if (teachers.some((teacher) => teacher.name.toLowerCase() === name.toLowerCase())) {
      setError(`"${name}" is already on the teacher list.`);
      return;
    }

    const id = `teacher-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nextTeachers = [...teachers, { id, name }].sort((a, b) => a.name.localeCompare(b.name));
    if (saveData(students, nextTeachers, `${name} added to this device's teacher list.`)) {
      setTeacherName("");
    }
  }

  function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || !selectedTeacher || !selectedSize || !storageReady) return;
    if (selectedStudent.teacherId) {
      setError("This student is already registered under a teacher.");
      return;
    }

    const nextStudents = students.map((student) =>
      student.id === selectedStudent.id
        ? {
            ...student,
            teacherId: selectedTeacher.id,
            teacherName: selectedTeacher.name,
            tshirtSize: selectedSize,
          }
        : student,
    );
    if (saveData(
      nextStudents,
      teachers,
      `${selectedStudent.name || `Coupon ${selectedStudent.couponNo}`} registered under ${selectedTeacher.name}.`,
    )) {
      setSelectedStudentId("");
      setSelectedSize("");
      setSearch("");
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !storageReady) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const extension = file.name.split(".").pop()?.toLowerCase();
      let rows: StudentImportRow[];
      if (extension === "csv") {
        rows = parseStudentCsv(await file.text());
      } else if (extension === "xls" || extension === "xlsx") {
        rows = await parseStudentExcel(await file.arrayBuffer());
      } else {
        throw new Error("Choose a CSV, XLS, or XLSX file.");
      }
      const imported = new Map(students.map((student) => [student.id, student]));
      rows.forEach((row: StudentImportRow) => {
        const id = encodeURIComponent(row.couponNo);
        imported.set(id, { ...imported.get(id), ...row, id });
      });
      const nextStudents = [...imported.values()].sort((a, b) =>
        a.couponNo.localeCompare(b.couponNo, undefined, { numeric: true }),
      );
      saveData(
        nextStudents,
        teachers,
        `Imported ${rows.length} student records to this device. Existing registrations were preserved.`,
      );
    } catch (importError) {
      setError(`Import failed: ${messageFromError(importError)}`);
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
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
        <div className="loading"><span className="spinner" /> Loading this device’s roster…</div>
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
          <span className="local-badge">LOCAL ONLY</span>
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

        <div className="alert warning local-only-notice">
          Local-only mode: roster and registrations stay in this browser on this device. They are not saved to Firebase or synced to other devices. Download CSV backups regularly.
        </div>

        {!storageReady && (
          <div className="alert error" role="alert">
            {error || "Local storage is unavailable. The app cannot safely save registration changes."}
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
                <label className={`button secondary import-button ${busy || !storageReady ? "disabled" : ""}`}>
                  {busy ? "Working…" : "Import Student File"}
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    disabled={busy || !storageReady}
                    onChange={handleImport}
                    aria-label="Import student spreadsheet"
                  />
                </label>
              </div>
              <p className="muted small-text">Import the “Student list” as CSV, XLS, or XLSX. Search matches coupon number or name.</p>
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
                    {filteredStudents.map((student) => (
                      <button
                        key={student.id}
                        className={`student-result ${selectedStudentId === student.id ? "selected" : ""} ${student.teacherId ? "registered" : ""}`}
                        onClick={() => { setSelectedStudentId(student.id); setSelectedTeacherId(""); setSelectedSize(""); }}
                      >
                        <span className="student-avatar">{(student.name || "#").slice(0, 1).toUpperCase()}</span>
                        <span className="student-main">
                          <strong>{student.name || "Name not listed"}</strong>
                          <span>Coupon {student.couponNo}{student.age ? ` · Age ${student.age}` : ""}</span>
                        </span>
                        <span className={`status-pill ${student.teacherId ? "complete" : "pending"}`}>
                          {student.teacherId ? "Registered" : "Not registered"}
                        </span>
                      </button>
                    ))}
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
                    <button className="button primary wide" type="submit" disabled={!storageReady || !selectedTeacherId || !selectedSize}>
                      Register student
                    </button>
                  </form>
                </>
              )}
              <div className="divider" />
              <form className="add-teacher-form" onSubmit={handleAddTeacher}>
                <label className="field">
                  <span>Add a teacher</span>
                  <div className="inline-input">
                    <input value={teacherName} onChange={(event) => setTeacherName(event.target.value)} placeholder="Teacher name" />
                    <button className="button secondary" type="submit" disabled={!storageReady || !teacherName.trim()}>Add</button>
                  </div>
                </label>
              </form>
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
        <footer className="footer-note">Local-only mode: data is stored in this browser. Export a backup before clearing browser data or changing devices.</footer>
      </main>
    </div>
  );
}
