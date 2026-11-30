# Shuttle Desk

A Thai-language React and Tailwind dashboard for booking the **มจธ.ราชบุรี-บางมด** student shuttle. Enter your passenger details, van departure, and Bangkok send time. The companion extension stores the pending booking on your computer, opens the official booking app in a background tab before the deadline, and starts one registration request during the selected second. Vercel serves the dashboard. Chrome on your computer sends the request.

## Deploy from GitHub to Vercel

1. In Vercel, choose **Add New → Project**. Connect your GitHub account if prompted and import **tangIwza/bot_shutter_bus**. [Open the Vercel project importer](https://vercel.com/new)
2. Use the following project settings.

   | Setting | Value |
   | --- | --- |
   | Root Directory | `./` (repository root) |
   | Framework Preset | Vite |
   | Node.js Version | 22.x |
   | Install Command | `npm ci` |
   | Build Command | `npm run build` |
   | Output Directory | `dist` |
   | Environment Variables | Leave empty |

3. Choose **Deploy**. Open the production `.vercel.app` URL in desktop Chrome and connect the v3 extension using the steps below. Use the same address each time you open the dashboard.

## Connect Chrome once

1. Open the dashboard in desktop Chrome 120 or later. Choose **เชื่อมต่อส่วนขยาย**, then **ดาวน์โหลดส่วนขยาย**. Extract the extension ZIP to a folder you will keep. The project’s existing `extension` folder works too.
2. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the folder containing the extension’s `manifest.json`.
3. Return to your dashboard tab. In Chrome’s extensions menu, open **Shuttle Desk · มจธ.ราชบุรี**. Verify that the displayed address is your dashboard and click **เชื่อมต่อเว็บไซต์นี้**.
4. Look for **เชื่อมต่อ Chrome แล้ว** in the dashboard. If the dashboard was already open during installation, refresh it once and click **ตรวจสอบอีกครั้ง** in the connection guide.

## Update an existing installation

1. Deploy the updated project to your existing Vercel project, then download the new extension ZIP from that dashboard.
2. Extract the ZIP over the files in the **same unpacked extension folder** Chrome already uses. Keep `manifest.json` at the same path.
3. Open `chrome://extensions`, click **Reload** on Shuttle Desk and check for version **3.x**. Refresh the dashboard and pair it again if prompted.
4. Pending bookings from earlier versions end on upgrade. Set a new schedule for any trip you still want to book. If an older job was already sending, check its outcome on the official booking page before scheduling again.

## Schedule a booking

1. Enter the passenger’s Thai full name, 11-digit student ID, and 9- or 10-digit contact number. Leading zeroes are preserved.
2. Choose **วันที่ส่งการจอง** and **เวลาส่งการจอง (ไทย)**. The time includes seconds and always uses Bangkok time (UTC+7), even when your computer uses another time zone.
3. Enter **รอบรถที่ต้องการ**, the departure time offered by the booking service. For example, **15:30:00** as the send time and **17:00** as the departure tells Chrome to start the request at half past three for the five o'clock van.
4. Choose **ตั้งเวลาส่งการจอง** to save the details locally and authorize one booking request. You can cancel before the scheduled time. Each Chrome profile supports one active job.
5. Keep Chrome running, the computer awake, and the internet connection active. About one minute before the time you set, the extension opens the official Apps Script page in an inactive tab and prepares its client connection. Leave that background tab open. You can close the dashboard.
6. During the selected second, the extension calls the site's student registration service through its own `google.script.run` client. The service applies its booking rules and returns the result. Reopen the dashboard to see the response. Use the official booking page to check your seat status.

## Timing and status

- The request must start during the selected second. For example, **15:30:00** permits a start from 15:30:00.000 through 15:30:00.999 on your computer’s Bangkok clock. The service must also have opened the route. If its opening clock differs and the route stays closed throughout your chosen second, the job expires. Chrome can also miss the window if the computer sleeps, the browser is busy, or the booking client fails to load. [Chrome alarms documentation](https://developer.chrome.com/docs/extensions/reference/api/alarms)
- **เวลาที่เริ่มส่งคำขอ** shows the browser timestamp at the registration call, to the millisecond, alongside the difference from the scheduled time. The service receives the request after transport through Google and the network. If only **เวลาส่งคำสั่งไปยังแท็บ** appears, Chrome recorded dispatch to the tab and has no timestamp for the registration call itself.
- **ระบบจองรับรายการแล้ว** means the booking service acknowledged the registration. Seat allocation follows the site's rules. If registration is closed, the round is unavailable, or the service rejects the request, read the status message. **ยังยืนยันผลไม่ได้** means the result is unclear. The extension makes at most one registration attempt per job. Check the official list before scheduling again if the outcome is unclear.
- The extension stores passenger details in the paired Chrome profile until the job ends. It sends the details to the booking service at the scheduled time and keeps the most recent timing and outcome information for the dashboard. After a definite result, expiry or cancellation, the extension closes its booking tab if it is still inactive and on the official page. An uncertain result leaves the tab available for a delayed service response.
- Pairing is specific to the dashboard’s origin and Chrome profile. If you use a custom HTTPS domain, add its exact match pattern (for example `https://shuttle.example.com/*`) to `externally_connectable.matches` in `extension/manifest.json`, rebuild, reload the extension and pair from the new address.

## Run locally

Use Node.js 22.12 or newer within the 22.x release line. From the repository root, run these commands.

```sh
npm ci
npm run dev
```

Open the printed localhost address and follow the same connection steps. To run the scheduler regression tests and create the deployable website locally, use `npm test` and `npm run build`. The build includes a fresh `dist/shuttle-extension.zip` generated from the extension sources.
