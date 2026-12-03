const SPREADSHEET_ID = "1XQmrQlt7NBbz5HSE7l1iLjJ9ExyUOrTqKWf2opXp8b0";
const ROSTER_SHEET_NAMES = ["Student list", "Stundent list"];
const STARTER_TEACHERS = ["Angel", "Shakina", "Dixcy", "Ruth", "Vidya"];

function doGet(e) {
  const path = e && e.parameter ? e.parameter.path : "";
  if (path === "students") return handleGetStudents();
  return jsonOutput({ error: "Unknown GET endpoint." });
}

function doPost(e) {
  const path = e && e.parameter ? e.parameter.path : "";
  if (path !== "register") return jsonOutput({ error: "Unknown POST endpoint." });

  try {
    const body = JSON.parse(e.postData && e.postData.contents ? e.postData.contents : "{}");
    return handleRegistration(body);
  } catch (error) {
    return jsonOutput({ error: error.message || "Invalid registration request." });
  }
}

function findCouponHeaderRow(sheet) {
  const height = Math.min(Math.max(sheet.getLastRow(), 1), 10);
  const width = Math.max(sheet.getLastColumn(), 1);
  const rows = sheet.getRange(1, 1, height, width).getDisplayValues();
  return rows.findIndex(row =>
    findHeader(row, ["couponno", "coupon", "couponnumber"]) >= 0
  ) + 1;
}

function getRosterContext() {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheets = spreadsheet.getSheets();
  const preferred = sheets.filter(sheet => ROSTER_SHEET_NAMES
    .map(name => name.toLowerCase())
    .includes(sheet.getName().toLowerCase()));
  const candidates = preferred.concat(sheets.filter(sheet => !preferred.includes(sheet)));
  const sheet = candidates.find(candidate => findCouponHeaderRow(candidate) > 0);
  if (!sheet) throw new Error('Could not find a worksheet with a "Coupon No" header.');

  const headerRow = findCouponHeaderRow(sheet);
  const headers = sheet.getRange(1, 1, headerRow, Math.max(sheet.getLastColumn(), 1))
    .getDisplayValues()[headerRow - 1];
  const columns = {
    coupon: findHeader(headers, ["couponno", "coupon", "couponnumber"]),
    name: findHeader(headers, ["name", "studentname"]),
    age: findHeader(headers, ["age"]),
    phone: findHeader(headers, ["phoneno", "phone", "mobileno", "mobile"]),
    gender: findHeader(headers, ["gender", "sex"]),
    received: findHeader(headers, ["received"]),
    teacher: ensureColumn(sheet, headers, ["teacher", "teachername"], "Teacher", headerRow),
    size: ensureColumn(sheet, headers, ["size", "tshirtsize", "shirtsize"], "Size", headerRow)
  };
  return { sheet: sheet, headerRow: headerRow, columns: columns };
}

function normalizedHeader(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findHeader(headers, aliases) {
  return headers.findIndex(header => aliases.includes(normalizedHeader(header)));
}

function ensureColumn(sheet, headers, aliases, title, headerRow) {
  const existingIndex = findHeader(headers, aliases);
  if (existingIndex >= 0) return existingIndex + 1;

  const column = Math.max(sheet.getLastColumn(), headers.length) + 1;
  sheet.getRange(headerRow, column).setValue(title);
  while (headers.length < column) headers.push("");
  headers[column - 1] = title;
  return column;
}

function handleGetStudents() {
  try {
    const context = getRosterContext();
    const sheet = context.sheet;
    const columns = context.columns;
    const lastRow = sheet.getLastRow();
    const firstDataRow = context.headerRow + 1;
    const students = [];
    const coupons = new Set();
    const teachers = new Set(STARTER_TEACHERS);

    if (lastRow >= firstDataRow) {
      const width = sheet.getLastColumn();
      const values = sheet.getRange(firstDataRow, 1, lastRow - context.headerRow, width).getDisplayValues();
      values.forEach((row, index) => {
        const couponNo = readCell(row, columns.coupon);
        const name = readCell(row, columns.name);
        if (!couponNo && !name) return;
        const rowIndex = firstDataRow + index;
        if (!couponNo) throw new Error("Roster row " + rowIndex + " is missing its coupon number.");

        const normalizedCoupon = couponNo.toLowerCase();
        if (coupons.has(normalizedCoupon)) throw new Error('Duplicate coupon number "' + couponNo + '".');
        coupons.add(normalizedCoupon);

        const teacherName = readCell(row, columns.teacher - 1);
        const tshirtSize = readCell(row, columns.size - 1);
        if (teacherName) teachers.add(teacherName);
        students.push({
          id: couponNo,
          rowIndex: rowIndex,
          couponNo: couponNo,
          name: name,
          age: readCell(row, columns.age),
          phoneNo: readCell(row, columns.phone),
          gender: readCell(row, columns.gender),
          received: readCell(row, columns.received),
          teacherId: teacherName ? teacherName.toLowerCase() : "",
          teacherName: teacherName,
          tshirtSize: tshirtSize,
          registeredAt: ""
        });
      });
    }

    return jsonOutput({
      students: students,
      teachers: Array.from(teachers)
        .sort((a, b) => a.localeCompare(b))
        .map(name => ({ id: name.toLowerCase(), name: name }))
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not read the student worksheet." });
  }
}

function handleRegistration(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput({ error: "Another registration is being saved. Please try again." });

  try {
    const rowIndex = Number(body.rowIndex);
    const couponNo = String(body.couponNo || "").trim();
    const teacherName = String(body.teacherName || "").trim();
    const size = String(body.tshirtSize || "").trim().toUpperCase();
    const allowedSizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL"];
    if (!Number.isInteger(rowIndex) || rowIndex < 2 || !couponNo || !teacherName || !allowedSizes.includes(size)) {
      throw new Error("Registration details are incomplete or invalid.");
    }

    const context = getRosterContext();
    const sheet = context.sheet;
    const columns = context.columns;
    if (rowIndex > sheet.getLastRow()) throw new Error("The selected student row no longer exists. Refresh the roster.");
    const width = sheet.getLastColumn();
    const row = sheet.getRange(rowIndex, 1, 1, width).getDisplayValues()[0];
    if (readCell(row, columns.coupon) !== couponNo) {
      throw new Error("The roster changed. Refresh the student list and try again.");
    }
    if (readCell(row, columns.teacher - 1) || readCell(row, columns.size - 1)) {
      throw new Error("This student is already registered.");
    }

    sheet.getRange(rowIndex, columns.teacher).setValue(teacherName);
    sheet.getRange(rowIndex, columns.size).setValue(size);
    return jsonOutput({
      student: {
        id: couponNo,
        rowIndex: rowIndex,
        couponNo: couponNo,
        name: readCell(row, columns.name),
        age: readCell(row, columns.age),
        phoneNo: readCell(row, columns.phone),
        gender: readCell(row, columns.gender),
        received: readCell(row, columns.received),
        teacherId: teacherName.toLowerCase(),
        teacherName: teacherName,
        tshirtSize: size,
        registeredAt: new Date().toISOString()
      }
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not save registration." });
  } finally {
    lock.releaseLock();
  }
}

function readCell(row, index) {
  return index < 0 ? "" : String(row[index] || "").trim();
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
