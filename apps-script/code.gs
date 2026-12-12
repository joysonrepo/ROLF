const SPREADSHEET_ID = "1XQmrQlt7NBbz5HSE7l1iLjJ9ExyUOrTqKWf2opXp8b0";
const ROSTER_SHEET_NAMES = ["Student list", "Stundent list"];
const STARTER_TEACHERS = ["Angel", "Shakina", "Dixcy", "Ruth", "Vidya","Mary","Shilpa","Monisha","Blessy","Kiruthika","Sarala","Rebecca","Elshadai","Lisha","Hannah","Mercy","Sagarika","Janet","Leo","Sherlyn Mishba","Michale","Allwin","Ronald","Janani","Kavitha","Sherly Pricilla","Ajay","Kingston","Aswini","Olive","Jordan","Bethel","Bethany","Eden","Zion"];

function doGet(e) {
  const path = e && e.parameter ? e.parameter.path : "";
  if (path === "students") return handleGetStudents();
  return jsonOutput({ error: "Unknown GET endpoint." });
}

function doPost(e) {
  const path = e && e.parameter ? e.parameter.path : "";
  if (path !== "register" && path !== "add-student" && path !== "add-coupon" && path !== "teacher-options" && path !== "student-options") {
    return jsonOutput({ error: "Unknown POST endpoint." });
  }

  try {
    const body = JSON.parse(e.postData && e.postData.contents ? e.postData.contents : "{}");
    if (path === "register") return handleRegistration(body);
    if (path === "add-student") return handleAddStudent(body);
    if (path === "add-coupon") return handleAddCoupon(body);
    if (path === "teacher-options") return handleTeacherOptions(body);
    return handleStudentOptions(body);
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
    size: ensureColumn(sheet, headers, ["size", "tshirtsize", "shirtsize"], "Size", headerRow),
    tshirtOption: ensureColumn(sheet, headers, ["tshirtoption", "tshirtprovided", "tshirtincluded"], "T-shirt Option", headerRow),
    bigBox: ensureColumn(sheet, headers, ["bigbox", "bigboxincluded"], "BigBox", headerRow)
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

        if (couponNo) {
          const normalizedCoupon = couponNo.toLowerCase();
          if (coupons.has(normalizedCoupon)) throw new Error('Duplicate coupon number "' + couponNo + '".');
          coupons.add(normalizedCoupon);
        }

        const teacherName = readCell(row, columns.teacher - 1);
        const tshirtSize = readCell(row, columns.size - 1);
        if (teacherName) teachers.add(teacherName);
        students.push({
          id: couponNo || "missing-coupon-row-" + rowIndex,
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
          tshirtOption: readCell(row, columns.tshirtOption - 1),
          bigBox: readCell(row, columns.bigBox - 1),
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
    const allowedSizes = ["S1", "S3", "S4", "S5", "S6", "XS"];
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
        tshirtOption: readCell(row, columns.tshirtOption - 1),
        bigBox: readCell(row, columns.bigBox - 1),
        registeredAt: new Date().toISOString()
      }
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not save registration." });
  } finally {
    lock.releaseLock();
  }
}

function handleAddStudent(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput({ error: "Another roster change is being saved. Please try again." });

  try {
    const couponNo = String(body.couponNo || "").trim();
    const name = String(body.name || "").trim();
    const age = body.age == null ? "" : String(body.age).trim();
    const phoneNo = String(body.phoneNo || "").trim();
    const gender = String(body.gender || "").trim();
    if (!couponNo || !name) throw new Error("Coupon number and name are required.");

    const context = getRosterContext();
    const sheet = context.sheet;
    const headerRow = context.headerRow;
    const headers = sheet.getRange(headerRow, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0];
    const nameColumn = ensureColumn(sheet, headers, ["name", "studentname"], "Name", headerRow);
    const ageColumn = ensureColumn(sheet, headers, ["age"], "Age", headerRow);
    const phoneColumn = ensureColumn(sheet, headers, ["phoneno", "phone", "mobileno", "mobile"], "Phone No", headerRow);
    const genderColumn = ensureColumn(sheet, headers, ["gender", "sex"], "Gender", headerRow);
    const firstDataRow = headerRow + 1;
    const lastRow = sheet.getLastRow();
    if (lastRow >= firstDataRow) {
      const coupons = sheet.getRange(firstDataRow, context.columns.coupon + 1, lastRow - headerRow, 1).getDisplayValues();
      const duplicate = coupons.some(row => String(row[0]).trim().toLowerCase() === couponNo.toLowerCase());
      if (duplicate) throw new Error("That coupon number is already on the roster.");
    }

    const rowIndex = sheet.getLastRow() + 1;
    const row = new Array(sheet.getLastColumn()).fill("");
    row[context.columns.coupon] = couponNo;
    row[nameColumn - 1] = name;
    row[ageColumn - 1] = age;
    row[phoneColumn - 1] = phoneNo;
    row[genderColumn - 1] = gender;
    sheet.getRange(rowIndex, context.columns.coupon + 1).setNumberFormat("@");
    sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);

    return jsonOutput({
      student: {
        id: couponNo,
        rowIndex: rowIndex,
        couponNo: couponNo,
        name: name,
        age: age,
        phoneNo: phoneNo,
        gender: gender,
        received: "",
        tshirtOption: "",
        bigBox: "",
        teacherId: "",
        teacherName: "",
        registeredAt: ""
      }
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not add the student." });
  } finally {
    lock.releaseLock();
  }
}

function handleAddCoupon(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput({ error: "Another roster change is being saved. Please try again." });

  try {
    const rowIndex = Number(body.rowIndex);
    const name = String(body.name || "").trim();
    const couponNo = String(body.couponNo || "").trim();
    if (!Number.isInteger(rowIndex) || !name || !couponNo) {
      throw new Error("Student name and coupon number are required.");
    }

    const context = getRosterContext();
    const sheet = context.sheet;
    const columns = context.columns;
    const firstDataRow = context.headerRow + 1;
    const lastRow = sheet.getLastRow();
    if (rowIndex < firstDataRow || rowIndex > lastRow) {
      throw new Error("The selected student row no longer exists. Refresh the roster.");
    }

    const currentRow = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    if (readCell(currentRow, columns.name) !== name) {
      throw new Error("The selected student changed. Refresh the roster and try again.");
    }
    if (readCell(currentRow, columns.coupon)) {
      throw new Error("This student already has a coupon number. Refresh the roster.");
    }

    const coupons = sheet.getRange(firstDataRow, columns.coupon + 1, lastRow - context.headerRow, 1).getDisplayValues();
    const duplicate = coupons.some(row => String(row[0]).trim().toLowerCase() === couponNo.toLowerCase());
    if (duplicate) throw new Error("That coupon number is already on the roster.");

    sheet.getRange(rowIndex, columns.coupon + 1).setNumberFormat("@");
    sheet.getRange(rowIndex, columns.coupon + 1).setValue(couponNo);
    return jsonOutput({
      student: {
        id: couponNo,
        rowIndex: rowIndex,
        couponNo: couponNo
      }
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not add the coupon number." });
  } finally {
    lock.releaseLock();
  }
}

function handleTeacherOptions(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput({ error: "Another roster change is being saved. Please try again." });

  try {
    const teacherName = String(body.teacherName || "").trim();
    const hasTshirtOption = Object.prototype.hasOwnProperty.call(body, "tshirtOption");
    const hasBigBox = Object.prototype.hasOwnProperty.call(body, "bigBox");
    const tshirtOption = String(body.tshirtOption || "").trim();
    const bigBox = String(body.bigBox || "").trim();
    const allowedOptions = ["Yes", "No"];
    if (!teacherName || (!hasTshirtOption && !hasBigBox) ||
      (hasTshirtOption && !allowedOptions.includes(tshirtOption)) ||
      (hasBigBox && !allowedOptions.includes(bigBox))) {
      throw new Error("Select Yes or No for the option you want to update.");
    }

    const context = getRosterContext();
    const sheet = context.sheet;
    const columns = context.columns;
    const firstDataRow = context.headerRow + 1;
    const lastRow = sheet.getLastRow();
    const updatedStudents = [];

    if (lastRow >= firstDataRow) {
      const values = sheet.getRange(firstDataRow, 1, lastRow - context.headerRow, sheet.getLastColumn()).getDisplayValues();
      values.forEach((row, index) => {
        const couponNo = readCell(row, columns.coupon);
        const name = readCell(row, columns.name);
        const assignedTeacher = readCell(row, columns.teacher - 1);
        if ((!couponNo && !name) || assignedTeacher.toLowerCase() !== teacherName.toLowerCase()) return;

        const rowIndex = firstDataRow + index;
        const updatedStudent = { rowIndex: rowIndex };
        if (hasTshirtOption) {
          sheet.getRange(rowIndex, columns.tshirtOption).setValue(tshirtOption);
          updatedStudent.tshirtOption = tshirtOption;
        }
        if (hasBigBox) {
          sheet.getRange(rowIndex, columns.bigBox).setValue(bigBox);
          updatedStudent.bigBox = bigBox;
        }
        updatedStudents.push(updatedStudent);
      });
    }

    return jsonOutput({
      updatedCount: updatedStudents.length,
      students: updatedStudents
    });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not update teacher options." });
  } finally {
    lock.releaseLock();
  }
}

function handleStudentOptions(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return jsonOutput({ error: "Another roster change is being saved. Please try again." });

  try {
    const rowIndex = Number(body.rowIndex);
    const couponNo = String(body.couponNo || "").trim();
    const name = String(body.name || "").trim();
    const teacherName = String(body.teacherName || "").trim();
    const hasTshirtOption = Object.prototype.hasOwnProperty.call(body, "tshirtOption");
    const hasBigBox = Object.prototype.hasOwnProperty.call(body, "bigBox");
    const tshirtOption = String(body.tshirtOption || "").trim();
    const bigBox = String(body.bigBox || "").trim();
    const allowedOptions = ["Yes", "No"];
    if (!Number.isInteger(rowIndex) || !teacherName || (!hasTshirtOption && !hasBigBox) ||
      (hasTshirtOption && !allowedOptions.includes(tshirtOption)) ||
      (hasBigBox && !allowedOptions.includes(bigBox))) {
      throw new Error("Student and a valid Yes/No option are required.");
    }

    const context = getRosterContext();
    const sheet = context.sheet;
    const columns = context.columns;
    if (rowIndex < context.headerRow + 1 || rowIndex > sheet.getLastRow()) {
      throw new Error("The selected student row no longer exists. Refresh the roster.");
    }

    const row = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    if (readCell(row, columns.coupon) !== couponNo || readCell(row, columns.name) !== name) {
      throw new Error("The selected student changed. Refresh the roster and try again.");
    }
    if (readCell(row, columns.teacher - 1).toLowerCase() !== teacherName.toLowerCase()) {
      throw new Error("This student is no longer assigned to that teacher. Refresh the roster.");
    }
    if (!couponNo && !name) throw new Error("The selected student could not be identified.");

    const updatedStudent = { rowIndex: rowIndex };
    if (hasTshirtOption) {
      sheet.getRange(rowIndex, columns.tshirtOption).setValue(tshirtOption);
      updatedStudent.tshirtOption = tshirtOption;
    }
    if (hasBigBox) {
      sheet.getRange(rowIndex, columns.bigBox).setValue(bigBox);
      updatedStudent.bigBox = bigBox;
    }
    return jsonOutput({ student: updatedStudent });
  } catch (error) {
    return jsonOutput({ error: error.message || "Could not update student options." });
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
