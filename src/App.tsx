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

interface StudentOptionDraft {
  tshirtOption: string;
  bigBox: string;
}

type StudentOptionField = "tshirtOption" | "bigBox";

function getCommonOption(students: Student[], field: StudentOptionField): string {
  if (students.length === 0) return "";
  const firstValue = students[0][field]?.trim().toLowerCase();
  if (firstValue !== "yes" && firstValue !== "no") return "";
  if (!students.every((student) => student[field]?.trim().toLowerCase() === firstValue)) return "";
  return firstValue === "yes" ? "Yes" : "No";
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

function getRosterStatus(student: Student): "received" | "awaiting" | "missing-coupon" {
  if (!student.couponNo.trim()) return "missing-coupon";
  return student.received.trim() ? "received" : "awaiting";
}

export default function App() {
  const [students, setStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [addCouponFormOpen, setAddCouponFormOpen] = useState(false);
  const [newCouponNo, setNewCouponNo] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [selectedSize, setSelectedSize] = useState<TshirtSize | "">("");
  const [reportTeacherId, setReportTeacherId] = useState("");
  const [reportTshirtOption, setReportTshirtOption] = useState("");
  const [reportBigBox, setReportBigBox] = useState("");
  const [studentOptionDrafts, setStudentOptionDrafts] = useState<Record<number, StudentOptionDraft>>({});
  const [pendingOptionRows, setPendingOptionRows] = useState<Set<number>>(() => new Set());
  const [savingOptionFields, setSavingOptionFields] = useState<Record<number, StudentOptionField>>({});
  const [page, setPage] = useState<"register" | "reports">("register");
  const [addStudentFormOpen, setAddStudentFormOpen] = useState(false);
  const [newStudent, setNewStudent] = useState({ couponNo: "", name: "", age: "", phoneNo: "", gender: "" });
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
      setStudentOptionDrafts({});
      const currentReportStudents = data.students.filter((student) => student.teacherId === reportTeacherId);
      setReportTshirtOption(getCommonOption(currentReportStudents, "tshirtOption"));
      setReportBigBox(getCommonOption(currentReportStudents, "bigBox"));
      setNotice("Roster refreshed from Google Sheets.");
    } catch (refreshError) {
      setError(`Could not refresh Google Sheets data: ${messageFromError(refreshError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storageReady) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ student: Student }>("add-student", {
        method: "POST",
        body: JSON.stringify(newStudent),
      });
      setStudents((current) => [...current, result.student]);
      setSearch(result.student.couponNo);
      setSelectedStudentId("");
      setNewStudent({ couponNo: "", name: "", age: "", phoneNo: "", gender: "" });
      setAddStudentFormOpen(false);
      setNotice(`${result.student.name} was added to the roster.`);
    } catch (addError) {
      setError(`Could not add student: ${messageFromError(addError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || selectedStudent.couponNo.trim() || !storageReady) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{ student: Pick<Student, "id" | "rowIndex" | "couponNo"> }>("add-coupon", {
        method: "POST",
        body: JSON.stringify({
          rowIndex: selectedStudent.rowIndex,
          name: selectedStudent.name,
          couponNo: newCouponNo,
        }),
      });
      setStudents((current) => current.map((student) => student.rowIndex === result.student.rowIndex
        ? { ...student, ...result.student }
        : student));
      setSelectedStudentId(result.student.id);
      setNewCouponNo("");
      setAddCouponFormOpen(false);
      setNotice(`Coupon ${result.student.couponNo} added. You can now register ${selectedStudent.name || "this student"}.`);
    } catch (couponError) {
      setError(`Could not add coupon number: ${messageFromError(couponError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTeacherOption(field: StudentOptionField) {
    const value = field === "tshirtOption" ? reportTshirtOption : reportBigBox;
    if (!reportTeacher || !value || !storageReady || reportStudents.length === 0 || pendingOptionRows.size > 0 || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{
        updatedCount: number;
        students: Array<Pick<Student, "rowIndex"> & Partial<Pick<Student, StudentOptionField>>>;
      }>(
        "teacher-options",
        {
          method: "POST",
          body: JSON.stringify({
            teacherName: reportTeacher.name,
            [field]: value,
          }),
        },
      );
      const updatedStudents = new Map(result.students.map((student) => [student.rowIndex, student]));
      setStudents((current) => current.map((student) => {
        const updated = updatedStudents.get(student.rowIndex);
        return updated ? { ...student, ...updated } : student;
      }));
      setStudentOptionDrafts((current) => {
        const next = { ...current };
        result.students.forEach((student) => {
          const draft = next[student.rowIndex];
          if (draft) next[student.rowIndex] = { ...draft, [field]: student[field] ?? value };
        });
        return next;
      });
      const optionName = field === "tshirtOption" ? "T-shirt option" : "BigBox";
      setNotice(`Updated ${optionName} for ${result.updatedCount} students assigned to ${reportTeacher.name}.`);
    } catch (updateError) {
      setError(`Could not update teacher options: ${messageFromError(updateError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateStudentOption(student: Student, field: StudentOptionField, value: string) {
    if (!reportTeacher || !storageReady || !value || busy || pendingOptionRows.has(student.rowIndex)) return;
    setPendingOptionRows((current) => new Set(current).add(student.rowIndex));
    setSavingOptionFields((current) => ({ ...current, [student.rowIndex]: field }));
    setError("");
    setNotice("");
    try {
      const result = await apiRequest<{
        student: Pick<Student, "rowIndex"> & Partial<Pick<Student, StudentOptionField>>;
      }>(
        "student-options",
        {
          method: "POST",
          body: JSON.stringify({
            rowIndex: student.rowIndex,
            couponNo: student.couponNo,
            name: student.name,
            teacherName: reportTeacher.name,
            [field]: value,
          }),
        },
      );
      setStudents((current) => current.map((item) => item.rowIndex === result.student.rowIndex
        ? { ...item, ...result.student }
        : item));
      const updatedReportStudents = reportStudents.map((item) => item.rowIndex === student.rowIndex
        ? { ...item, ...result.student }
        : item);
      if (field === "tshirtOption") {
        setReportTshirtOption(getCommonOption(updatedReportStudents, field));
      } else {
        setReportBigBox(getCommonOption(updatedReportStudents, field));
      }
      setStudentOptionDrafts((current) => {
        const draft = current[student.rowIndex] ?? {
          tshirtOption: student.tshirtOption ?? "",
          bigBox: student.bigBox ?? "",
        };
        return {
          ...current,
          [student.rowIndex]: {
            ...draft,
            [field]: result.student[field] ?? value,
          },
        };
      });
      const optionName = field === "tshirtOption" ? "T-shirt option" : "BigBox";
      setNotice(`Updated ${optionName} for ${student.name || `Coupon ${student.couponNo}`}.`);
    } catch (updateError) {
      setError(`Could not update options for ${student.name || `Coupon ${student.couponNo}`}: ${messageFromError(updateError)}`);
    } finally {
      setPendingOptionRows((current) => {
        const next = new Set(current);
        next.delete(student.rowIndex);
        return next;
      });
      setSavingOptionFields((current) => {
        const next = { ...current };
        delete next[student.rowIndex];
        return next;
      });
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
  const registeredStudentCount = students.filter((student) => Boolean(student.teacherId)).length;
  const unregisteredStudentCount = students.length - registeredStudentCount;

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
      ["Teacher", "Student name", "Coupon no", "Age", "Phone no", "Gender", "T-shirt size", "T-shirt option", "BigBox", "Received"],
      ...reportStudents.map((student) => [
        reportTeacher.name,
        student.name,
        student.couponNo,
        student.age,
        student.phoneNo,
        student.gender,
        student.tshirtSize ?? "",
        student.tshirtOption ?? "",
        student.bigBox ?? "",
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

  function downloadTeacherPng() {
    if (!reportTeacher || reportStudents.length === 0) return;

    const columns = [
      { title: "STUDENT", width: 250, value: (student: Student) => student.name || "—" },
      { title: "COUPON", width: 120, value: (student: Student) => student.couponNo || "—" },
      { title: "AGE", width: 80, value: (student: Student) => student.age || "—" },
      { title: "PHONE", width: 180, value: (student: Student) => student.phoneNo || "—" },
      { title: "GENDER", width: 120, value: (student: Student) => student.gender || "—" },
      { title: "T-SHIRT SIZE", width: 140, value: (student: Student) => student.tshirtSize || "—" },
      { title: "T-SHIRT OPTION", width: 180, value: (student: Student) => student.tshirtOption || "—" },
      { title: "BIGBOX", width: 140, value: (student: Student) => student.bigBox || "—" },
    ];
    const padding = 48;
    const canvas = document.createElement("canvas");
    const headerHeight = 48;
    const rowHeight = 44;
    const tableTop = 188;
    canvas.width = padding * 2 + columns.reduce((total, column) => total + column.width, 0);
    canvas.height = tableTop + headerHeight + reportStudents.length * rowHeight + padding;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Could not create the PNG image in this browser.");
      return;
    }

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#b8323c";
    context.font = "700 13px Arial, sans-serif";
    context.fillText("TEACHER STUDENT LIST", padding, 46);
    context.fillStyle = "#172235";
    context.font = "700 30px Arial, sans-serif";
    context.fillText(reportTeacher.name, padding, 88);
    context.fillStyle = "#748197";
    context.font = "14px Arial, sans-serif";
    context.fillText(`${reportStudents.length} students · Generated ${new Date().toLocaleDateString()}`, padding, 118);

    let columnX = padding;
    context.fillStyle = "#f3f5f8";
    context.fillRect(padding, tableTop, canvas.width - padding * 2, headerHeight);
    context.font = "700 11px Arial, sans-serif";
    context.fillStyle = "#66748a";
    columns.forEach((column) => {
      context.fillText(column.title, columnX + 12, tableTop + 29);
      columnX += column.width;
    });

    context.font = "14px Arial, sans-serif";
    reportStudents.forEach((student, rowIndex) => {
      const rowTop = tableTop + headerHeight + rowIndex * rowHeight;
      context.fillStyle = rowIndex % 2 === 0 ? "#ffffff" : "#fafbfc";
      context.fillRect(padding, rowTop, canvas.width - padding * 2, rowHeight);
      context.strokeStyle = "#e8edf2";
      context.beginPath();
      context.moveTo(padding, rowTop + rowHeight);
      context.lineTo(canvas.width - padding, rowTop + rowHeight);
      context.stroke();

      let cellX = padding;
      columns.forEach((column) => {
        const text = column.value(student);
        const maxWidth = column.width - 24;
        let visibleText = text;
        while (visibleText.length > 0 && context.measureText(`${visibleText}…`).width > maxWidth) {
          visibleText = `${visibleText.slice(0, -1)}`;
        }
        if (visibleText !== text) visibleText = `${visibleText}…`;
        context.fillStyle = "#3c485b";
        context.fillText(visibleText, cellX + 12, rowTop + 27);
        cellX += column.width;
      });
    });

    canvas.toBlob((blob) => {
      if (!blob) {
        setError("Could not create the PNG image. Please try again.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${reportTeacher.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-students.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
      setNotice(`Downloaded ${reportTeacher.name}'s student list as PNG.`);
    }, "image/png");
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
          <div className="summary-cards" aria-label="Student registration totals">
            <div className="summary-card">
              <span>TOTAL KIDS</span><strong>{students.length}</strong>
            </div>
            <div className="summary-card registered">
              <span>REGISTERED</span><strong>{registeredStudentCount}</strong>
            </div>
            <div className="summary-card not-registered">
              <span>NOT REGISTERED</span><strong>{unregisteredStudentCount}</strong>
            </div>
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
                <div className="roster-actions">
                  <button
                    className="button primary"
                    type="button"
                    onClick={() => {
                      setAddStudentFormOpen((open) => {
                        if (open) setNewStudent({ couponNo: "", name: "", age: "", phoneNo: "", gender: "" });
                        return !open;
                      });
                      setError("");
                    }}
                    disabled={busy || !storageReady}
                    aria-expanded={addStudentFormOpen}
                  >
                    {addStudentFormOpen ? "Cancel" : "Add new kid"}
                  </button>
                  <button className="button secondary" onClick={handleRefresh} disabled={busy || !storageReady}>
                    {busy ? "Saving…" : "Refresh Sheet"}
                  </button>
                </div>
              </div>
              <p className="muted small-text">Roster data loads directly from your Google Sheet. Search matches coupon number or name.</p>
              {addStudentFormOpen && (
                <form onSubmit={handleAddStudent} className="stacked-form add-student-form">
                  <h3>Add a kid to the roster</h3>
                  <label className="field">
                    <span>Coupon number</span>
                    <input
                      value={newStudent.couponNo}
                      onChange={(event) => setNewStudent((current) => ({ ...current, couponNo: event.target.value }))}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Name</span>
                    <input
                      value={newStudent.name}
                      onChange={(event) => setNewStudent((current) => ({ ...current, name: event.target.value }))}
                      required
                    />
                  </label>
                  <div className="add-student-fields">
                    <label className="field">
                      <span>Age</span>
                      <input
                        type="number"
                        min="0"
                        value={newStudent.age}
                        onChange={(event) => setNewStudent((current) => ({ ...current, age: event.target.value }))}
                      />
                    </label>
                    <label className="field">
                      <span>Phone number</span>
                      <input
                        type="tel"
                        value={newStudent.phoneNo}
                        onChange={(event) => setNewStudent((current) => ({ ...current, phoneNo: event.target.value }))}
                      />
                    </label>
                    <label className="field">
                      <span>Gender</span>
                      <input
                        value={newStudent.gender}
                        onChange={(event) => setNewStudent((current) => ({ ...current, gender: event.target.value }))}
                      />
                    </label>
                  </div>
                  <button className="button primary wide" type="submit" disabled={busy || !storageReady}>
                    {busy ? "Adding…" : "Add kid"}
                  </button>
                </form>
              )}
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
                      const rosterStatus = getRosterStatus(student);
                      return (
                        <button
                          key={student.id}
                          className={`student-result validation-${rosterStatus} ${selectedStudentId === student.id ? "selected" : ""} ${student.teacherId ? "registered" : ""}`}
                          disabled={saving}
                          onClick={() => {
                            setSelectedStudentId(student.id);
                            setSelectedTeacherId("");
                            setSelectedSize("");
                            setAddCouponFormOpen(false);
                            setNewCouponNo("");
                          }}
                        >
                          <span className="student-avatar">{(student.name || "#").slice(0, 1).toUpperCase()}</span>
                          <span className="student-main">
                            <strong>{student.name || "Name not listed"}</strong>
                            <span>{student.couponNo ? `Coupon ${student.couponNo}` : "Coupon missing"}{student.age ? ` · Age ${student.age}` : ""}</span>
                          </span>
                          <span className="student-statuses">
                            <span className={`validation-pill ${rosterStatus}`}>
                              {rosterStatus === "received" ? "Received" : rosterStatus === "awaiting" ? "Not received" : "Missing coupon"}
                            </span>
                            <span className={`status-pill ${saving ? "saving" : student.teacherId ? "complete" : "pending"}`}>
                              {saving ? "Saving…" : student.teacherId ? "Registered" : "Not registered"}
                            </span>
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
              ) : !selectedStudent.couponNo.trim() ? (
                <div className="missing-coupon-panel">
                  <p className="muted small-text">This student needs a coupon number before registration.</p>
                  {!addCouponFormOpen ? (
                    <button
                      className="button primary wide"
                      type="button"
                      disabled={busy || !storageReady}
                      onClick={() => { setAddCouponFormOpen(true); setError(""); }}
                    >
                      Add coupon number
                    </button>
                  ) : (
                    <form className="stacked-form" onSubmit={handleAddCoupon}>
                      <label className="field">
                        <span>New coupon number</span>
                        <input
                          value={newCouponNo}
                          onChange={(event) => setNewCouponNo(event.target.value)}
                          required
                          autoFocus
                          disabled={busy}
                        />
                      </label>
                      <button className="button primary wide" type="submit" disabled={busy || !storageReady || !newCouponNo.trim()}>
                        {busy ? "Saving…" : "Save coupon and continue"}
                      </button>
                      <button
                        className="button quiet"
                        type="button"
                        disabled={busy}
                        onClick={() => { setAddCouponFormOpen(false); setNewCouponNo(""); }}
                      >
                        Cancel
                      </button>
                    </form>
                  )}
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
              <div className="report-download-actions">
                <button className="button secondary" onClick={downloadTeacherCsv} disabled={!reportTeacher || reportStudents.length === 0}>
                  Download CSV
                </button>
                <button className="button secondary" onClick={downloadTeacherPng} disabled={!reportTeacher || reportStudents.length === 0}>
                  Download PNG
                </button>
              </div>
            </div>
            <label className="field report-select">
              <span>Select teacher</span>
              <select
                value={reportTeacherId}
                disabled={busy || pendingOptionRows.size > 0}
                onChange={(event) => {
                  const teacherId = event.target.value;
                  const selectedTeacherStudents = students.filter((student) => student.teacherId === teacherId);
                  setReportTeacherId(teacherId);
                  setReportTshirtOption(getCommonOption(selectedTeacherStudents, "tshirtOption"));
                  setReportBigBox(getCommonOption(selectedTeacherStudents, "bigBox"));
                }}
              >
                <option value="">Choose a teacher</option>
                {teachers.map((teacher) => {
                  const count = teacherCounts.get(teacher.id) ?? 0;
                  return <option key={teacher.id} value={teacher.id}>{teacher.name} · {count} students</option>;
                })}
              </select>
            </label>
            {reportTeacher ? (
              <>
                <div className="teacher-options-form">
                  <div>
                    <p className="eyebrow">TEACHER OPTIONS</p>
                    <p className="muted small-text">
                      Submit each answer separately for all {reportStudents.length} students assigned to {reportTeacher.name}.
                    </p>
                  </div>
                  <div className="teacher-option-fields">
                    <div className="teacher-option-control">
                      <label className="field">
                        <span>T-shirt option</span>
                        <select value={reportTshirtOption} onChange={(event) => setReportTshirtOption(event.target.value)} disabled={busy || pendingOptionRows.size > 0}>
                          <option value="">Choose Yes or No</option>
                          <option value="Yes">Yes</option>
                          <option value="No">No</option>
                        </select>
                      </label>
                      <button
                        className="button primary"
                        type="button"
                        disabled={busy || pendingOptionRows.size > 0 || reportStudents.length === 0 || !reportTshirtOption}
                        onClick={() => { void handleUpdateTeacherOption("tshirtOption"); }}
                      >
                        {busy ? "Updating…" : "Update T-shirt"}
                      </button>
                    </div>
                    <div className="teacher-option-control">
                      <label className="field">
                        <span>BigBox</span>
                        <select value={reportBigBox} onChange={(event) => setReportBigBox(event.target.value)} disabled={busy || pendingOptionRows.size > 0}>
                          <option value="">Choose Yes or No</option>
                          <option value="Yes">Yes</option>
                          <option value="No">No</option>
                        </select>
                      </label>
                      <button
                        className="button primary"
                        type="button"
                        disabled={busy || pendingOptionRows.size > 0 || reportStudents.length === 0 || !reportBigBox}
                        onClick={() => { void handleUpdateTeacherOption("bigBox"); }}
                      >
                        {busy ? "Updating…" : "Update BigBox"}
                      </button>
                    </div>
                  </div>
                </div>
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
                      <thead><tr><th>Student</th><th>Coupon</th><th>Age</th><th>Phone</th><th>Gender</th><th>T-shirt size</th><th>T-shirt option</th><th>BigBox</th></tr></thead>
                      <tbody>
                        {reportStudents.map((student) => {
                          const draft = studentOptionDrafts[student.rowIndex] ?? {
                            tshirtOption: student.tshirtOption ?? "",
                            bigBox: student.bigBox ?? "",
                          };
                          const saving = pendingOptionRows.has(student.rowIndex);
                          const studentLabel = student.name || `Coupon ${student.couponNo}`;
                          return (
                            <tr key={student.id}>
                              <td>{student.name || "—"}</td><td>{student.couponNo}</td><td>{student.age || "—"}</td>
                              <td>{student.phoneNo || "—"}</td><td>{student.gender || "—"}</td><td><span className="size-tag">{student.tshirtSize || "—"}</span></td>
                              <td>
                                <div className="row-option-control">
                                  <select
                                    className="row-option-select"
                                    aria-label={`T-shirt option for ${studentLabel}`}
                                    value={draft.tshirtOption}
                                    disabled={busy || saving}
                                    onChange={(event) => setStudentOptionDrafts((current) => ({
                                      ...current,
                                      [student.rowIndex]: { ...draft, tshirtOption: event.target.value },
                                    }))}
                                  >
                                    <option value="">Choose</option>
                                    <option value="Yes">Yes</option>
                                    <option value="No">No</option>
                                  </select>
                                  <button
                                    className="button secondary row-save-button"
                                    type="button"
                                    disabled={busy || saving || !draft.tshirtOption}
                                    onClick={() => { void handleUpdateStudentOption(student, "tshirtOption", draft.tshirtOption); }}
                                  >
                                    {saving && savingOptionFields[student.rowIndex] === "tshirtOption" ? "Saving…" : "Save"}
                                  </button>
                                </div>
                              </td>
                              <td>
                                <div className="row-option-control">
                                  <select
                                    className="row-option-select"
                                    aria-label={`BigBox option for ${studentLabel}`}
                                    value={draft.bigBox}
                                    disabled={busy || saving}
                                    onChange={(event) => setStudentOptionDrafts((current) => ({
                                      ...current,
                                      [student.rowIndex]: { ...draft, bigBox: event.target.value },
                                    }))}
                                  >
                                    <option value="">Choose</option>
                                    <option value="Yes">Yes</option>
                                    <option value="No">No</option>
                                  </select>
                                  <button
                                    className="button secondary row-save-button"
                                    type="button"
                                    disabled={busy || saving || !draft.bigBox}
                                    onClick={() => { void handleUpdateStudentOption(student, "bigBox", draft.bigBox); }}
                                  >
                                    {saving && savingOptionFields[student.rowIndex] === "bigBox" ? "Saving…" : "Save"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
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
            ? "Teacher assignments, T-shirt options, and BigBox choices are saved to student rows in Google Sheets."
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
