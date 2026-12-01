# ROLF Event Registration

The app currently runs in **local-only mode** with no sign-in. It stores the imported roster, teacher assignments, and T-shirt sizes in this browser's local storage. Data is not sent to Firebase and does not sync to another browser or device.

## Run locally

```sh
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). Do not open `index.html` directly from File Explorer; Vite must serve the app.

## Importing students

In Google Sheets, open the **Student list** tab and download it as CSV, or choose the Excel workbook from your computer. In the app, choose **Import Student File** to import CSV, XLS, or XLSX. The first worksheet is read for Excel files. The import recognizes the columns shown in the sheet (`Name`, `Age`, `Phone No`, `Coupon No`, `Gender`, and `Received`) and requires a unique coupon number for each row. Re-imports merge the source fields and preserve existing teacher assignments and T-shirt sizes.

The starter teachers are Angel, Shakina, Dixcy, Ruth, and Vidya. Staff can add more in the app. A teacher's 10–15 student range is advisory; the app warns above 15 but does not block registration. T-shirt choices are XXS, XS, S, M, L, XL, and XXL.

## Local data and privacy

Local browser storage can be cleared by browser settings and is not a backup. Download each teacher's CSV report regularly. Use this mode only on a device you control; anyone using the same browser profile can see the roster.

Firebase authentication and Firestore access were intentionally removed for this mode. To use shared Firebase data later, authentication and restricted Firestore rules must be restored; do not make the student collection publicly readable or writable.
