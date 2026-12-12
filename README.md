# ROLF Event Registration

The app reads the student roster from Google Sheets and writes the selected teacher and T-shirt size into that student's row. It does not use Firebase, a service-account key, or an app sign-in.

## Set up the Google Sheet connection

1. Open the student spreadsheet and choose **Extensions > Apps Script**.
2. Replace the editor contents with [`apps-script/code.gs`](./apps-script/code.gs) and save.
3. For the URL already configured in `.env`, choose **Deploy > Manage deployments**, edit that deployment, select **New version**, and deploy. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Authorize when prompted.
4. If you create a new deployment instead, replace `VITE_GOOGLE_APPS_SCRIPT_URL` in `.env` with its `/exec` URL.
5. Restart the app with `npm run dev`.

The selected Apps Script access mode means **anyone who obtains the deployment URL can read the roster and write the Teacher/Size columns**. Keep the URL private and do not publish or host this app publicly. The spreadsheet itself can remain restricted.

## Sheet layout and registration

- The script finds the worksheet with a **Coupon No** header (it prefers tabs named **Student list** or **Stundent list**). `Name`, `Age`, `Phone No`, `Gender`, and `Received` are also loaded when present.
- The top summary shows total kids, registered kids (a teacher is assigned), and kids not yet registered.
- On the first request, the script adds **Teacher** and **Size** columns at the end if they do not already exist.
- Student search results are green when a coupon number is present and the **Received** cell has a value, yellow when a coupon number is present but **Received** is empty, and red when the coupon number is missing. Named roster rows without coupon numbers are included so they can be identified and corrected.
- Selecting a student without a coupon number lets you add a unique coupon directly to that existing roster row, then continue with registration.
- On the registration page, choose **Add new kid** to open a form. Coupon number and name are required; age, phone number, and gender are optional. Adding a kid writes a new row to the roster, and coupon numbers must be unique.
- On **Teacher lists & T-shirts**, T-shirt and BigBox responses have separate save actions, each of which can update all students assigned to the selected teacher. Teacher-wide selectors prefill when all assigned students share the same saved response; individual rows prefill their own saved responses. Each student row has separate save actions. The script adds **T-shirt Option** and **BigBox** columns if needed.
- Teacher reports can be downloaded as CSV or as a PNG image of the selected teacher's student list.
- Registering a student writes the chosen teacher and size to those columns on the same row. The script checks the coupon number again before writing to avoid updating a stale row.
- The available teachers start with Angel, Shakina, Dixcy, Ruth, and Vidya, plus teacher names already found in the Teacher column.

The available T-shirt sizes are S1, S3, S4, S5, S6, and XS. The 10–15 student range per teacher is advisory. Download teacher CSV reports regularly and use Google Sheets version history or export for backups.
